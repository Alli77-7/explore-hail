"""Tests for the AI service. Run from the ai folder:  .venv\\Scripts\\python -m pytest tests -q

They use the trained model in ai/models and images from the test split (never trained on)."""
import io
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from src import app as app_module
from src.hail_letters import CLASSES

AI_DIR = Path(__file__).resolve().parents[1]
TEST_DIR = AI_DIR / "dataset" / "build" / "test"
needs_model = pytest.mark.skipif(
    not (AI_DIR / "models" / "resnet18_best.pth").exists(), reason="no trained model"
)


@pytest.fixture(scope="module")
def client():
    with TestClient(app_module.app) as test_client:   # runs the start-up that loads the model
        yield test_client


def png_bytes(size=(64, 64), colour=(128, 128, 128)):
    buffer = io.BytesIO()
    Image.new("RGB", size, colour).save(buffer, format="PNG")
    return buffer.getvalue()


@needs_model
def test_health_reports_the_model(client):
    assert client.get("/").json() == {"status": "running", "service": "Explore Hail AI", "model_loaded": True}


@needs_model
def test_model_is_loaded_once(client, monkeypatch):
    loaded = app_module.state["predictor"]
    monkeypatch.setattr(app_module, "LetterPredictor", lambda: pytest.fail("loaded again"))
    for _ in range(2):
        assert client.post("/predict", files={"file": ("a.png", png_bytes(), "image/png")}).status_code == 200
    assert app_module.state["predictor"] is loaded


@needs_model
def test_answer_shape(client):
    response = client.post("/predict", files={"file": ("a.png", png_bytes((300, 120)), "image/png")})
    assert response.status_code == 200
    prediction = response.json()["prediction"]
    candidates = [prediction["best"], *prediction["alternatives"]]
    assert len(candidates) == 3
    assert len({c["id"] for c in candidates}) == 3
    assert all(c["id"] in CLASSES for c in candidates)
    scores = [c["confidence"] for c in candidates]
    assert scores == sorted(scores, reverse=True)
    assert 0 <= sum(scores) <= 100.01
    assert prediction["is_letter"] == (prediction["best"]["id"] != "none")


@needs_model
@pytest.mark.parametrize("cls", ["hah", "feh", "yeh", "qaf", "beh", "reh", "noon", "none"])
def test_letters_from_the_test_split(client, cls):
    """Most held-out images of a letter are read as that letter, through the real API."""
    paths = sorted((TEST_DIR / cls).glob("*.png"))
    if not paths:
        pytest.skip(f"no test images for {cls} (run src.build_dataset)")
    right = 0
    for path in paths:
        response = client.post("/predict", files={"file": (path.name, path.read_bytes(), "image/png")})
        right += response.json()["prediction"]["best"]["id"] == cls
    assert right / len(paths) >= 0.7, f"{cls}: {right}/{len(paths)}"


@needs_model
def test_bad_uploads_are_refused(client):
    text = client.post("/predict", files={"file": ("x.txt", b"hello", "text/plain")})
    assert text.status_code == 400
    fake = client.post("/predict", files={"file": ("x.png", b"not really a png", "image/png")})
    assert fake.status_code == 400
    big = client.post("/predict", files={"file": ("x.png", b"0" * (5 * 1024 * 1024 + 1), "image/png")})
    assert big.status_code == 413


def test_without_a_model_the_service_says_so(monkeypatch):
    def missing():
        raise FileNotFoundError("no model")
    monkeypatch.setattr(app_module, "LetterPredictor", missing)
    with TestClient(app_module.app) as test_client:
        assert test_client.get("/").json()["model_loaded"] is False
        response = test_client.post("/predict", files={"file": ("a.png", png_bytes(), "image/png")})
        assert response.status_code == 503
