"""
The morning summary: what waits for the person, asked of each platform's own read-only
briefing tool with the person's identity.

No model is involved: the numbers and words are the platform's, so nothing is invented, and it
costs no model call on every page. Only a tool that reads is ever called. A platform without the
tool, down, slow, or with nothing waiting is simply not in the summary.

"""

import asyncio
import logging
from typing import Any

from app import config, platforms
from app.brain import screen_actions
from app.identity import Caller
from app.mcp_link import open_link
from app.platforms import Platform

logger = logging.getLogger(__name__)

# How urgent an item is, most urgent first: past its date, waiting for the person to act, due today,
# worth knowing. Only the first two are said aloud; the rest wait quietly in the chat.
LEVELS = ("late", "action", "today", "info")
MAX_ITEMS = 8
MAX_BUTTONS = 3


def asked(here: Platform) -> list[Platform]:
    """Whose briefing tool is asked."""
    return [p for p in [here] if p.briefing_tool and (p.mcp_url or p.mcp_command)]


def _section(platform: Platform, data: Any) -> dict | None:
    """One platform's part of the summary, from its tool's result; None when nothing waits."""
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        return None
    items = []
    for item in data["items"]:
        if not isinstance(item, dict):
            continue
        text = item.get("text")
        if not isinstance(text, str) or not text.strip():
            continue
        level = item.get("level") if item.get("level") in LEVELS else "info"
        items.append({"text": text.strip()[:200], "level": level})
    if not items:
        return None
    items.sort(key=lambda i: LEVELS.index(i["level"]))
    notice = data.get("notice")
    return {
        "platform": platform.id,
        "platform_name": platform.name,
        "notice": notice.strip()[:140] if isinstance(notice, str) else "",
        # Counted before the list is cut short.
        "late": sum(1 for i in items if i["level"] == "late"),
        "action": sum(1 for i in items if i["level"] == "action"),
        "items": items[:MAX_ITEMS],
        "actions": screen_actions(data)[:MAX_BUTTONS],
    }


async def _ask(platform: Platform, token: str | None, language: str) -> dict | None:
    async with open_link(token, language, [platform]) as link:
        info = link.tools.get(platform.briefing_tool)
        if info is None:
            return None
        if not info.read_only:  # never runs a tool that changes something without «موافق»
            logger.warning("The briefing tool of %s is not read-only (readOnlyHint): not called.", platform.id)
            return None
        result = await link.call(info.name, {})
    return None if result.is_error else _section(platform, result.data)


async def _ask_safely(platform: Platform, token: str | None, language: str) -> dict | None:
    try:
        return await asyncio.wait_for(_ask(platform, token, language), config.BRIEFING_TIMEOUT_SECONDS)
    except Exception as error:  # noqa: BLE001 — one platform down or slow never takes the summary with it
        logger.warning("No summary from %s (%s).", platform.id, type(error).__name__)
        return None


def _arabic(count: int, one: str, two: str, few: str, many: str) -> str:
    return one if count == 1 else two if count == 2 else f"{count} {few if count <= 10 else many}"


def _notice(late: int, action: int, language: str) -> str:
    """What he says when the platform gave no words of its own: the overdue first, else what needs the person."""
    if language == "en":
        if late:
            return f"You have {late} overdue item{'s' if late != 1 else ''}. Need a hand?"
        return f"{action} item{'s need' if action != 1 else ' needs'} your action. Need a hand?"
    if late:
        what = _arabic(late, "شي متأخر واحد", "شيئين متأخرين", "أشياء متأخرة", "شي متأخر")
    else:
        what = _arabic(action, "شي يحتاج إجراء", "شيئين يحتاجون إجراء", "أشياء تحتاج إجراء", "شي يحتاج إجراء")
    return f"عندك {what}، أساعدك؟"


async def summary(caller: Caller, language: str) -> dict:
    """{notice, sections: [{platform, platform_name, late, action, items, actions}]}. The notice is None when
    nothing is overdue or needs the person: the card is then there, quietly."""
    here = platforms.current()
    answers = await asyncio.gather(*(_ask_safely(p, caller.token, language) for p in asked(here)))
    sections = [s for s in answers if s]
    late = sum(s["late"] for s in sections)
    action = sum(s["action"] for s in sections)
    notice = None
    if late or action:
        own = sections[0]["notice"] if len(sections) == 1 else ""
        notice = own or _notice(late, action, language)
    return {"notice": notice, "sections": [{k: v for k, v in s.items() if k != "notice"} for s in sections]}
