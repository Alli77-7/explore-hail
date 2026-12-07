"""Accuracy on the test split, per letter.

    ai\\.venv\\Scripts\\python -m src.evaluate               (run from the ai folder)

Writes ai/models/accuracy_report.md and ai/models/accuracy_report.json.
"""
import json
from collections import Counter
from pathlib import Path

import numpy as np
import torch
from torch.utils.data import DataLoader

from .dataset import ThamudicDataset
from .hail_letters import class_info
from .model import create_model
from .preprocess import eval_transforms

MODELS_DIR = Path(__file__).resolve().parents[1] / "models"


def main():
    info = class_info()
    model, device = create_model(len(info))
    model.load_state_dict(torch.load(MODELS_DIR / "resnet18_best.pth", map_location=device))
    model.eval()

    test_set = ThamudicDataset("test", eval_transforms)
    guesses, scores = [], []
    with torch.no_grad():
        for images, _ in DataLoader(test_set, batch_size=128):
            probabilities = torch.softmax(model(images.to(device)), dim=1).cpu()
            guesses.append(probabilities.argmax(1).numpy())
            scores.append(probabilities.max(1).values.numpy())
    guess, score = np.concatenate(guesses), np.concatenate(scores) * 100
    truth = np.array(test_set.labels)

    rows, report = [], {"classes": {}}
    for index, item in enumerate(info):
        in_class = truth == index
        right, count = int((guess[in_class] == index).sum()), int(in_class.sum())
        wrong = Counter(int(g) for g in guess[in_class & (guess != index)])
        confused = ", ".join(f"{info[g]['arabic'] or info[g]['id']} ×{n}" for g, n in wrong.most_common(2))
        report["classes"][item["id"]] = {
            "right": right, "count": count, "confused_with": {info[g]["id"]: n for g, n in wrong.items()},
        }
        label = f"{item['arabic']} {item['name_en']}".strip()
        rows.append(f"| {label} | {100 * right / count:.0f}% ({right}/{count}) | {confused or '—'} |")

    right_all = int((guess == truth).sum())
    report["overall"] = {"right": right_all, "count": len(truth)}
    calibration = []
    for low, high in [(0, 40), (40, 60), (60, 80), (80, 90), (90, 101)]:
        band = (score >= low) & (score < high)
        if band.any():
            calibration.append(f"| {low}–{min(high, 100)}% | {int(band.sum())} | "
                               f"{100 * (guess[band] == truth[band]).mean():.0f}% |")

    lines = [
        "# Thamudic letter model: test accuracy",
        "",
        f"- Test images: **{100 * right_all / len(truth):.1f}% ({right_all}/{len(truth)})**",
        "",
        "Every image here is synthetic: Hail letter forms (src/hail_letters.py) carved on",
        "generated rock, made by the same program as the training images but never trained on.",
        "So this shows the model learned the letter shapes; it does not show how it does on",
        "photos of real carvings, which can only be measured with real photos.",
        "",
        "| Letter | Right | Most often mistaken for |",
        "|---|---|---|",
        *rows,
        "",
        "How far the confidence can be trusted (all test images):",
        "",
        "| Confidence | Images | Right |",
        "|---|---|---|",
        *calibration,
        "",
    ]
    (MODELS_DIR / "accuracy_report.md").write_text("\n".join(lines), encoding="utf-8")
    (MODELS_DIR / "accuracy_report.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
