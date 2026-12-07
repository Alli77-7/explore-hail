"""Accuracy on real carved letters, as far as we have them.

    ai\\.venv\\Scripts\\python -m src.evaluate_real          (run from the ai folder)

Reads ai/dataset/real/labels.json and the photos in ai/dataset/real/img/ (kept off GitHub:
they are photos from @ThamudicB, used with the owner's permission for this project only).
Each box is one letter, labelled by matching the post's published reading to the Hail chart.
None of these letters is used for training, so this is the honest test of the model on
real rock. Prints the result and writes ai/models/real_report.json.
"""
import json
from collections import Counter
from pathlib import Path

import cv2
from PIL import Image

from .predict import LetterPredictor

AI_DIR = Path(__file__).resolve().parents[1]
REAL_DIR = AI_DIR / "dataset" / "real"


def crops():
    """(image name, true class, square crop around the box with a little margin)."""
    labels = json.loads((REAL_DIR / "labels.json").read_text(encoding="utf-8"))["images"]
    for name, entry in labels.items():
        image = cv2.cvtColor(cv2.imread(str(REAL_DIR / "img" / f"{name}.jpg")), cv2.COLOR_BGR2RGB)
        for cid, x0, y0, x1, y1 in entry["boxes"]:
            cx, cy, side = (x0 + x1) / 2, (y0 + y1) / 2, max(x1 - x0, y1 - y0) * 1.15
            left, top = int(max(0, cx - side / 2)), int(max(0, cy - side / 2))
            yield name, cid, Image.fromarray(image[top:int(cy + side / 2), left:int(cx + side / 2)])


def main():
    if not (REAL_DIR / "labels.json").exists():
        print("No real letters here (ai/dataset/real/labels.json); nothing to test.")
        return
    predictor = LetterPredictor()
    right = top3 = 0
    per_class, mistakes, rows = Counter(), Counter(), []
    for name, cid, crop in crops():
        result = predictor.predict(crop)
        guesses = [result["best"]["id"]] + [c["id"] for c in result["alternatives"]]
        right += guesses[0] == cid
        top3 += cid in guesses
        per_class[cid, guesses[0] == cid] += 1
        if guesses[0] != cid:
            mistakes[cid, guesses[0]] += 1
        rows.append({"image": name, "true": cid, "guesses": guesses,
                     "confidence": result["best"]["confidence"]})
    total = len(rows)
    print(f"Real letters: {right}/{total} right ({100 * right / total:.0f}%), "
          f"right letter in the top 3: {top3}/{total} ({100 * top3 / total:.0f}%)")
    for cid in sorted({c for c, _ in per_class}):
        ok, n = per_class[cid, True], per_class[cid, True] + per_class[cid, False]
        print(f"  {cid:6} {ok}/{n}")
    print("Most common mistakes:", ", ".join(f"{a}->{b} x{n}" for (a, b), n in mistakes.most_common(6)))
    (AI_DIR / "models" / "real_report.json").write_text(json.dumps(
        {"right": right, "top3": top3, "count": total, "letters": rows}, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
