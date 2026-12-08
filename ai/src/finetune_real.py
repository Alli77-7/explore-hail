"""Fine-tune the letter model on real carved letters, and measure it fairly.

    ai\\.venv\\Scripts\\python -m src.finetune_real --cv      (run from the ai folder)
    ai\\.venv\\Scripts\\python -m src.finetune_real --final

Starts from --base (default models/resnet18_best.pth) and trains it
for a few epochs on the real letters of ai/dataset/real/labels.json (heavily augmented and
repeated), mixed with synthetic training images so the drawn shapes are not forgotten.

--cv     grouped k-fold test (give --base a model that has NOT seen the real letters, e.g. the
         synthetic-only models/resnet18_v3_backup.pth, or "before" is meaningless): photos from the same source (the part of the file name before
         the first "_": one X post, one book, one rock) are never in both train and test.
         Prints top-1 / top-3 before and after per fold and writes models/real_cv.json.
--final  trains on all real letters and writes --out (default models/resnet18_finetuned.pth;
         copy it over resnet18_best.pth by hand once the --cv result is good).

The real photos are not in git (see README), so this runs only where they have been copied.
"""
import argparse
import json
import random
import time
from collections import Counter, defaultdict
from pathlib import Path

import cv2
import numpy as np
import torch
import torch.nn as nn
from PIL import Image
from torch.utils.data import ConcatDataset, DataLoader, Dataset, Subset

from .dataset import ThamudicDataset
from .hail_letters import CLASSES
from .model import create_model
from .predict import pad_to_square
from .preprocess import eval_transforms, preprocess_image, train_transforms

AI_DIR = Path(__file__).resolve().parents[1]
REAL_DIR = AI_DIR / "dataset" / "real"
MODELS_DIR = AI_DIR / "models"


def letters():
    """(source group, image name, class id, RGB image, box) for every labelled letter."""
    labels = json.loads((REAL_DIR / "labels.json").read_text(encoding="utf-8"))["images"]
    out = []
    for name, entry in labels.items():
        image = cv2.cvtColor(cv2.imread(str(REAL_DIR / "img" / f"{name}.jpg")), cv2.COLOR_BGR2RGB)
        for cid, x0, y0, x1, y1 in entry["boxes"]:
            out.append((name.split("_")[0], name, cid, image, (x0, y0, x1, y1)))
    return out


def square(image, box, margin=1.15, dx=0.0, dy=0.0):
    """Square crop around the box, a little larger than it, optionally shifted."""
    x0, y0, x1, y1 = box
    side = max(x1 - x0, y1 - y0) * margin
    cx, cy = (x0 + x1) / 2 + dx * side, (y0 + y1) / 2 + dy * side
    h, w = image.shape[:2]
    left, top = int(max(0, cx - side / 2)), int(max(0, cy - side / 2))
    right, bottom = int(min(w, cx + side / 2)), int(min(h, cy + side / 2))
    return Image.fromarray(image[top:bottom, left:right])


class RealLetters(Dataset):
    """Real letter crops, each repeated `reps` times with a new random change each time."""

    def __init__(self, items, reps):
        self.items = items * reps

    def __len__(self):
        return len(self.items)

    def __getitem__(self, i):
        _, _, cid, image, box = self.items[i]
        crop = square(image, box, random.uniform(1.0, 1.45), random.uniform(-.1, .1), random.uniform(-.1, .1))
        fill = tuple(int(v) for v in np.median(np.asarray(crop).reshape(-1, 3), 0))
        crop = crop.rotate(random.uniform(-25, 25), expand=True, fillcolor=fill)
        if random.random() < .35:  # small soft photo, as from a wide shot
            size = random.randint(28, 72)
            crop = crop.resize((size, size)).resize(crop.size)
        return train_transforms(preprocess_image(pad_to_square(crop))), CLASSES.index(cid)


BASE = MODELS_DIR / "resnet18_best.pth"


def load_base():
    model, _ = create_model(len(CLASSES))
    model.load_state_dict(torch.load(BASE, map_location="cpu"))
    return model


def fine_tune(model, items, synthetic, args):
    data = ConcatDataset([RealLetters(items, args.reps),
                          Subset(synthetic, random.sample(range(len(synthetic)), args.n_syn))])
    loader = DataLoader(data, batch_size=64, shuffle=True)
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=args.lr, total_steps=args.epochs * len(loader), pct_start=.2)
    loss_fn = nn.CrossEntropyLoss(label_smoothing=.1)
    for epoch in range(args.epochs):
        model.train()
        start, total = time.time(), 0.0
        for x, y in loader:
            loss = loss_fn(model(x), y)
            opt.zero_grad()
            loss.backward()
            opt.step()
            sched.step()
            total += loss.item()
        print(f"  epoch {epoch + 1} loss {total / len(loader):.3f} {time.time() - start:.0f}s", flush=True)
    return model


def probabilities(model, crops):
    model.eval()
    with torch.no_grad():
        return [torch.softmax(model(eval_transforms(preprocess_image(pad_to_square(c))).unsqueeze(0)), 1)[0]
                for c in crops]


def cross_validate(items, synthetic, args):
    groups = sorted({g for g, *_ in items})
    random.shuffle(groups)
    folds = [groups[i::args.k] for i in range(args.k)]
    print(len(items), "letters from", len(groups), "sources;", args.k, "folds", flush=True)
    base, rows = load_base(), []
    for k, fold in enumerate(folds):
        test = [it for it in items if it[0] in fold]
        train = [it for it in items if it[0] not in fold]
        model = load_base()
        fine_tune(model, train, synthetic, args)
        crops = [square(image, box) for *_, image, box in test]
        for it, before, after in zip(test, probabilities(base, crops), probabilities(model, crops)):
            y = CLASSES.index(it[2])
            rows.append({"image": it[1], "true": it[2], "fold": k,
                         "before": CLASSES[int(before.argmax())], "before_top3": y in before.topk(3).indices.tolist(),
                         "after": CLASSES[int(after.argmax())], "after_top3": y in after.topk(3).indices.tolist()})
        fold_rows = [r for r in rows if r["fold"] == k]
        print(f"fold {k}: {len(fold_rows)} letters, before {sum(r['before'] == r['true'] for r in fold_rows)}, "
              f"after {sum(r['after'] == r['true'] for r in fold_rows)}", flush=True)
    n = len(rows)
    print(f"\nALL {n}: before top1 {sum(r['before'] == r['true'] for r in rows)} top3 {sum(r['before_top3'] for r in rows)}"
          f" | after top1 {sum(r['after'] == r['true'] for r in rows)} top3 {sum(r['after_top3'] for r in rows)}")
    per = defaultdict(lambda: [0, 0, 0])
    for r in rows:
        per[r["true"]][0] += 1
        per[r["true"]][1] += r["before"] == r["true"]
        per[r["true"]][2] += r["after"] == r["true"]
    for cid, (total, before, after) in sorted(per.items()):
        print(f"  {cid:6} before {before}/{total}  after {after}/{total}")
    print("mistakes after:", Counter((r["true"], r["after"]) for r in rows if r["after"] != r["true"]).most_common(8))
    (MODELS_DIR / "real_cv.json").write_text(json.dumps(rows, indent=1))


def main():
    global BASE
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--cv", action="store_true")
    mode.add_argument("--final", action="store_true")
    parser.add_argument("--k", type=int, default=5)
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--reps", type=int, default=30)
    parser.add_argument("--n-syn", type=int, default=4000)
    parser.add_argument("--lr", type=float, default=2e-4)
    parser.add_argument("--base", type=Path, default=BASE)
    parser.add_argument("--out", type=Path, default=MODELS_DIR / "resnet18_finetuned.pth")
    args = parser.parse_args()
    BASE = args.base
    torch.manual_seed(0)
    random.seed(0)
    items = letters()
    synthetic = ThamudicDataset("train", train_transforms)
    if args.cv:
        cross_validate(items, synthetic, args)
    else:
        print(len(items), "real letters", flush=True)
        model = fine_tune(load_base(), items, synthetic, args)
        torch.save(model.state_dict(), args.out)
        print("saved", args.out)


if __name__ == "__main__":
    main()
