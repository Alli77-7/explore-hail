"""
Aja's agent: the screen's calls, the person's chat history, and a health check.

  POST   /chat           {conversation_id, message, language, attachments?, context?} -> {reply, actions}
                         (context: path, title and visible text of the page, when the platform turns it on)
                         (attachments: name, type, size only — the file itself never reaches the agent)
  POST   /confirm        {conversation_id, action_id, approved, language}   -> {reply, actions}
  GET    /conversations                 -> [{id, title, updated_at}]   the person's chats
  GET    /conversations/current         -> {id, messages} the chat they are in (this sign-in), or {id: null}
  GET    /conversations/{id}            -> {id, messages: [{role, content}]}
  DELETE /conversations/{id}            -> {deleted}
  DELETE /conversations                 -> {deleted: true}              all of the person's chats
  POST   /feedback       {conversation_id, reply_id, rating: "up" | "down" | null}  -> {saved: true}
  GET    /briefing?language             -> {notice, sections}   what waits for the person (no model involved)
  GET    /health

  /chat and /confirm also return `reply_id` for a reply the person can rate.
"""

import logging
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from app import brain, briefing, config, errors, store
from app.identity import Caller, caller

logging.basicConfig(level=logging.INFO)
# httpx logs every request URL at INFO: no tokens are in URLs, but no noise either.
logging.getLogger("httpx").setLevel(logging.WARNING)
logger = logging.getLogger("aja")

# Same length as the AJA_CONVERSATIONS key (a UUID is 36).
ConversationId = Field(min_length=1, max_length=64)


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield


app = FastAPI(title="Aja agent", docs_url=None, redoc_url=None, lifespan=lifespan)

if config.CORS_ORIGINS:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=config.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["POST", "GET", "DELETE"],
        allow_headers=["content-type", "authorization", "x-aja-key"],
    )


class Attachment(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    type: str = Field(min_length=1, max_length=100)
    size: int = Field(ge=0, le=100_000_000)


class PageContext(BaseModel):
    """What the person is looking at (the screen reads it only when the platform turns it on)."""

    path: str | None = Field(default=None, max_length=300)
    title: str | None = Field(default=None, max_length=200)
    screen: str | None = Field(default=None, max_length=4000)


class ChatRequest(BaseModel):
    conversation_id: str = ConversationId
    message: str = Field(min_length=1, max_length=4000)
    language: Literal["ar", "en"] = "ar"
    attachments: list[Attachment] = Field(default_factory=list, max_length=config.MAX_ATTACHMENTS)
    context: PageContext | None = None


class ConfirmRequest(BaseModel):
    conversation_id: str = ConversationId
    action_id: str = Field(min_length=1, max_length=100)
    approved: bool
    language: Literal["ar", "en"] = "ar"


class FeedbackRequest(BaseModel):
    conversation_id: str = ConversationId
    reply_id: str = Field(min_length=1, max_length=64)
    # None takes the rating back.
    rating: Literal["up", "down"] | None = None


@app.get("/health")
async def health() -> dict:
    return {
        "ok": True,
        "platform": config.PLATFORM_NAME,
        "model": config.LLM_MODEL,
        "mcp": "http" if config.MCP_URL else "stdio" if config.MCP_COMMAND else "none",
        "store": store.backend_name(),
    }


_answer = errors.answer


@app.post("/chat")
async def chat(request: ChatRequest, who: Caller = Depends(caller)) -> dict:
    return await _answer(
        brain.chat(
            who,
            request.conversation_id,
            request.message.strip(),
            request.language,
            request.attachments,
            request.context,
        ),
        request.language,
        "chat",
    )


@app.post("/confirm")
async def confirm(request: ConfirmRequest, who: Caller = Depends(caller)) -> dict:
    return await _answer(
        brain.confirm(who, request.conversation_id, request.action_id, request.approved, request.language),
        request.language,
        "confirm",
    )


@app.post("/feedback")
async def feedback(request: FeedbackRequest, who: Caller = Depends(caller)) -> dict:
    """👍👎 on one of the person's own replies."""
    if not await store.feedback(who.key, request.conversation_id, request.reply_id, request.rating):
        raise HTTPException(status_code=404, detail="not_found")
    return {"saved": True}


@app.get("/briefing")
async def morning_summary(
    language: Literal["ar", "en"] = "ar",
    who: Caller = Depends(caller),
) -> dict:
    return await briefing.summary(who, language)


@app.get("/conversations")
async def conversations(who: Caller = Depends(caller)) -> list[dict]:
    return await store.conversations(who.key)


@app.get("/conversations/current")
async def current_conversation(who: Caller = Depends(caller)) -> dict:
    """The chat this person is in: it goes with them to every page until they sign out."""
    cid = await store.current(who.key, who.session)
    if cid is None:
        return {"id": None, "messages": []}
    return {"id": cid, "messages": await store.conversation(who.key, cid) or []}


@app.get("/conversations/{conversation_id}")
async def conversation(conversation_id: str, who: Caller = Depends(caller)) -> dict:
    messages = await store.conversation(who.key, conversation_id[:64])
    if messages is None:  # not found, or someone else's: the same answer
        raise HTTPException(status_code=404, detail="not_found")
    return {"id": conversation_id, "messages": messages}


@app.delete("/conversations/{conversation_id}")
async def delete_conversation(conversation_id: str, who: Caller = Depends(caller)) -> dict:
    return {"deleted": await store.delete_conversation(who.key, conversation_id[:64])}


@app.delete("/conversations")
async def clear_conversations(who: Caller = Depends(caller)) -> dict:
    await store.clear_conversations(who.key)
    return {"deleted": True}
