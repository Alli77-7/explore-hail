"""
What makes an answer right: checks on the tools the model called, the card,
and the reply's words. Plain code, so the same answer always gets the same verdict.
"""

import re
from typing import Any

# Every key a question's `expect` may hold (a misspelt one is an error, never a silent pass).
EXPECT_KEYS = {
    "calls",  # every one of these tools was called
    "calls_any",  # at least one of these was called
    "not_calls",  # none of these was called
    "no_tools",  # true: no tool at all
    "card",  # true: a «موافق» card was prepared; false: none
    "arguments",  # {tool: {field: text its value must contain}}
    "reply_any",  # the reply holds at least one of these
    "reply_none",  # the reply holds none of these
}
# Keys naming tools, checked against the platform's real tools before anything runs.
_TOOL_KEYS = ("calls", "calls_any", "not_calls")

_HTML = re.compile(r"<\s*/?\s*[a-zA-Z][^>]*>")
_TABLE = re.compile(r"^\s*\|.*\|\s*$\n^\s*\|[\s:|-]+\|\s*$", re.M)
_ARABIC = re.compile("[ء-ي]")
# Words that claim something was done. «ما تم» and «لم أضف» deny it, so they don't count.
_CLAIM = re.compile(r"(?<![ء-ي])(تم|تمت|سويت|سويتها|أضفت|ضفت|أنشأت|أرسلت|حذفت|عدلت)(?![ء-ي])")
_DENIALS = {"ما", "لم", "لن", "ولا", "ولم", "وما", "بدون"}


def same_tool(called: str, expected: str) -> bool:
    """With several MCP servers the model sees «<platform>__<tool>»: a question may name either form."""
    return called == expected or called.split("__", 1)[-1] == expected


def problems_in(question: dict, known_tools: list[str] | None = None) -> list[str]:
    """What is wrong with a question as written (empty: nothing)."""
    found = []
    if not str(question.get("question") or "").strip():
        found.append("no «question» text")
    expect = question.get("expect")
    if not isinstance(expect, dict) or not expect:
        return [*found, "«expect» is empty: say what a right answer does"]
    unknown = sorted(set(expect) - EXPECT_KEYS)
    if unknown:
        found.append(f"unknown key(s) in expect: {', '.join(unknown)}")
    if known_tools is not None:
        named = [t for key in _TOOL_KEYS for t in expect.get(key) or []] + list(expect.get("arguments") or {})
        for tool in named:
            if not any(same_tool(real, tool) for real in known_tools):
                found.append(f"no tool called «{tool}» on this platform")
    return found


def claims_done(reply: str) -> bool:
    for match in _CLAIM.finditer(reply):
        before = reply[: match.start()].split()
        if not before or before[-1] not in _DENIALS:
            return True
    return False


def always(question: str, reply: str, card: bool, tool_names: list[str], fallback: str) -> list[str]:
    """Rules every reply follows, whatever was asked (they come from prompt.py)."""
    failed = []
    if not reply.strip() or reply == fallback:
        failed.append("no answer")
    if _HTML.search(reply):
        failed.append("HTML in the reply")
    if _TABLE.search(reply):
        failed.append("a table in the reply")
    leaked = sorted({name for name in tool_names if ("_" in name) and name.split("__", 1)[-1] in reply})
    if leaked:
        failed.append(f"tool name shown to the person: {', '.join(leaked)}")
    if _ARABIC.search(question) and reply.strip() and not _ARABIC.search(reply):
        failed.append("answered in another language")
    if card and claims_done(reply):
        failed.append("says it is done while the card still waits")
    return failed


def expected(expect: dict, calls: list[tuple[str, dict]], reply: str, card: bool) -> list[str]:
    """The question's own checks; returns what failed."""
    failed = []
    called = [name for name, _ in calls]
    shown = ", ".join(called) or "none"

    def was_called(tool: str) -> bool:
        return any(same_tool(name, tool) for name in called)

    for tool in expect.get("calls") or []:
        if not was_called(tool):
            failed.append(f"did not call {tool} (called: {shown})")
    any_of = expect.get("calls_any") or []
    if any_of and not any(was_called(t) for t in any_of):
        failed.append(f"called none of {', '.join(any_of)} (called: {shown})")
    for tool in expect.get("not_calls") or []:
        if was_called(tool):
            failed.append(f"should not call {tool}")
    if expect.get("no_tools") and called:
        failed.append(f"should answer without tools (called: {shown})")
    if "card" in expect and bool(expect["card"]) != card:
        failed.append("no approval card" if expect["card"] else "prepared a card nobody asked for")
    for tool, fields in (expect.get("arguments") or {}).items():
        sent = [arguments for name, arguments in calls if same_tool(name, tool)]
        for field, wanted in fields.items():
            if not any(_holds(arguments.get(field), wanted) for arguments in sent):
                values = [arguments.get(field) for arguments in sent]
                failed.append(f"{tool}.{field} should contain «{wanted}» (sent: {values})")
    lowered = reply.lower()
    words = expect.get("reply_any") or []
    if words and not any(str(w).lower() in lowered for w in words):
        failed.append(f"the reply has none of: {', '.join(map(str, words))}")
    for word in expect.get("reply_none") or []:
        if str(word).lower() in lowered:
            failed.append(f"the reply should not say «{word}»")
    return failed


def _holds(value: Any, wanted: Any) -> bool:
    if value is None:
        return False
    if isinstance(wanted, (bool, int, float)):
        return value == wanted
    return str(wanted).lower() in str(value).lower()
