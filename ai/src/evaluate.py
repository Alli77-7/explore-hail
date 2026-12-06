"""Accuracy on the test split, per letter, with real photos and synthetic images apart.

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
from .letters import class_info
from .model import create_model
from .preprocess import eval_transforms

MODELS_DIR = Path(__file__).resolve().parents[1] / "models"


def accuracy(mask, truth, guess):
    count = int(mask.sum())
    return (int((truth[mask] == guess[mask]).sum()), count)


def fmt(pair):
    right, count = pair
    return "—" if count == 0 else f"{100 * right / count:.0f}% ({right}/{count})"


def main():
    info = class_info()
    model, device = create_model(len(info))
    model.load_state_dict(torch.load(MODELS_DIR / "resnet18_best.pth", map_location=device))
    model.eval()

    test_set = ThamudicDataset("test", eval_transforms)
    guesses = []
    with torch.no_grad():
        for images, _ in DataLoader(test_set, batch_size=128):
            guesses.append(model(images.to(device)).argmax(1).cpu().numpy())
    guess = np.concatenate(guesses)
    truth = np.array(test_set.labels)
    real = test_set.is_real

    rows, report = [], {"classes": {}}
    for index, item in enumerate(info):
        in_class = truth == index
        r, s = accuracy(in_class & real, truth, guess), accuracy(in_class & ~real, truth, guess)
        wrong = Counter(info[g]["id"] for g in guess[in_class & (guess != index)])
        confused = ", ".join(f"{cid} ×{n}" for cid, n in wrong.most_common(2))
        report["classes"][item["id"]] = {"real": r, "synthetic": s, "confused_with": dict(wrong)}
        label = f"{item['name_en']} {item['arabic']}".strip()
        rows.append(f"| {label} | {fmt(r)} | {fmt(s)} | {confused or '—'} |")

    overall_real = accuracy(real, truth, guess)
    overall_syn = accuracy(~real, truth, guess)
    report["overall"] = {"real": overall_real, "synthetic": overall_syn}

    lines = [
        "# Thamudic letter model: test accuracy",
        "",
        f"- Real photos: **{fmt(overall_real)}**",
        f"- Synthetic images: **{fmt(overall_syn)}**",
        "",
        "Real photos exist only for 8 letters and \"not a letter\"; the other 20 letters are",
        "tested on synthetic images drawn from the same font they were trained on, so their",
        "numbers say little about real carvings. Small real counts (under ~10) are not reliable.",
        "",
        "**Read the real-photo number with care.** The real images reuse the same drawn stroke on",
        "different rock backgrounds, so most real test images have a near twin in training",
        "(checked 2026-12-06: 137 of 146 have a training image with feature similarity > 0.95).",
        "The number shows the model knows these strokes, not that it reads a new carving. A fairer",
        "check: the 47 epsilon-shaped images left out of training (ح per the Safaitic table) were",
        "read as ح only once; most went to ذ or ط, with a median confidence of 48%, so the page's",
        "low-confidence warning (under 60%) showed for most of them.",
        "",
        "| Letter | Real photos | Synthetic | Most often mistaken for |",
        "|---|---|---|---|",
        *rows,
        "",
    ]
    (MODELS_DIR / "accuracy_report.md").write_text("\n".join(lines), encoding="utf-8")
    (MODELS_DIR / "accuracy_report.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
