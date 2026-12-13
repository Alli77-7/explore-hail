"""The model Aja thinks with: any OpenAI-compatible chat endpoint.

When the model does not answer (unreachable, timed out, or refused), the turn fails with
AiUnavailable, and the person is told so plainly (503) rather than a vague «couldn't finish».
"""

import logging
from typing import Any

from openai import APIConnectionError, APIStatusError, APITimeoutError, AsyncOpenAI

from app import config

logger = logging.getLogger(__name__)

client = AsyncOpenAI(
    base_url=config.LLM_BASE_URL,
    # Without a key the agent still starts; a chat then fails with the provider's
    # authentication error, which names the missing key.
    api_key=config.LLM_API_KEY or "LLM_API_KEY-is-not-set-in-agent/.env",
    timeout=config.LLM_TIMEOUT_SECONDS,
    # The model gateway sometimes answers 502 for a request that a moment later goes
    # through (2026-10-21): more tries than the client's default 2, each one quick.
    max_retries=5,
)

RETRIES = 2
HINT = (
    "Your last tool call was rejected before it ran: {detail} "
    "Call the tool again with valid arguments. Numbers and true/false must be "
    "JSON numbers and booleans, never quoted strings. Leave out parameters you "
    "do not need."
)


class AiUnavailable(Exception):
    """The model did not answer: unreachable, timed out, or refused the request."""


def _rejected_tool_call(error: Exception) -> bool:
    return getattr(error, "status_code", None) == 400 and "tool call validation failed" in str(error).lower()


async def complete(messages: list[dict], tools: list[dict] | None = None) -> Any:
    """One model turn. A tool call the provider rejected (e.g. "30" for 30) is retried with a hint."""
    hints: list[dict] = []
    for attempt in range(RETRIES + 1):
        try:
            return await client.chat.completions.create(
                model=config.LLM_MODEL,
                messages=list(messages) + hints,
                **({"tools": tools, "tool_choice": "auto"} if tools else {}),
            )
        except (APIConnectionError, APITimeoutError) as error:
            logger.warning("The model did not answer: %s", type(error).__name__)
            raise AiUnavailable("unreachable") from None
        except APIStatusError as error:
            if not _rejected_tool_call(error) or attempt == RETRIES:
                # Status only: the provider's message could echo what the person wrote.
                logger.warning("The model refused the request (HTTP %s)", error.status_code)
                raise AiUnavailable(f"http_{error.status_code}") from None
            detail = " ".join(str(error).split())[:300]
            logger.warning("Tool call rejected by the provider (retry %s): %s", attempt + 1, detail)
            hints = [{"role": "system", "content": HINT.format(detail=detail)}]
    raise AiUnavailable("retries")
