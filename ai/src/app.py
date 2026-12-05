# Development: AI_ENV=development python -m uvicorn src.app:app --reload
# Production:  python -m uvicorn src.app:app  (no --reload; /docs is off)
import os
import tempfile

from fastapi import FastAPI, UploadFile, File, HTTPException

from .predict import predict_image


# The interactive /docs pages are only for development (AI_ENV=development).
IS_DEVELOPMENT = os.environ.get("AI_ENV", "production") == "development"
MAX_IMAGE_BYTES = 5 * 1024 * 1024
# The saved file's extension comes from the checked type, never from the uploaded name.
SUFFIXES = {"image/jpeg": ".jpg", "image/png": ".png", "image/bmp": ".bmp"}

app = FastAPI(
    title="Explore Hail AI API",
    version="1.0",
    docs_url="/docs" if IS_DEVELOPMENT else None,
    redoc_url="/redoc" if IS_DEVELOPMENT else None,
    openapi_url="/openapi.json" if IS_DEVELOPMENT else None,
)


@app.get("/")
def health_check():
    return {
        "status": "running",
        "service": "Explore Hail AI"
    }


@app.post("/predict")
async def predict(
    file: UploadFile = File(...)
):
    allowed_types = {
        "image/jpeg",
        "image/png",
        "image/bmp"
    }

    if file.content_type not in allowed_types:
        raise HTTPException(
            status_code=400,
            detail="Invalid image type"
        )

    data = await file.read(MAX_IMAGE_BYTES + 1)
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image must be 5 MB or smaller")

    temp_path = None

    try:
        with tempfile.NamedTemporaryFile(
            delete=False,
            suffix=SUFFIXES[file.content_type]
        ) as temp_file:
            temp_file.write(data)
            temp_path = temp_file.name

        try:
            result = predict_image(temp_path)
        except Exception:
            # The reason stays in the server log; the visitor gets no technical details.
            import logging
            logging.exception("Prediction failed")
            raise HTTPException(status_code=422, detail="Could not read this image")

        return {
            "success": True,
            "prediction": result
        }

    finally:
        if temp_path and os.path.exists(temp_path):
            os.remove(temp_path)

