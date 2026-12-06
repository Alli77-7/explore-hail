# Development: AI_ENV=development .venv\Scripts\python -m uvicorn src.app:app --reload --port 8000
# Production:  .venv\Scripts\python -m uvicorn src.app:app --port 8000  (no --reload; /docs is off)
import io
import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.concurrency import run_in_threadpool

from .predict import LetterPredictor, open_image


# The interactive /docs pages are only for development (AI_ENV=development).
IS_DEVELOPMENT = os.environ.get("AI_ENV", "production") == "development"
MAX_IMAGE_BYTES = 5 * 1024 * 1024
ALLOWED_TYPES = {"image/jpeg", "image/png", "image/bmp", "image/webp"}

logger = logging.getLogger("explore_hail_ai")
state = {"predictor": None}


@asynccontextmanager
async def lifespan(_app):
    # The model is loaded once, when the service starts, and shared by every request.
    try:
        state["predictor"] = LetterPredictor()
        logger.info("Model loaded")
    except FileNotFoundError:
        state["predictor"] = None
        logger.error("No trained model in ai/models: run src.build_dataset and src.train first")
    yield
    state["predictor"] = None


app = FastAPI(
    title="Explore Hail AI API",
    version="2.0",
    lifespan=lifespan,
    docs_url="/docs" if IS_DEVELOPMENT else None,
    redoc_url="/redoc" if IS_DEVELOPMENT else None,
    openapi_url="/openapi.json" if IS_DEVELOPMENT else None,
)


@app.get("/")
def health_check():
    return {
        "status": "running",
        "service": "Explore Hail AI",
        "model_loaded": state["predictor"] is not None,
    }


@app.post("/predict")
async def predict(file: UploadFile = File(...)):
    predictor = state["predictor"]
    if predictor is None:
        raise HTTPException(status_code=503, detail="Model not loaded")

    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(status_code=400, detail="Invalid image type")

    data = await file.read(MAX_IMAGE_BYTES + 1)
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image must be 5 MB or smaller")

    try:
        image = open_image(io.BytesIO(data))
    except Exception:
        raise HTTPException(status_code=400, detail="Could not read this image")

    try:
        # The model runs off the event loop so one prediction does not hold up the others.
        result = await run_in_threadpool(predictor.predict, image)
    except Exception:
        # The reason stays in the server log; the visitor gets no technical details.
        logger.exception("Prediction failed")
        raise HTTPException(status_code=422, detail="Could not read this image")

    return {"success": True, "prediction": result}
