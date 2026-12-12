"""
Who is asking: the person behind a request, from the session token the page sends.

  - AJA_JWT_SECRET set: every call must carry a session token signed by the Explore Hail backend (HS256, the
    backend's JWT_SECRET), in `Authorization: Bearer …` or in the session cookie, not expired and with a `sub`.
    The person is `user:<sub>`. (Whether the account still exists is the backend's to say: the MCP server
    checks it when a tool runs.)
  - No secret: the token is passed on to the MCP as it is, and the MCP server decides. The person is then named
    by a hash of the token, so two people never share a chat.
  - A shared secret (AJA_AGENT_KEY) lets the platform's own backend relay the chat in the X-Aja-Key header;
    a wrong one is refused.
  - Nothing at all: refused, unless AJA_ALLOW_ANONYMOUS is on (local trying only: everyone is one person).
"""

import hashlib
import hmac
import logging
from dataclasses import dataclass

from fastapi import HTTPException, Request

from app import config

logger = logging.getLogger("aja")

SECRET_HEADER = "X-Aja-Key"


@dataclass(frozen=True)
class Caller:
    token: str | None
    key: str  # who owns the chats: the same person always gets the same key
    session: str | None = None  # one sign-in (the token's `start`): the chat goes on until the next one
    role: str | None = None  # the person's role in the platform, from the token


def _token(request: Request) -> str | None:
    header = request.headers.get("authorization", "")
    if header.lower().startswith("bearer ") and header[7:].strip():
        return header[7:].strip()
    return request.cookies.get(config.SESSION_COOKIE) or None


def _verified(token: str) -> Caller:
    import jwt

    try:
        claims = jwt.decode(token, config.JWT_SECRET, algorithms=["HS256"], options={"require": ["exp", "sub"], "verify_sub": False})
    except (jwt.PyJWTError, ValueError, TypeError):
        raise HTTPException(status_code=401, detail="Sign in again.") from None
    sub = str(claims.get("sub") or "").strip()
    # The backend's other tokens (a phone check, for example) are not a signed-in person.
    if not sub or claims.get("purpose"):
        raise HTTPException(status_code=401, detail="Sign in again.")
    start = claims.get("start")
    role = claims.get("role")
    return Caller(
        token=token,
        key=f"user:{sub}",
        session=str(start) if start else None,
        role=str(role) if role else None,
    )


def caller(request: Request) -> Caller:
    """FastAPI dependency: the person asking, or a refusal."""
    sent_secret = request.headers.get(SECRET_HEADER)
    secret_ok = False
    if config.AGENT_SHARED_SECRET and sent_secret is not None:
        if not hmac.compare_digest(sent_secret.encode(), config.AGENT_SHARED_SECRET.encode()):
            raise HTTPException(status_code=403, detail="Not allowed.")
        secret_ok = True

    token = _token(request)
    if config.JWT_SECRET:
        if not token:
            raise HTTPException(status_code=401, detail="Sign in first.")
        return _verified(token)
    if token:
        return Caller(token=token, key="token:" + hashlib.sha256(token.encode()).hexdigest()[:32])
    if secret_ok:
        return Caller(token=None, key="service")
    if config.ALLOW_ANONYMOUS:
        return Caller(token=None, key="anonymous")
    raise HTTPException(status_code=401, detail="Sign in first.")
