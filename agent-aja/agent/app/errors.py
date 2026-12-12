"""What a failed turn becomes for the caller: a plain 503 when the model is down, a plain 502 otherwise."""

import logging

from fastapi import HTTPException

from app import brain
from app.llm import AiUnavailable

logger = logging.getLogger("aja")

AI_UNAVAILABLE = {
    "ar": "خدمة الذكاء الاصطناعي غير متاحة الآن، فما قدرت أكمل طلبك. جرب بعد شوي.",
    "en": "The AI service is not available right now, so I couldn't finish this. Please try again later.",
}


def root_cause(error: BaseException) -> BaseException:
    """The MCP client runs in a task group, so an error can arrive wrapped in an ExceptionGroup."""
    while isinstance(error, BaseExceptionGroup) and error.exceptions:
        known = [e for e in error.exceptions if isinstance(e, AiUnavailable)]
        error = known[0] if known else error.exceptions[0]
    return error


async def answer(work, language: str, what: str) -> dict:
    try:
        return await work
    except Exception as error:
        if isinstance(root_cause(error), AiUnavailable):
            raise HTTPException(status_code=503, detail=AI_UNAVAILABLE[language]) from None
        logger.exception("%s failed", what)
        raise HTTPException(status_code=502, detail=brain.FALLBACK[language]) from error
