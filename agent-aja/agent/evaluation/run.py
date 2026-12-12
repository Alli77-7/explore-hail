"""
Quality check: asks a platform's set of questions to the real model with the
platform's real tools, and says which answers are right and what changed since the last run.

  cd <the agent folder>
  python -m evaluation.run <questions.json>              # run them all
  python -m evaluation.run <questions.json> --check      # only check the file against the tools (no model)
  python -m evaluation.run <questions.json> --only q03,q07 --repeat 3

Nothing is ever changed: a tool that changes data only becomes a card, and no card is approved.
Tools that read do run, as the person whose session token is in AJA_EVAL_TOKEN (use a test account).
Nothing is written to the chats or the usage numbers.

Exit: 0 all passed, 1 some failed, 2 could not run (the file, the tools or the model).
"""

import argparse
import asyncio
import json
import os
import sys
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

from app import brain, config, platforms
from app.identity import Caller
from app.llm import AiUnavailable
from app.mcp_link import open_link
from evaluation import checks


def load(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    questions = data.get("questions") if isinstance(data, dict) else None
    if not isinstance(questions, list) or not questions:
        raise ValueError("the file needs a «questions» list")
    ids = [str(q.get("id") or "") for q in questions]
    if not all(ids) or len(set(ids)) != len(ids):
        raise ValueError("every question needs its own «id»")
    return data


def _root_cause(error: BaseException) -> BaseException:
    while isinstance(error, BaseExceptionGroup) and error.exceptions:
        known = [e for e in error.exceptions if isinstance(e, AiUnavailable)]
        error = known[0] if known else error.exceptions[0]
    return error


async def ask(question: dict, here, caller: Caller) -> dict:
    """One question, answered once: {passed, failures, reply, calls} or {error}."""
    language = question.get("language") or "ar"
    opened = platforms.opened_for(here)
    attachments = [SimpleNamespace(**a) for a in question.get("attachments") or []]
    message = question["question"] + brain.attachment_note(attachments)
    calls: list[tuple[str, dict]] = []
    try:
        async with open_link(caller.token, language, opened) as link:
            messages = [
                brain._system(language, link, caller, here),
                *(question.get("history") or []),
                {"role": "user", "content": message},
            ]
            reply, actions = await brain._turn(
                link, caller, f"eval-{question['id']}", messages, language, tuple(p.id for p in opened), calls
            )
            tool_names = list(link.tools)
    except Exception as error:  # noqa: BLE001 — one question that cannot run never stops the others
        cause = _root_cause(error)
        return {"error": f"{type(cause).__name__}: {cause}"[:300]}
    reply = reply or brain.FALLBACK[language]
    card = any(a.get("type") == "confirm" for a in actions)
    failures = checks.always(question["question"], reply, card, tool_names, brain.FALLBACK[language])
    failures += checks.expected(question["expect"], calls, reply, card)
    return {"passed": not failures, "failures": failures, "reply": reply, "calls": [list(c) for c in calls], "card": card}


async def known_tools(here, caller: Caller) -> list[str]:
    async with open_link(caller.token, "ar", platforms.opened_for(here)) as link:
        return list(link.tools)


async def run_questions(questions: list[dict], here, caller: Caller, repeat: int) -> list[dict]:
    results = []
    for question in questions:
        runs = [await ask(question, here, caller) for _ in range(repeat)]
        errors = [r["error"] for r in runs if "error" in r]
        answered = [r for r in runs if "error" not in r]
        result = {
            "id": question["id"],
            "question": question["question"],
            "runs": len(answered),
            "passed": sum(1 for r in answered if r["passed"]),
            "failures": sorted({f for r in answered for f in r["failures"]}),
            "errors": sorted(set(errors)),
            # The first wrong answer is the one worth reading; else the first answer.
            "sample": next((r for r in answered if not r["passed"]), answered[0] if answered else None),
        }
        mark = "⚠️" if not answered else "✅" if result["passed"] == len(answered) else "❌"
        score = f" {result['passed']}/{len(answered)}" if repeat > 1 else ""
        print(f"{mark} {question['id']}{score}  {question['question']}")
        for line in result["failures"] or result["errors"]:
            print(f"      - {line}")
        results.append(result)
    return results


def verdict(result: dict) -> bool | None:
    """True: right every time. False: wrong at least once. None: could not be asked."""
    return None if not result["runs"] else result["passed"] == result["runs"]


def compare(now: list[dict], before: list[dict]) -> tuple[list[str], list[str]]:
    """(ids that passed last time and fail now, ids that failed and pass now)."""
    old = {r["id"]: verdict(r) for r in before}
    broke = [r["id"] for r in now if old.get(r["id"]) is True and verdict(r) is False]
    fixed = [r["id"] for r in now if old.get(r["id"]) is False and verdict(r) is True]
    return broke, fixed


def previous_run(folder: Path, platform_id: str) -> dict | None:
    for path in sorted(folder.glob(f"{platform_id}-*.json"), reverse=True):
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except ValueError:
            continue
    return None


def save(folder: Path, report: dict) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    ignore = folder / ".gitignore"
    if not ignore.exists():  # the replies hold the platform's data: never committed
        ignore.write_text("*\n", encoding="utf-8")
    path = folder / f"{report['platform']}-{datetime.now():%Y%m%d-%H%M%S-%f}.json"
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return path


async def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m evaluation.run", description="Aja's quality check.")
    parser.add_argument("questions", type=Path)
    parser.add_argument("--only", help="these question ids only, comma separated")
    parser.add_argument("--repeat", type=int, default=1, help="ask each question this many times")
    parser.add_argument("--check", action="store_true", help="check the file against the tools; no model")
    parser.add_argument("--out", type=Path, help="where reports go (default: results/ next to the questions)")
    args = parser.parse_args(argv)

    try:
        data = load(args.questions)
        caller = Caller(token=os.getenv("AJA_EVAL_TOKEN") or None, key="eval")
        here = platforms.current()
        tools = await known_tools(here, caller)
    except Exception as error:  # noqa: BLE001 — said plainly, with exit code 2
        cause = _root_cause(error)
        print(f"Could not start: {type(cause).__name__}: {cause}")
        return 2

    questions = data["questions"]
    if args.only:
        wanted = {i.strip() for i in args.only.split(",")}
        missing = wanted - {q["id"] for q in questions}
        if missing:
            print(f"No such question: {', '.join(sorted(missing))}")
            return 2
        questions = [q for q in questions if q["id"] in wanted]

    broken = {q["id"]: found for q in questions if (found := checks.problems_in(q, tools))}
    if broken:
        print(f"Tools on {here.name}: {', '.join(tools) or 'none (is its MCP running?)'}")
        for qid, found in broken.items():
            print(f"❌ {qid}: {'; '.join(found)}")
        return 2
    if args.check:
        print(f"✅ {len(questions)} question(s) match the {len(tools)} tool(s) of {here.name}.")
        return 0

    print(f"{here.name} · {config.LLM_MODEL} · {len(questions)} question(s) × {max(1, args.repeat)}\n")
    results = await run_questions(questions, here, caller, max(1, args.repeat))
    asked = [r for r in results if r["runs"]]
    if not asked:
        print("\nNo question could be asked (is the model reachable from this network?). Nothing saved.")
        return 2
    passed = sum(1 for r in asked if verdict(r))
    folder = args.out or args.questions.resolve().parent / "results"
    before = previous_run(folder, here.id)
    report = {
        "platform": here.id,
        "model": config.LLM_MODEL,
        "at": datetime.now().isoformat(timespec="seconds"),
        "passed": passed,
        "total": len(asked),
        "questions": results,
    }
    path = save(folder, report)
    skipped = len(results) - len(asked)
    print(f"\nPassed {passed} of {len(asked)} ({round(100 * passed / len(asked))}%)"
          + (f", {skipped} could not be asked" if skipped else ""))
    if before:
        broke, fixed = compare(results, before["questions"])
        print(f"Since {before['at']}: newly failing: {', '.join(broke) or 'none'} · fixed: {', '.join(fixed) or 'none'}")
    print(f"Report: {path}")
    return 0 if passed == len(asked) and not skipped else 1


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):  # Arabic on a Windows console
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    sys.exit(asyncio.run(main()))
