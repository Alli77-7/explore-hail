"""Recognises one Thamudic letter in an image.

The model and its class list (models/classes.json, written by train.py next to the
weights) are loaded once by LetterPredictor; every request reuses them.

    ai\\.venv\\Scripts\\python -m src.predict path\\to\\image.png
"""
import json
import sys
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageOps

from .model import create_model
from .preprocess import preprocess_image, eval_transforms

MODELS_DIR = Path(__file__).resolve().parents[1] / "models"
MODEL_PATH = MODELS_DIR / "resnet18_best.pth"
CLASSES_PATH = MODELS_DIR / "classes.json"
TOP_K = 3
MAX_PIXELS = 40_000_000   # refuse decompression bombs before decoding


def pad_to_square(image):
    """Pad with the edge colour so a tall or wide photo is not squashed."""
    width, height = image.size
    if width == height:
        return image
    edge = np.concatenate([
        np.asarray(image)[0], np.asarray(image)[-1],
        np.asarray(image)[:, 0], np.asarray(image)[:, -1],
    ])
    fill = tuple(int(v) for v in np.median(edge, axis=0))
    side = max(width, height)
    canvas = Image.new("RGB", (side, side), fill)
    canvas.paste(image, ((side - width) // 2, (side - height) // 2))
    return canvas


class LetterPredictor:
    def __init__(self, model_path=MODEL_PATH, classes_path=CLASSES_PATH):
        meta = json.loads(Path(classes_path).read_text(encoding="utf-8"))
        self.classes = meta["classes"]
        self.model, self.device = create_model(len(self.classes))
        self.model.load_state_dict(torch.load(model_path, map_location=self.device))
        self.model.eval()

    def predict(self, image):
        """image: a PIL image. Returns the best guess and the next ones, confidence in %."""
        image = ImageOps.exif_transpose(image).convert("RGB")
        image = pad_to_square(image)
        tensor = eval_transforms(preprocess_image(image)).unsqueeze(0).to(self.device)
        with torch.no_grad():
            probabilities = torch.softmax(self.model(tensor), dim=1)[0]
        top = torch.topk(probabilities, TOP_K)
        candidates = [
            {**self.classes[index], "confidence": round(float(p) * 100, 2)}
            for p, index in zip(top.values.tolist(), top.indices.tolist())
        ]
        best = candidates[0]
        return {
            "is_letter": best["id"] != "none",
            "best": best,
            "alternatives": candidates[1:],
        }


def open_image(source):
    """Open and fully decode an image (path or file object); raises on anything that is not one."""
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    image = Image.open(source)
    image.load()
    return image


if __name__ == "__main__":
    predictor = LetterPredictor()
    for path in sys.argv[1:]:
        print(path, json.dumps(predictor.predict(open_image(path)), ensure_ascii=False))
