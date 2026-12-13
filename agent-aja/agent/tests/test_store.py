"""
Where Aja keeps chats and the approvals log, without a database: the in-memory backend
and the approvals the brain writes.
"""

import asyncio
import json
import unittest
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import patch

from app import brain, identity, store
from app.mcp_link import McpLink, ToolInfo, ToolResult

run = asyncio.run
ANA = "sub:ana"
SARA = "sub:sara"


def setUpModule():
    store.use_memory()


class TitlesTests(unittest.TestCase):
    def test_the_title_is_the_first_line_of_the_first_message(self):
        self.assertEqual(store.title_of("اكتب تقرير\nوبعدين شي ثاني"), "اكتب تقرير")
        self.assertEqual(len(store.title_of("ا" * 200)), 60)

    def test_the_models_attachment_note_is_shown_as_a_paperclip(self):
        note = brain.attachment_note([SimpleNamespace(name="logo.png", type="image/png", size=2048)])
        shown = store.display_text("حط الصورة" + note)
        self.assertEqual(shown, "حط الصورة\n📎 logo.png")
        self.assertNotIn("cannot see", shown)
        self.assertEqual(store.title_of("حط الصورة" + note), "حط الصورة")


class MemoryChatTests(unittest.TestCase):
    def setUp(self):
        store.use_memory()

    def test_the_current_chat_is_this_sign_in(self):
        run(store.remember(ANA, "c1", {"role": "user", "content": "هلا"}, session="login-1"))
        self.assertEqual(run(store.current(ANA, "login-1")), "c1")
        # A new sign-in starts a new chat (the old one stays in the history list).
        self.assertIsNone(run(store.current(ANA, "login-2")))
        self.assertIsNone(run(store.current("someone-else", "login-1")))

    def test_a_chat_is_remembered_and_listed_newest_first(self):
        run(store.remember(ANA, "c1", {"role": "user", "content": "الأول"}, {"role": "assistant", "content": "تمام"}))
        run(store.remember(ANA, "c2", {"role": "user", "content": "الثاني"}, {"role": "assistant", "content": "تمام"}))
        listed = run(store.conversations(ANA))
        self.assertEqual([c["title"] for c in listed], ["الثاني", "الأول"])
        self.assertEqual(run(store.history(ANA, "c1"))[0]["content"], "الأول")
        opened = run(store.conversation(ANA, "c1"))
        self.assertEqual([m["role"] for m in opened], ["user", "assistant"])

    def test_the_cards_of_a_reply_are_kept_with_it_and_show_how_they_ended(self):
        held = store.hold(ANA, "c1", "add_task", {"title": "x"}, "إضافة مهمة")
        card = {"type": "confirm", "action_id": held.action_id, "title": "إضافة مهمة", "summary": ["العنوان: x"]}
        button = {"type": "open_link", "label": "افتح", "url": "/tasks"}
        run(store.remember(ANA, "c1", {"role": "user", "content": "ضيف مهمة"},
                           {"role": "assistant", "content": "جاهز", "actions": [card, button]}))
        shown = run(store.conversation(ANA, "c1"))[1]["actions"]
        self.assertEqual(shown[0]["state"], "pending")  # still held: it can be answered
        self.assertEqual(shown[1], button)
        run(store.set_card_state(ANA, "c1", held.action_id, "approved"))
        self.assertEqual(run(store.conversation(ANA, "c1"))[1]["actions"][0]["state"], "approved")
        self.assertIsNone(run(store.conversation(ANA, "c1"))[0]["actions"])

    def test_a_card_nobody_answered_is_expired_once_the_agent_no_longer_holds_it(self):
        card = {"type": "confirm", "action_id": "gone", "title": "t", "summary": []}
        run(store.remember(ANA, "c1", {"role": "assistant", "content": "r", "actions": [card]}))
        self.assertEqual(run(store.conversation(ANA, "c1"))[0]["actions"][0]["state"], "expired")

    def test_one_person_never_sees_or_deletes_anothers_chat(self):
        run(store.remember(ANA, "c1", {"role": "user", "content": "سر"}))
        self.assertEqual(run(store.conversations(SARA)), [])
        self.assertIsNone(run(store.conversation(SARA, "c1")))
        self.assertEqual(run(store.history(SARA, "c1")), [])
        self.assertFalse(run(store.delete_conversation(SARA, "c1")))
        self.assertEqual(len(run(store.conversations(ANA))), 1)

    def test_delete_and_clear(self):
        for cid in ("a", "b"):
            run(store.remember(ANA, cid, {"role": "user", "content": cid}))
        self.assertTrue(run(store.delete_conversation(ANA, "a")))
        self.assertEqual([c["id"] for c in run(store.conversations(ANA))], ["b"])
        run(store.clear_conversations(ANA))
        self.assertEqual(run(store.conversations(ANA)), [])

    def test_the_model_gets_only_the_last_messages(self):
        with patch("app.config.HISTORY_MESSAGES", 4):
            for i in range(10):
                run(store.remember(ANA, "long", {"role": "user", "content": str(i)}))
            self.assertEqual([m["content"] for m in run(store.history(ANA, "long"))], ["6", "7", "8", "9"])


WRITE = ToolInfo("add_task", "إضافة مهمة", "Add a task", {"type": "object", "properties": {}}, False)


class FakeLink(McpLink):
    def __init__(self, error=False):
        super().__init__(session=object(), tools={WRITE.name: WRITE})
        self.error = error

    async def call(self, name, arguments):
        if self.error:
            return ToolResult(text="", data={"error": {"code": "NOT_ON_PAGE"}}, is_error=True)
        return ToolResult(text="", data={"ok": True})


def linked(link):
    @asynccontextmanager
    async def opener(token, language=None, platforms_opened=None):
        yield link

    return opener


def turn(content="", calls=None):
    return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content, tool_calls=calls or []))])


def call(name, arguments):
    return SimpleNamespace(id="c1", function=SimpleNamespace(name=name, arguments=json.dumps(arguments)))


class AuditTests(unittest.TestCase):
    """Every answer to a card leaves one line in the approvals log."""

    def setUp(self):
        store.use_memory()
        self.lines = []

        async def audit(user, cid, tool, arguments, decision, result=None, error_code=None, platform_id=None):
            self.lines.append((user, tool, decision, result, error_code))

        self.patches = [patch.object(store._memory, "audit", audit)]
        for p in self.patches:
            p.start()
        self.who = identity.Caller(token="T", key=ANA)

    def tearDown(self):
        for p in self.patches:
            p.stop()

    def _card(self, link, cid):
        queue = [turn(calls=[call("add_task", {})]), turn("جهزتها")]

        async def complete(messages, tools=None):
            return queue.pop(0) if queue else turn("تم")

        with patch.object(brain, "open_link", linked(link)), patch.object(brain.llm, "complete", complete):
            card = run(brain.chat(self.who, cid, "ضيف", "ar"))["actions"][0]
        return card, complete

    def test_approved_and_it_worked(self):
        link = FakeLink()
        card, complete = self._card(link, "k1")
        with patch.object(brain, "open_link", linked(link)), patch.object(brain.llm, "complete", complete):
            run(brain.confirm(self.who, "k1", card["action_id"], True, "ar"))
        self.assertEqual(self.lines, [(ANA, "add_task", "approved", "success", None)])

    def test_approved_but_the_platform_refused(self):
        link = FakeLink(error=True)
        card, complete = self._card(link, "k2")
        with patch.object(brain, "open_link", linked(link)), patch.object(brain.llm, "complete", complete):
            run(brain.confirm(self.who, "k2", card["action_id"], True, "ar"))
        self.assertEqual(self.lines, [(ANA, "add_task", "approved", "failed", "NOT_ON_PAGE")])

    def test_cancelled(self):
        link = FakeLink()
        card, _ = self._card(link, "k3")
        with patch.object(brain, "open_link", linked(link)):
            run(brain.confirm(self.who, "k3", card["action_id"], False, "ar"))
        self.assertEqual(self.lines, [(ANA, "add_task", "cancelled", None, None)])


class RecordingLink(McpLink):
    """Two changing tools; a call with {"fail": true} is refused by the platform."""

    def __init__(self):
        a = ToolInfo("step_a", "الخطوة الأولى", "A", {"type": "object", "properties": {"x": {"title": "س"}}}, False)
        b = ToolInfo("step_b", "الخطوة الثانية", "B", {"type": "object", "properties": {"y": {"title": "ص"}}}, False)
        super().__init__(session=object(), tools={a.name: a, b.name: b})
        self.calls = []

    async def call(self, name, arguments):
        self.calls.append((name, arguments))
        if arguments.get("fail"):
            return ToolResult(text="", data={"error": {"code": "REFUSED"}}, is_error=True)
        return ToolResult(text="", data={"ok": True})


class OneCardTests(unittest.TestCase):
    """Everything the model prepares in one turn is ONE card: one approval, steps run in order."""

    def setUp(self):
        store.use_memory()
        self.who = identity.Caller(token="T", key=ANA)
        self.audited = []

        async def audit(user, cid, tool, arguments, decision, result=None, error_code=None, platform_id=None):
            self.audited.append((tool, decision, result, error_code))

        self.patch = patch.object(store._memory, "audit", audit)
        self.patch.start()

    def tearDown(self):
        self.patch.stop()

    def _prepare(self, link, cid):
        second = SimpleNamespace(id="c2", function=SimpleNamespace(name="step_b", arguments=json.dumps({"y": "2"})))
        queue = [turn(calls=[call("step_a", {"x": "1"}), second]), turn("جهزتها")]

        async def complete(messages, tools=None):
            return queue.pop(0) if queue else turn("تم")

        with patch.object(brain, "open_link", linked(link)), patch.object(brain.llm, "complete", complete):
            return run(brain.chat(self.who, cid, "سوّ الخطوتين", "ar"))

    def test_two_changes_in_one_turn_are_one_card_listing_both(self):
        link = RecordingLink()
        answer = self._prepare(link, "o1")
        cards = [a for a in answer["actions"] if a["type"] == "confirm"]
        self.assertEqual(len(cards), 1)
        self.assertEqual(cards[0]["title"], "2 إجراءات بموافقة واحدة")
        self.assertEqual([i["title"] for i in cards[0]["items"]], ["الخطوة الأولى", "الخطوة الثانية"])
        self.assertEqual(cards[0]["items"][0]["summary"], ["س: 1"])
        self.assertEqual(link.calls, [], "nothing runs before the one «موافق»")

    def test_one_approval_runs_all_steps_in_order(self):
        link = RecordingLink()
        card = self._prepare(link, "o2")["actions"][0]

        async def complete(messages, tools=None):
            return turn("تم ✅")

        with patch.object(brain, "open_link", linked(link)), patch.object(brain.llm, "complete", complete):
            run(brain.confirm(self.who, "o2", card["action_id"], True, "ar"))
        self.assertEqual([c[0] for c in link.calls], ["step_a", "step_b"])
        self.assertEqual(
            [a[:3] for a in self.audited],
            [("step_a", "approved", "success"), ("step_b", "approved", "success")],
        )

    def test_a_failed_step_stops_the_rest(self):
        link = RecordingLink()
        card = self._prepare(link, "o3")["actions"][0]
        store._cards[card["action_id"]].steps[0]["arguments"] = {"x": "1", "fail": True}  # the first one is refused

        async def complete(messages, tools=None):
            return turn("ما نجحت الخطوة الأولى")

        with patch.object(brain, "open_link", linked(link)), patch.object(brain.llm, "complete", complete):
            done = run(brain.confirm(self.who, "o3", card["action_id"], True, "ar"))
        self.assertEqual([c[0] for c in link.calls], ["step_a"], "the second step never ran")
        self.assertEqual(
            self.audited,
            [("step_a", "approved", "failed", "REFUSED"), ("step_b", "cancelled", None, "SKIPPED_AFTER_FAILURE")],
        )
        self.assertEqual(done["reply"], "ما نجحت الخطوة الأولى")

    def test_cancelling_the_card_cancels_every_step(self):
        link = RecordingLink()
        card = self._prepare(link, "o4")["actions"][0]
        with patch.object(brain, "open_link", linked(link)):
            run(brain.confirm(self.who, "o4", card["action_id"], False, "ar"))
        self.assertEqual(link.calls, [])
        self.assertEqual([a[:2] for a in self.audited], [("step_a", "cancelled"), ("step_b", "cancelled")])


class CompletenessTests(unittest.TestCase):
    """One message = ONE card: before it is shown the model re-reads the message once and adds what is still missing."""

    def _link(self):
        fill = ToolInfo("fill", "تعبئة", "F", {"type": "object", "properties": {"x": {}}}, False)
        put = ToolInfo("put_image", "إرفاق صورة", "P", {"type": "object", "properties": {"attachmentName": {}}}, False)
        return McpLink(session=object(), tools={fill.name: fill, put.name: put})

    def _chat(self, queue, attachments):
        store.use_memory()
        seen = []

        async def complete(messages, tools=None):
            seen.append(messages[-1]["content"])
            return queue.pop(0)

        who = identity.Caller(token="T", key=ANA)
        with patch.object(brain, "open_link", linked(self._link())), patch.object(brain.llm, "complete", complete):
            return run(brain.chat(who, "nz", "عبّ وضيف الصورة", "ar", attachments)), seen

    def test_the_second_chance_makes_one_card_with_both_steps(self):
        put = SimpleNamespace(id="c2", function=SimpleNamespace(name="put_image", arguments=json.dumps({"attachmentName": "logo.png"})))
        queue = [turn(calls=[call("fill", {"x": "1"})]), turn("جهزتها"), turn(calls=[put]), turn("جهزت الاثنين")]
        answer, seen = self._chat(queue, [SimpleNamespace(name="logo.png", type="image/png", size=10)])
        cards = [a for a in answer["actions"] if a["type"] == "confirm"]
        self.assertEqual(len(cards), 1)
        self.assertEqual([i["title"] for i in cards[0]["items"]], ["تعبئة", "إرفاق صورة"])
        self.assertEqual(answer["reply"], "جهزت الاثنين")
        self.assertTrue(any("Before you finish" in s for s in seen), "the model was asked to look for a missing step")

    def test_when_nothing_is_missing_the_card_stays_a_single_step(self):
        queue = [turn(calls=[call("fill", {"x": "1"})]), turn("جهزتها"), turn("جهزتها")]
        answer, seen = self._chat(queue, [])
        self.assertEqual(len(seen), 3, "one extra look, no more")
        self.assertNotIn("items", [a for a in answer["actions"] if a["type"] == "confirm"][0])

    def test_no_extra_look_when_nothing_needs_approval(self):
        queue = [turn("هلا، كيف أساعدك؟")]
        answer, seen = self._chat(queue, [])
        self.assertEqual(len(seen), 1)
        self.assertEqual(answer["actions"], [])

    def test_everything_prepared_in_the_first_reply_is_one_card(self):
        put = SimpleNamespace(id="c2", function=SimpleNamespace(name="put_image", arguments=json.dumps({"attachmentName": "logo.png"})))
        queue = [turn(calls=[call("fill", {"x": "1"}), put]), turn("جهزتهم"), turn("جهزتهم")]
        answer, seen = self._chat(queue, [SimpleNamespace(name="logo.png", type="image/png", size=10)])
        self.assertEqual(len(seen), 3)
        cards = [a for a in answer["actions"] if a["type"] == "confirm"]
        self.assertEqual(len(cards), 1)
        self.assertEqual(len(cards[0]["items"]), 2)


class NextStepTests(unittest.TestCase):
    def test_after_an_approval_the_model_can_propose_the_next_step_as_a_new_card(self):
        store.use_memory()
        link = FakeLink()
        who = identity.Caller(token="T", key=ANA)
        first = [turn(calls=[call("add_task", {})]), turn("جهزتها"), turn("جهزتها")]

        async def complete(messages, tools=None):
            return first.pop(0)

        with patch.object(brain, "open_link", linked(link)), patch.object(brain.llm, "complete", complete):
            card = run(brain.chat(who, "n1", "ضيف ثم ضيف", "ar"))["actions"][0]

        second = [turn(calls=[call("add_task", {})]), turn("تمام، جهزت الخطوة الثانية"), turn("تمام، جهزت الخطوة الثانية")]

        async def complete_after(messages, tools=None):
            return second.pop(0)

        with patch.object(brain, "open_link", linked(link)), patch.object(brain.llm, "complete", complete_after):
            done = run(brain.confirm(who, "n1", card["action_id"], True, "ar"))
        cards = [a for a in done["actions"] if a["type"] == "confirm"]
        self.assertEqual(len(cards), 1, "the next step waits for its own approval")
        self.assertEqual(done["reply"], "تمام، جهزت الخطوة الثانية")

if __name__ == "__main__":
    unittest.main()
