"""
One chat turn: the model reads the person's message, calls the platform's MCP
tools, and answers. Reads run at once. A change becomes a card the person must
approve («موافق») — the model never changes anything by itself.

"""

import json
import logging
import re
import uuid
from typing import Any

from app import answers, config, llm, platforms, store
from app.identity import Caller
from app.mcp_link import McpLink, ToolInfo, model_schemas, open_link
from app.platforms import Platform
from app.prompt import screen_prompt, system_prompt

logger = logging.getLogger(__name__)

MAX_RESULT_CHARS = 6000

FALLBACK = {
    "ar": "ما قدرت أكمل طلبك الحين، جرب مرة ثانية بعد شوي.",
    "en": "I couldn't finish that right now. Please try again in a moment.",
}
DONE = {"ar": "تم ✅", "en": "Done ✅"}
# When a tool made a button and the model then failed to answer (the model gateway sometimes
# returns 502 right after a tool result, 2026-10-21): the button is shown with these words.
BUTTONS_READY = {"ar": "تفضل 👇", "en": "Here you go 👇"}
# The outcome request is written in English; without this the model answers in English to an Arabic speaker.
# The title of a card that holds several steps (one approval for all of them).
BATCH_TITLE = {"ar": "{n} إجراءات بموافقة واحدة", "en": "{n} actions, one approval"}
# One message = ONE card. Before the card is shown, the model re-reads the person's message once and prepares
# anything it asked for that is still missing (steps run in order after one approval, so a step may rely on the
# one before it). Without this the model often prepares only the first step and a second card comes later.
COMPLETENESS_NUDGE = (
    "Before you finish: read the person's message again. If it asks for anything else that your tools can do "
    "and you have not prepared yet in this turn (for example using an attached file, or a step that comes after "
    "the ones you prepared), call those tools NOW, in this same turn and in the order they should run: "
    "everything is approved together on ONE card and runs in order. This includes a step that only makes sense "
    "after the earlier ones have run (for example creating a draft from a form you just filled): call it now too, "
    "it runs right after them on the same approval. Never leave a step for «after you approve». "
    "Do not add anything they did not ask for. If nothing is left, just give your reply."
)
OUTCOME_LANGUAGE = {
    "ar": "Answer in Arabic, in the light Saudi dialect, like the rest of the chat.",
    "en": "Answer in English.",
}
CANCELLED = {"ar": "تمام، لغيته وما تغير شي 👍", "en": "OK, cancelled. Nothing changed 👍"}
MISSING = {
    "ar": "ما لقيت هذا الطلب، يمكن انتهى أو انتفذ قبل. اطلبه من جديد إذا تبي.",
    "en": "I couldn't find that request. It may have expired or already run. Ask again if you like.",
}
EXPIRED = {
    "ar": "انتهت صلاحية البطاقة. اطلبها من جديد وأجهز لك بطاقة ثانية.",
    "en": "The card has expired. Ask again and I'll prepare a new one.",
}


def screen_actions(data: Any) -> list[dict]:
    """Buttons a tool asked for (`screen_actions` in its result), kept only when safe."""
    if not isinstance(data, dict) or not isinstance(data.get("screen_actions"), list):
        return []
    kept = []
    for item in data["screen_actions"]:
        if not isinstance(item, dict) or item.get("type") not in ("open_link", "download"):
            continue
        label, url = item.get("label"), item.get("url")
        if not isinstance(label, str) or not 1 <= len(label) <= 200:
            continue
        if not isinstance(url, str) or not 1 <= len(url) <= 2000:
            continue
        # A backslash or a control character can turn "/…" into another host in some browsers ("/\host").
        if "\\" in url or any(ord(ch) < 32 or ord(ch) == 127 for ch in url):
            continue
        local = url.startswith("/") and not url.startswith("//")
        allowed = any(url.startswith(origin.rstrip("/") + "/") for origin in config.LINK_ORIGINS)
        if local or allowed:
            kept.append({"type": item["type"], "label": label, "url": url})
    return kept


def card_lines(info: ToolInfo, arguments: dict) -> list[str]:
    """What the card shows: each value the tool will get, named as its schema names it."""
    properties = info.schema.get("properties", {}) if isinstance(info.schema, dict) else {}
    lines = []
    for name, value in arguments.items():
        # An optional field the model sent as null/empty is not a value: «الخيارات: null» only confuses.
        if value is None or value == "" or value == {} or value == []:
            continue
        spec = properties.get(name, {}) if isinstance(properties, dict) else {}
        title = str(spec.get("title") or "")
        # A title the MCP library made up from the name ("due" -> "Due") says nothing: use the description.
        if title.replace(" ", "_").lower() == name.lower():
            title = ""
        label = title or spec.get("description") or name
        label = str(label).split(".")[0][:60]
        shown = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
        lines.append(f"{label}: {shown[:200]}")
    return lines


def _for_model(data: Any, text: str) -> str:
    """A tool result as the model reads it: the buttons are the screen's, not the model's."""
    if isinstance(data, dict) and "screen_actions" in data:
        data = {**data, "screen_actions": f"{len(data['screen_actions'])} button(s) shown under your reply"}
    out = json.dumps(data, ensure_ascii=False) if data is not None else text
    return out[:MAX_RESULT_CHARS]


def _completeness_nudge(link: McpLink, pending: list[tuple[ToolInfo, dict]]) -> str:
    """The review message, plus the tools that change something and were not used yet (so none is forgotten)."""
    used = {info.name for info, _ in pending} | {name for info, _ in pending for name in info.covers}
    unused = [
        f"- {name}: {(info.description or info.title or '').strip().splitlines()[0][:140]}"
        for name, info in link.tools.items()
        if not info.read_only and name not in used
    ]
    if not unused:
        return COMPLETENESS_NUDGE
    listed = chr(10).join(unused)
    return f"{COMPLETENESS_NUDGE}{chr(10) * 2}Tools you have not used in this turn:{chr(10)}{listed}"


async def _turn(
    link: McpLink,
    caller: Caller,
    conversation_id: str,
    messages: list[dict],
    language: str,
    opened: tuple[str, ...] = (),
    used_tools: list[tuple[str, dict]] | None = None,
) -> tuple[str, list[dict]]:
    """One answer to the person. `used_tools`, when given, collects every (tool, arguments) the model called."""
    actions: list[dict] = []
    # Every change the model prepares in this turn: shown as ONE card, run in order after ONE approval.
    pending: list[tuple[ToolInfo, dict]] = []
    tools = model_schemas(link.tools) or None
    reply = FALLBACK[language]
    nudged = False

    for _ in range(config.MAX_TOOL_ROUNDS):
        try:
            response = await llm.complete(messages, tools)
        except llm.AiUnavailable:
            # The model failed only to put a tool's result in words: the button that tool made
            # is the answer, so show it rather than lose it in an error. Nothing is claimed:
            # the button is the tool's, and a change still waits for its card (none here).
            if actions and not pending:
                logger.warning("The model did not answer after a tool: showing its button(s)")
                reply = BUTTONS_READY[language]
                break
            raise
        choice = response.choices[0].message
        calls = getattr(choice, "tool_calls", None) or []
        if not calls:
            reply = (choice.content or "").strip()
            if pending and not nudged:
                nudged = True
                # The review is for what is still missing: a tool already prepared is not offered again
                # (the model tends to repeat it instead of preparing the next step).
                used = {info.name for info, _ in pending} | {name for info, _ in pending for name in info.covers}
                tools = [t for t in (tools or []) if t["function"]["name"] not in used] or tools
                messages.append({"role": "assistant", "content": choice.content or ""})
                messages.append({"role": "user", "content": _completeness_nudge(link, pending)})
                continue
            break

        messages.append(
            {
                "role": "assistant",
                "content": choice.content or "",
                "tool_calls": [
                    {
                        "id": call.id,
                        "type": "function",
                        "function": {"name": call.function.name, "arguments": call.function.arguments},
                    }
                    for call in calls
                ],
            }
        )
        for call in calls:
            name = call.function.name
            try:
                arguments = json.loads(call.function.arguments or "{}")
                if not isinstance(arguments, dict):
                    raise ValueError
            except ValueError:
                content = json.dumps({"error": "Arguments must be a JSON object."})
            else:
                if used_tools is not None:
                    used_tools.append((name, arguments))
                content = await _run_tool(link, name, arguments, actions, pending)
            messages.append({"role": "tool", "tool_call_id": call.id, "content": content})

    if pending:
        actions.append(_card(caller, conversation_id, pending, language, link.tools, opened))
    return reply, actions


def _plan_lines(info: ToolInfo) -> list[str]:
    return [info.plan] if info.plan else []


def _card(
    caller: Caller,
    conversation_id: str,
    pending: list[tuple[ToolInfo, dict]],
    language: str,
    tools: dict[str, ToolInfo] | None = None,
    opened: tuple[str, ...] = (),
) -> dict:
    """One card for everything prepared in the turn. One step looks as it always did; several are listed."""
    # The same tool with the same values twice is one step (the model sometimes repeats itself).
    unique: list[tuple[ToolInfo, dict]] = []
    for info, arguments in pending:
        if not any(info.name == seen.name and arguments == args for seen, args in unique):
            unique.append((info, arguments))
    # A step another one already includes (a tool that runs several in order) is not shown twice.
    covered = {name for info, _ in unique for name in info.covers}
    pending = [(info, arguments) for info, arguments in unique if info.name not in covered]
    steps = [
        {"tool": info.name, "arguments": arguments, "title": info.title, "platform": info.platform}
        for info, arguments in pending
    ]
    held = store.hold_steps(caller.key, conversation_id, steps, opened)
    card = {
        "type": "confirm",
        "action_id": held.action_id,
        "expires_in_seconds": config.CARD_TTL_SECONDS,
    }
    if len(pending) == 1:
        info, arguments = pending[0]
        parts = [tools[name] for name in info.covers if tools and name in tools]
        if len(parts) > 1:
            # A tool that runs several steps in order: the card lists every step, the values go on the first.
            items = [
                {"title": step.title, "summary": card_lines(info, arguments) if i == 0 else _plan_lines(step)}
                for i, step in enumerate(parts)
            ]
            return {**card, "title": BATCH_TITLE[language].format(n=len(parts)), "summary": [], "items": items}
        return {**card, "title": info.title, "summary": card_lines(info, arguments)}
    return {
        **card,
        "title": BATCH_TITLE[language].format(n=len(pending)),
        "summary": [],
        "items": [{"title": info.title, "summary": card_lines(info, arguments) or _plan_lines(info)} for info, arguments in pending],
    }


async def _run_tool(
    link: McpLink,
    name: str,
    arguments: dict,
    actions: list[dict],
    pending: list[tuple[ToolInfo, dict]],
) -> str:
    info = link.tools.get(name)
    if info is None:
        return json.dumps({"error": f"Unknown tool: {name}"})
    if not info.read_only:
        pending.append((info, arguments))  # becomes part of the turn's single card
        return json.dumps(
            {
                "status": "awaiting_user_confirmation",
                "note": "NOTHING has been done yet. A card with the plan is shown to the user. Tell them in one short "
                "sentence to review the plan and approve or cancel it. Do not describe the steps as done, "
                "do not say a draft or file exists, and do not say you filled, chose, attached or exported anything.",
            }
        )
    try:
        result = await link.call(name, arguments)
    except Exception as error:  # noqa: BLE001 — the model is told, the user gets a plain answer
        logger.warning("Tool %s failed: %s", name, error)
        return json.dumps({"error": "The platform could not answer this request."})
    if result.is_error:
        return json.dumps({"error": result.text[:1000] or "The platform refused this request."}, ensure_ascii=False)
    actions.extend(screen_actions(result.data))
    return _for_model(result.data, result.text)


_NAME_UNSAFE = re.compile(r'[\x00-\x1f\x7f\[\]"\\]')
_TYPE_UNSAFE = re.compile(r"[^a-z0-9/+.\-]")


def attachment_note(attachments: Any) -> str:
    """Tells the model a file was attached, by name only: it can never see or describe the content.

    A file name is typed by the person, so it is cleaned before it joins a prompt.
    """
    items = []
    for item in attachments or []:
        name = _NAME_UNSAFE.sub(" ", str(getattr(item, "name", ""))).strip()[:120] or "file"
        kind = _TYPE_UNSAFE.sub("", str(getattr(item, "type", "")).lower())[:60] or "file"
        kb = max(1, int(getattr(item, "size", 0)) // 1024)
        items.append(f'"{name}" ({kind}, {kb} KB)')
    if not items:
        return ""
    return (
        "\n\n[Attached by the user: "
        + "; ".join(items)
        + ". You cannot see or read these files: never describe, guess or summarize their content. "
        "Only a tool can use an attachment, and only by its exact name.]"
    )


def _for_model_history(past: list[dict]) -> list[dict]:
    """The chat so far as the model reads it."""
    return [{"role": message["role"], "content": message["content"]} for message in past]


def _system(language: str, link: McpLink, caller: Caller, here: Platform) -> dict:
    titles = [info.title for info in link.tools.values()]
    return {"role": "system", "content": system_prompt(language, titles)}


async def chat(
    caller: Caller,
    conversation_id: str,
    message: str,
    language: str,
    attachments: Any = (),
    page: Any = None,
) -> dict:
    """`page`: what the person is looking at (path, title, screen), when the platform sends it. It goes to the
    model with this question only: it is never kept with the chat."""
    here = platforms.current()
    opened = platforms.opened_for(here)
    message += attachment_note(attachments)
    past = await store.history(caller.key, conversation_id, here.id)
    used: list[tuple[str, dict]] = []
    async with open_link(caller.token, language, opened) as link:
        system = _system(language, link, caller, here)
        if page is not None:
            system["content"] += screen_prompt(page.path, page.title, page.screen)
        messages = [
            system,
            *_for_model_history(past),
            {"role": "user", "content": message},
        ]
        asked = answers.key(caller.key, language, messages, model_schemas(link.tools))
        kept = answers.get(asked)
        if kept is not None:
            reply, actions = kept, []
        else:
            reply, actions = await _turn(
                link, caller, conversation_id, messages, language, tuple(p.id for p in opened), used
            )
            if reply and reply != FALLBACK[language] and answers.keepable([name for name, _ in used], actions):
                answers.put(asked, reply)
    reply = reply or FALLBACK[language]
    reply_id = uuid.uuid4().hex  # what 👍👎 point at
    answers.served(reply_id, asked)
    await store.remember(
        caller.key,
        conversation_id,
        {"role": "user", "content": message},
        {"role": "assistant", "content": reply, "actions": actions or None, "id": reply_id},
        platform_id=here.id,
        session=caller.session,
    )
    store.note_tools(reply_id, [name for name, _ in used])
    return {"reply": reply, "actions": actions, "reply_id": reply_id}


def _error_code(result: Any) -> str | None:
    """The platform's error code when a tool failed (for the approvals log), else None."""
    if not getattr(result, "is_error", False):
        return None
    data = getattr(result, "data", None)
    error = data.get("error") if isinstance(data, dict) else None
    code = error.get("code") if isinstance(error, dict) else None
    return str(code)[:100] if code else None


async def confirm(caller: Caller, conversation_id: str, action_id: str, approved: bool, language: str) -> dict:
    card = store.take(action_id, caller.key, conversation_id)
    if card is None:
        return {"reply": MISSING[language], "actions": []}
    # The card runs with the tools it was made with: those platforms are opened again, wherever the person is now.
    opened = [platforms.get(pid) for pid in card.platforms] or [platforms.home()]
    here = next((p for p in opened if p and p.id == card.steps[0].get("platform")), None) or opened[-1] or platforms.home()

    async def log(step: dict, decision: str, result: str | None = None, error_code: str | None = None) -> None:
        await store.audit(
            caller.key, conversation_id, step["tool"], step["arguments"], decision, result, error_code,
            platform_id=step.get("platform") or here.id,
        )

    if card.expired:
        for step in card.steps:
            await log(step, "expired")
        await store.set_card_state(caller.key, conversation_id, action_id, "expired")
        return {"reply": EXPIRED[language], "actions": []}
    if not approved:
        for step in card.steps:
            await log(step, "cancelled")
        await store.set_card_state(caller.key, conversation_id, action_id, "cancelled")
        await store.remember(
            caller.key, conversation_id, {"role": "assistant", "content": CANCELLED[language]},
            platform_id=here.id, session=caller.session,
        )
        return {"reply": CANCELLED[language], "actions": []}
    if any(p is None for p in opened):
        return {"reply": FALLBACK[language], "actions": []}

    async with open_link(caller.token, language, opened) as link:
        if any(step["tool"] not in link.tools for step in card.steps):
            return {"reply": FALLBACK[language], "actions": []}
        # In order. A step that fails stops the rest (they may depend on it): they are logged as not run.
        ran: list[tuple[dict, Any]] = []
        for step in card.steps:
            result = await link.call(step["tool"], step["arguments"])
            await log(step, "approved", "failed" if result.is_error else "success", _error_code(result))
            ran.append((step, result))
            if result.is_error:
                break
        skipped = card.steps[len(ran) :]
        for step in skipped:
            await log(step, "cancelled", None, "SKIPPED_AFTER_FAILURE")
        failed = any(result.is_error for _, result in ran)
        await store.set_card_state(caller.key, conversation_id, action_id, "failed" if failed else "approved")

        past = _for_model_history(await store.history(caller.key, conversation_id, here.id))
        actions: list[dict] = []
        report = []
        for step, result in ran:
            actions.extend(screen_actions(result.data))
            report.append(
                f"«{step['title']}»: "
                + ("FAILED: " if result.is_error else "ran. Result: ")
                + _for_model(result.data, result.text)
            )
        report.extend(f"«{step['title']}»: NOT run, an earlier step failed." for step in skipped)
        # The model puts the outcome in words. It may also propose the NEXT step of the person's request
        # (e.g. «fill the form, then submit it»): a change still waits as a card for their «موافق»,
        # so nothing runs here without approval.
        try:
            reply, more = await _turn(
                link,
                caller,
                conversation_id,
                [
                    _system(language, link, caller, here),
                    *past,
                    {
                        "role": "user",
                        "content": (
                            f"The user approved «{card.title}». "
                            + " ".join(report)
                            + " Tell them the outcome in one or two short lines. "
                            + (
                                "Do not call any tool again; explain what failed and why. "
                                if failed
                                else "If their request still has a step left (for example submitting after filling), "
                                "call that tool now: it will wait for their approval. "
                            )
                            + OUTCOME_LANGUAGE[language]
                        ),
                    },
                ],
                language,
                tuple(p.id for p in opened),
            )
            actions.extend(more)
        except Exception:  # noqa: BLE001 — the change already ran: say so plainly
            reply = ""
    if not reply or reply == FALLBACK[language]:
        reply = FALLBACK[language] if failed else DONE[language]
    reply_id = uuid.uuid4().hex
    await store.remember(
        caller.key,
        conversation_id,
        {"role": "assistant", "content": reply, "actions": actions or None, "id": reply_id},
        platform_id=here.id,
        session=caller.session,
    )
    store.note_tools(reply_id, [step["tool"] for step, _ in ran])
    return {"reply": reply, "actions": actions, "reply_id": reply_id}
