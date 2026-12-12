"""Every setting of Aja's agent, read once from agent/.env (see .env.example)."""

import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")


def _text(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


def _list(name: str) -> list[str]:
    return [item.strip() for item in _text(name).split(",") if item.strip()]


def _flag(name: str) -> bool:
    return _text(name).lower() in ("1", "true", "yes")


def _int(name: str, default: int, low: int, high: int) -> int:
    try:
        value = int(_text(name, str(default)))
    except ValueError:
        value = default
    return max(low, min(high, value))


# ---- the model (any OpenAI-compatible endpoint; the default is the same provider as backend/.env.example)
LLM_BASE_URL = _text("LLM_BASE_URL", "https://api.groq.com/openai/v1")
LLM_API_KEY = _text("LLM_API_KEY")
LLM_MODEL = _text("LLM_MODEL", "openai/gpt-oss-20b")
LLM_TIMEOUT_SECONDS = _int("LLM_TIMEOUT_SECONDS", 60, 5, 300)

# ---- the platform Aja works in
PLATFORM_NAME = _text("AJA_PLATFORM_NAME", "المنصة")
# One or two sentences on what the platform is for (goes into the model's instructions).
PLATFORM_ABOUT = _text("AJA_PLATFORM_ABOUT")

# ---- the MCP server holding the platform's tools: an HTTP url, or a command (stdio)
MCP_URL = _text("MCP_URL")
MCP_COMMAND = _text("MCP_COMMAND")
MCP_ARGS = _list("MCP_ARGS")
# How the person's identity reaches the MCP: this header (HTTP) or AJA_USER_TOKEN (stdio).
MCP_IDENTITY_HEADER = _text("MCP_IDENTITY_HEADER", "Authorization")
# When the MCP server also checks AJA_AGENT_KEY (e.g. Smart Content: X-Aja-Key), the header
# it expects it in. Empty: the key is not sent (an MCP the platform doesn't own never sees it).
MCP_AGENT_KEY_HEADER = _text("MCP_AGENT_KEY_HEADER")
# Tools that only read, when the MCP server does not mark them (readOnlyHint) itself.
READ_ONLY_TOOLS = set(_list("AJA_READ_ONLY_TOOLS"))
# Tools that always need «موافق», whatever the server says.
CONFIRM_TOOLS = set(_list("AJA_CONFIRM_TOOLS"))
# Tools the model must never see.
HIDDEN_TOOLS = set(_list("AJA_HIDDEN_TOOLS"))

# ---- the morning summary: a read-only tool of the platform's MCP that returns what waits for the person
#. Empty: no summary.
BRIEFING_TOOL = _text("AJA_BRIEFING_TOOL", "aja_briefing")
# A platform that takes longer than this is left out of the summary.
BRIEFING_TIMEOUT_SECONDS = _int("AJA_BRIEFING_TIMEOUT_SECONDS", 8, 1, 30)

# ---- answers kept for the same question (app/answers.py): hours (0: never), and the tools whose answer
# is fixed text, so an answer that used only them may be kept. Anything else asks the model every time.
ANSWER_CACHE_HOURS = _int("AJA_ANSWER_CACHE_HOURS", 24, 0, 168)
CACHEABLE_TOOLS = {t.strip() for t in _text("AJA_CACHEABLE_TOOLS", "explain_platform").split(",") if t.strip()}

# ---- who may call the agent
# The Explore Hail session token (the backend signs it, HS256, with its JWT_SECRET; the browser keeps it in
# the `eh_session` cookie). Set the same secret here and every call must carry a valid session.
# Empty: the token is passed to the MCP server as it is, and the MCP decides.
JWT_SECRET = _text("AJA_JWT_SECRET")
SESSION_COOKIE = _text("AJA_SESSION_COOKIE", "eh_session")
# When the platform's backend relays the chat, it sends this secret in X-Aja-Key.
AGENT_SHARED_SECRET = _text("AJA_AGENT_KEY")
# Only for trying it locally (demo/): no token and no secret needed.
ALLOW_ANONYMOUS = _flag("AJA_ALLOW_ANONYMOUS")
# Browsers allowed to call the agent directly (CORS), e.g. the demo page.
CORS_ORIGINS = _list("AJA_CORS_ORIGINS")
# Links Aja may offer besides the platform's own paths ("/…").
LINK_ORIGINS = _list("AJA_LINK_ORIGINS")

# ---- this platform's id: ASCII and stable (for example: explore-hail).
PLATFORM_ID = _text("AJA_PLATFORM_ID") or "default"

# ---- how long a chat goes on
# The chat goes on across pages until the person signs in again (the session's `start`);
# without one, it goes on while its last message is younger than this many hours.
RESUME_HOURS = _int("AJA_RESUME_HOURS", 8, 1, 72)

# ---- limits
# How many files one message may carry (the platform admin's choice; the screen's `attachments.maxFiles` must match).
MAX_ATTACHMENTS = _int("AJA_MAX_ATTACHMENTS", 3, 0, 10)
MAX_TOOL_ROUNDS = _int("AJA_MAX_TOOL_ROUNDS", 6, 1, 12)
CARD_TTL_SECONDS = _int("AJA_CARD_TTL_SECONDS", 600, 60, 3600)
HISTORY_MESSAGES = _int("AJA_HISTORY_MESSAGES", 20, 2, 100)
