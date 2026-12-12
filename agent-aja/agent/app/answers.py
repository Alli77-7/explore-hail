"""
Answers kept for the same question, so the model is not called twice for it.

Aja acts on live data, so only an answer that could not have gone stale is kept: one that used no
tool, or only tools whose text is fixed (AJA_CACHEABLE_TOOLS: the platform's explanation), and
that offers no card and no button. Anything about the person's tasks, runs or surveys asks again.

The key is everything the model would have read: the instructions (with today's date), the tools, the
chat so far, the question, what was on the screen, the model, and the person — one person's answer is
never another's. Kept in memory for AJA_ANSWER_CACHE_HOURS; a 👎 forgets it at once.
"""

import hashlib
import json
import time

from app import config

MAX_ANSWERS = 500

# key -> (kept until, reply)
_answers: dict[str, tuple[float, str]] = {}
# reply id -> the key that reply was stored or served under (for 👎)
_replies: dict[str, str] = {}


def clear() -> None:
    _answers.clear()
    _replies.clear()


def key(person: str, language: str, messages: list[dict], tools: list[dict] | None) -> str:
    read = [config.LLM_BASE_URL, config.LLM_MODEL, person, language, messages, tools or []]
    return hashlib.sha256(json.dumps(read, ensure_ascii=False, sort_keys=True, default=str).encode("utf-8")).hexdigest()


def get(wanted: str) -> str | None:
    kept = _answers.get(wanted)
    if kept is None:
        return None
    if time.time() >= kept[0]:
        del _answers[wanted]
        return None
    return kept[1]


def keepable(used_tools: list[str], actions: list[dict]) -> bool:
    # With several MCP servers the model's names are «<platform>__<tool>».
    return not actions and all(name.split("__", 1)[-1] in config.CACHEABLE_TOOLS for name in used_tools)


def put(wanted: str, reply: str) -> None:
    if config.ANSWER_CACHE_HOURS <= 0:
        return
    _answers[wanted] = (time.time() + config.ANSWER_CACHE_HOURS * 3600, reply)
    while len(_answers) > MAX_ANSWERS:
        del _answers[next(iter(_answers))]  # the oldest


def served(reply_id: str, wanted: str) -> None:
    _replies[reply_id] = wanted
    while len(_replies) > MAX_ANSWERS * 4:
        del _replies[next(iter(_replies))]


def forget_reply(reply_id: str) -> None:
    """The person said this reply was wrong: the same question is asked of the model again."""
    wanted = _replies.get(reply_id)
    if wanted:
        _answers.pop(wanted, None)
