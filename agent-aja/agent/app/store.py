"""
What the agent keeps between calls.

 - Chats, the history list and the approvals log: in memory (a restart forgets them). Everything goes through
   a backend object (MemoryBackend), so a database can be added later without touching the callers.
 - Cards waiting for «موافق»: always in memory. They expire in minutes anyway.

A chat belongs to the person and goes on across pages. Everything is keyed by the person, so one person can never read,
change or approve another's.
"""

import logging
import re
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from app import answers, config, platforms

logger = logging.getLogger(__name__)

# The note the agent adds for the model when files are attached (brain.attachment_note).
_ATTACHED = re.compile(r"\n\n\[Attached by the user: (.*?)\. You cannot see or read these files.*\]\s*$", re.S)


def display_text(content: str) -> str:
    """The message as the person wrote it: the model's attachment note becomes «📎 name»."""
    match = _ATTACHED.search(content)
    if not match:
        return content
    names = re.findall(r'"([^"]*)" \(', match.group(1))
    return content[: match.start()] + (f"\n📎 {'، '.join(names)}" if names else "")


def title_of(first_message: str) -> str:
    """A chat's title for the history list: its first message, first line, 60 characters."""
    text = display_text(first_message).strip().split("\n")[0].strip()
    return text[:60]


class MemoryBackend:
    name = "memory"

    def __init__(self) -> None:
        # (person, conversation) -> {"messages": [...], "updated": epoch seconds, "platform", "session"}
        self._chats: dict[tuple[str, str], dict] = {}
        self._last = 0.0
        # (person, reply id) -> {"conversation", "platform", "rating": "up" | "down", "tools"}
        self.ratings_kept: dict[tuple[str, str], dict] = {}

    async def history(self, user: str, cid: str, limit: int) -> list[dict]:
        chat = self._chats.get((user, cid))
        return [dict(m) for m in (chat["messages"][-limit:] if chat else [])]

    async def remember(self, user: str, cid: str, messages: list[dict], platform_id: str, session: str | None) -> None:
        chat = self._chats.setdefault((user, cid), {"messages": [], "updated": 0.0, "session": session})
        chat["messages"].extend(
            {
                "role": m["role"],
                "content": m["content"],
                "platform": platform_id,
                "actions": m.get("actions"),
                "id": m.get("id"),
            }
            for m in messages
        )
        del chat["messages"][: max(0, len(chat["messages"]) - 200)]
        chat["platform"] = platform_id
        # strictly increasing: the clock can repeat itself between two quick calls
        self._last = max(time.time(), self._last + 1e-6)
        chat["updated"] = self._last

    async def audit(self, user, cid, tool, arguments, decision, result, error_code, platform_id) -> None:
        logger.info("approval %s %s %s %s %s", platform_id, user, tool, decision, result)

    async def conversations(self, user: str) -> list[dict]:
        rows = []
        for (owner, cid), chat in self._chats.items():
            if owner != user or not chat["messages"]:
                continue
            first = next((m["content"] for m in chat["messages"] if m["role"] == "user"), "")
            rows.append({"id": cid, "first_message": first, "updated_at": chat["updated"], "platform": chat.get("platform")})
        return sorted(rows, key=lambda r: r["updated_at"], reverse=True)[:50]

    async def conversation(self, user: str, cid: str) -> list[dict] | None:
        chat = self._chats.get((user, cid))
        return None if chat is None else [dict(m) for m in chat["messages"]]

    async def current(self, user: str, session: str | None, since: datetime) -> str | None:
        mine = [
            (chat["updated"], cid)
            for (owner, cid), chat in self._chats.items()
            if owner == user and chat["messages"]
            and (chat.get("session") == session if session else chat["updated"] >= since.timestamp())
        ]
        return max(mine)[1] if mine else None

    async def set_card_state(self, user: str, cid: str, action_id: str, state: str) -> None:
        chat = self._chats.get((user, cid))
        for message in chat["messages"] if chat else []:
            for action in message.get("actions") or []:
                if action.get("action_id") == action_id:
                    action["state"] = state

    async def find_reply(self, user: str, cid: str, reply_id: str) -> str | None:
        """The platform of that reply of this person's chat, or None."""
        chat = self._chats.get((user, cid))
        for message in chat["messages"] if chat else []:
            if message.get("id") == reply_id and message["role"] == "assistant":
                return message["platform"]
        return None

    async def rate(self, user: str, cid: str, reply_id: str, rating: str | None, platform_id: str, tools: str) -> None:
        if rating is None:
            self.ratings_kept.pop((user, reply_id), None)
            return
        self.ratings_kept[(user, reply_id)] = {
            "conversation": cid, "platform": platform_id, "rating": rating, "tools": tools,
        }

    async def ratings(self, user: str, cid: str) -> dict[str, str]:
        return {
            reply_id: row["rating"]
            for (owner, reply_id), row in self.ratings_kept.items()
            if owner == user and row["conversation"] == cid
        }

    async def delete(self, user: str, cid: str) -> bool:
        return self._chats.pop((user, cid), None) is not None

    async def clear(self, user: str) -> None:
        for key in [k for k in self._chats if k[0] == user]:
            del self._chats[key]


_memory = MemoryBackend()
_backend = _memory


def use_memory() -> None:
    """Fresh in-memory store (tests)."""
    global _memory, _backend
    answers.clear()
    _memory = MemoryBackend()
    _backend = _memory


def backend_name() -> str:
    return _backend.name


async def _chats(platform_id: str):
    """Where chat text goes."""
    return _backend


def _here(platform_id: str | None) -> str:
    return platform_id or platforms.home().id


async def history(user_key: str, conversation_id: str, platform_id: str | None = None) -> list[dict]:
    """The chat as the model continues it: [{role, content, platform}], oldest first."""
    return await (await _chats(_here(platform_id))).history(user_key, conversation_id, config.HISTORY_MESSAGES)


async def remember(
    user_key: str, conversation_id: str, *messages: dict, platform_id: str | None = None, session: str | None = None
) -> None:
    here = _here(platform_id)
    await (await _chats(here)).remember(user_key, conversation_id, list(messages), here, session)


async def audit(
    user_key, conversation_id, tool, arguments, decision, result=None, error_code=None, platform_id: str | None = None
) -> None:
    """One line in the approvals log. A failure here never stops the person's request."""
    try:
        await _backend.audit(user_key, conversation_id, tool, arguments, decision, result, error_code, _here(platform_id))
    except Exception:  # noqa: BLE001
        logger.exception("could not write the approvals log")


async def conversations(user_key: str) -> list[dict]:
    rows = await (await _chats(platforms.home().id)).conversations(user_key)
    return [
        {
            "id": r["id"],
            "title": title_of(r["first_message"]),
            "updated_at": r["updated_at"],
            "platform": r.get("platform"),
            "platform_name": platforms.name_of(r.get("platform")),
        }
        for r in rows
    ]


DEFAULT_KEEP_DAYS = 30


async def keep_days() -> int:
    """How many days a chat is kept after its last message."""
    return DEFAULT_KEEP_DAYS


async def conversation(user_key: str, conversation_id: str) -> list[dict] | None:
    rows = await (await _chats(platforms.home().id)).conversation(user_key, conversation_id)
    if rows is None:
        return None
    ratings = await _ratings_of(user_key, conversation_id)
    shown = []
    for r in rows:
        message = {
            "role": r["role"],
            "content": display_text(r["content"]),
            "platform": r.get("platform"),
            "actions": _shown_actions(r.get("actions")),
        }
        if r["role"] == "assistant" and r.get("id"):
            message["reply_id"] = r["id"]
            if r["id"] in ratings:
                message["rating"] = ratings[r["id"]]
        shown.append(message)
    return shown


# ---- 👍👎 -----------------------------------------------------------------
# Which tools each recent reply used, to go with its rating (names only). In memory: a rating given
# after a restart is kept without them.
_reply_tools: dict[str, str] = {}
MAX_REPLY_TOOLS = 2000


def note_tools(reply_id: str, names: list[str]) -> None:
    if not names:
        return
    _reply_tools[reply_id] = ", ".join(names)[:1000]
    while len(_reply_tools) > MAX_REPLY_TOOLS:
        del _reply_tools[next(iter(_reply_tools))]  # the oldest


def _rating_backend():
    """Where ratings go."""
    return _memory


async def _ratings_of(user_key: str, conversation_id: str) -> dict[str, str]:
    try:
        return await _rating_backend().ratings(user_key, conversation_id)
    except Exception:  # noqa: BLE001 — the chat opens even if its ratings cannot be read
        logger.exception("could not read the ratings")
        return {}


async def feedback(user_key: str, conversation_id: str, reply_id: str, rating: str | None) -> bool:
    """Keeps the person's rating of one of their own replies (None takes it back). False: no such reply.
    Only the rating is kept here, never the text: reports read the text from the chat while it is kept."""
    platform_id = await _backend.find_reply(user_key, conversation_id, reply_id)
    if platform_id is None:
        return False
    await _rating_backend().rate(
        user_key, conversation_id, reply_id, rating, platform_id, _reply_tools.get(reply_id, "")
    )
    if rating == "down":
        answers.forget_reply(reply_id)  # a wrong answer is not served again
    return True


def _shown_actions(actions: list[dict] | None) -> list[dict] | None:
    """A reply's cards as the chat shows them when it is opened again. A card that was never answered
    can only still be answered while the agent holds it (minutes); after that it is expired."""
    if not actions:
        return None
    shown = []
    for action in actions:
        if action.get("type") == "confirm":
            held = _cards.get(action.get("action_id", ""))
            state = action.get("state") or "pending"
            if state == "pending" and (held is None or held.expired):
                state = "expired"
            action = {**action, "state": state}
        shown.append(action)
    return shown


async def current(user_key: str, session: str | None) -> str | None:
    """The chat this person is in: the latest of this sign-in (the token's `start`), or, without one,
    the latest whose last message is younger than AJA_RESUME_HOURS."""
    since = datetime.now() - timedelta(hours=config.RESUME_HOURS)
    return await (await _chats(platforms.home().id)).current(user_key, session, since)


async def delete_conversation(user_key: str, conversation_id: str) -> bool:
    return await (await _chats(platforms.home().id)).delete(user_key, conversation_id)


async def set_card_state(user_key: str, conversation_id: str, action_id: str, state: str) -> None:
    """Where a card stands once the person answered it (approved, cancelled, expired, failed), kept with the reply."""
    try:
        await (await _chats(platforms.home().id)).set_card_state(user_key, conversation_id, action_id, state)
    except Exception:  # noqa: BLE001 — the answer already happened; only its mark on the chat is lost
        logger.exception("could not keep the card's state")


async def clear_conversations(user_key: str) -> None:
    await (await _chats(platforms.home().id)).clear(user_key)


@dataclass
class PendingCard:
    """What the person is asked to approve: one or several steps, run in order after one «موافق»."""

    action_id: str
    user_key: str
    conversation_id: str
    steps: list[dict]  # each: {"tool", "arguments", "title", "platform"}
    created: float = field(default_factory=time.time)
    # Whose tools were open when it was made: the same are opened again to run it.
    platforms: tuple[str, ...] = ()

    @property
    def title(self) -> str:
        return " + ".join(step["title"] for step in self.steps)

    @property
    def tool(self) -> str:  # the first step (a card of one step is the common case)
        return self.steps[0]["tool"]

    @property
    def arguments(self) -> dict:
        return self.steps[0]["arguments"]

    @property
    def expired(self) -> bool:
        return time.time() - self.created > config.CARD_TTL_SECONDS


_cards: dict[str, PendingCard] = {}


def hold_steps(user_key: str, conversation_id: str, steps: list[dict], opened: tuple[str, ...] = ()) -> PendingCard:
    card = PendingCard(uuid.uuid4().hex, user_key, conversation_id, steps, platforms=opened)
    _cards[card.action_id] = card
    return card


def hold(user_key: str, conversation_id: str, tool: str, arguments: dict, title: str) -> PendingCard:
    return hold_steps(user_key, conversation_id, [{"tool": tool, "arguments": arguments, "title": title}])


def take(action_id: str, user_key: str, conversation_id: str) -> PendingCard | None:
    """The card, once: taken out whatever the answer. Someone else's card is not found."""
    card = _cards.get(action_id)
    if card is None or card.user_key != user_key or card.conversation_id != conversation_id:
        return None
    del _cards[action_id]
    return card
