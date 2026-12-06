"""Builds the training set: synthetic Thamudic letters plus the real labelled images.

    ai\\.venv\\Scripts\\python -m src.build_dataset            (run from the ai folder)

Synthetic letters are drawn from Noto Sans Old North Arabian (SIL Open Font License,
ai/assets/fonts) on procedural rock, then turned, thickened, worn and shadowed to look
like a carving. Real images come from REAL_DIR, labelled by ai/dataset_labels.json; the
originals are only read, never changed.

Output: ai/dataset/build/{train,val,test}/<class>/<real|syn>_*.png, every image SIZE x SIZE.
"""
import argparse
import json
import random
import shutil
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from .letters import LETTERS, NONE_CLASS, CLASSES

AI_DIR = Path(__file__).resolve().parents[1]
FONT_PATH = AI_DIR / "assets" / "fonts" / "NotoSansOldNorthArabian-Regular.ttf"
LABELS_PATH = AI_DIR / "dataset_labels.json"
REAL_DIR = Path(r"D:\Thamudic_classes_CH4_test")
OUT_DIR = AI_DIR / "dataset" / "build"

SIZE = 128            # size the model sees
WORK = SIZE * 2       # drawn at twice the size, then shrunk for smooth edges
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".bmp"}

# Rock colours (RGB, 0-1): grey granite, sandstone, red sandstone, blue-grey, brown
ROCK_COLOURS = [
    (0.62, 0.62, 0.62), (0.72, 0.64, 0.52), (0.74, 0.55, 0.45),
    (0.58, 0.62, 0.66), (0.55, 0.48, 0.40), (0.68, 0.66, 0.60),
]


# ---------------------------------------------------------------- synthetic images

def fractal_noise(rng, size, octaves=6, persistence=0.55):
    """Smooth random height field in 0-1, built from noise at several scales."""
    total = np.zeros((size, size), np.float32)
    amplitude, weight = 1.0, 0.0
    for octave in range(octaves):
        cells = 2 ** (octave + 2)
        layer = rng.random((cells, cells)).astype(np.float32)
        total += amplitude * cv2.resize(layer, (size, size), interpolation=cv2.INTER_CUBIC)
        weight += amplitude
        amplitude *= persistence
    total /= weight
    return (total - total.min()) / (np.ptp(total) + 1e-6)


def rock_background(rng):
    """A rock face: relief lit from a random side, tinted, with fine grain."""
    height = fractal_noise(rng, WORK, octaves=7, persistence=rng.uniform(0.45, 0.6))
    grit = fractal_noise(rng, WORK, octaves=7, persistence=rng.uniform(0.7, 0.85))
    gy, gx = np.gradient(cv2.GaussianBlur(0.4 * height + 0.6 * grit, (0, 0), 0.7))
    angle = rng.uniform(0, 2 * np.pi)
    relief = 0.5 + rng.uniform(10, 22) * (gx * np.cos(angle) + gy * np.sin(angle))
    grain = rng.normal(0, rng.uniform(0.02, 0.06), (WORK, WORK)).astype(np.float32)
    shade = np.clip(0.55 * relief + 0.45 * height + grain, 0, 1)
    colour = np.array(ROCK_COLOURS[rng.integers(len(ROCK_COLOURS))], np.float32)
    colour = np.clip(colour + rng.normal(0, 0.015, 3), 0, 1)
    brightness = rng.uniform(0.7, 1.25)
    return np.clip(shade[..., None] * colour * brightness * 1.3, 0, 1), relief


def glyph_mask(rng, font_cache, char):
    """The letter as a 0-1 mask: random size, stroke width, turn, mirror, slant and place."""
    canvas = WORK * 2
    font_size = int(rng.uniform(0.35, 0.95) * canvas * 0.5)
    font = font_cache.setdefault(font_size, ImageFont.truetype(str(FONT_PATH), font_size))
    image = Image.new("L", (canvas, canvas), 0)
    draw = ImageDraw.Draw(image)
    left, top, right, bottom = draw.textbbox((0, 0), char, font=font)
    draw.text(((canvas - (right - left)) / 2 - left, (canvas - (bottom - top)) / 2 - top),
              char, font=font, fill=255)
    mask = np.asarray(image, np.float32) / 255

    # Stroke width: carvings are wider and rounder than the font
    width = int(rng.integers(0, max(2, font_size // 9)))
    if width > 1:
        mask = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (width, width)))

    if rng.random() < 0.5:   # these scripts are written in any direction, letters mirror with it
        mask = mask[:, ::-1]
    centre = (canvas / 2, canvas / 2)
    turn = cv2.getRotationMatrix2D(centre, rng.uniform(0, 360), 1.0)
    mask = cv2.warpAffine(mask, turn, (canvas, canvas))

    # Uneven hand: a small random perspective / shear
    jitter = canvas * 0.08
    src = np.float32([[0, 0], [canvas, 0], [canvas, canvas], [0, canvas]])
    dst = src + rng.uniform(-jitter, jitter, src.shape).astype(np.float32)
    mask = cv2.warpPerspective(mask, cv2.getPerspectiveTransform(src, dst), (canvas, canvas))

    # Crop to the letter, scale so it fills 25-85% of the frame, place it anywhere it fits
    ys, xs = np.nonzero(mask > 0.3)
    if len(xs) == 0:
        return None
    mask = mask[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    target = rng.uniform(0.25, 0.85) * WORK
    scale = target / max(mask.shape)
    height = max(1, int(mask.shape[0] * scale))
    width = max(1, int(mask.shape[1] * scale))
    mask = cv2.resize(mask, (width, height), interpolation=cv2.INTER_AREA)
    out = np.zeros((WORK, WORK), np.float32)
    y = int(rng.integers(0, WORK - height + 1))
    x = int(rng.integers(0, WORK - width + 1))
    out[y:y + height, x:x + width] = mask
    return out


def weather(rng, mask):
    """Wear the carving: ragged edges, worn-away patches, soft edges."""
    rough = fractal_noise(rng, WORK, octaves=6)
    mask = cv2.GaussianBlur(mask, (0, 0), rng.uniform(1.0, 3.0))
    mask = np.clip((mask - 0.5 + 0.35 * (rough - 0.5)) * 4 + 0.5, 0, 1)
    if rng.random() < 0.7:
        wear = fractal_noise(rng, WORK, octaves=5)
        mask *= np.clip((wear - rng.uniform(0.1, 0.3)) * 5, 0.4, 1)
    return cv2.GaussianBlur(mask, (0, 0), rng.uniform(0.5, 1.5))


def synthetic_image(rng, font_cache, char):
    background, relief = rock_background(rng)
    if char is None:                                    # "none": bare rock
        return finish(rng, background)
    mask = glyph_mask(rng, font_cache, char)
    if mask is None:
        return None
    mask = weather(rng, mask)

    # Shadow: the cut edge darkens the rock beside the stroke
    if rng.random() < 0.75:
        shift = rng.uniform(1, 5, 2) * rng.choice([-1, 1], 2)
        moved = cv2.warpAffine(mask, np.float32([[1, 0, shift[0]], [0, 1, shift[1]]]), (WORK, WORK))
        background = background * (1 - rng.uniform(0.2, 0.45) * moved[..., None])

    if rng.random() < 0.65:                             # pecked strokes show lighter rock
        tone = rng.uniform(0.75, 0.98)
    else:                                               # weathered patina, darker
        tone = rng.uniform(0.08, 0.3)
    colour = np.clip(tone + rng.normal(0, 0.01, 3), 0, 1).astype(np.float32)
    texture = (0.8 + 0.4 * np.clip(relief, 0, 1))[..., None]   # rock texture shows through
    alpha = rng.uniform(0.55, 0.95) * mask[..., None]
    image = background * (1 - alpha) + np.clip(colour * texture, 0, 1) * alpha
    return finish(rng, image)


def finish(rng, image):
    """Camera effects: blur, noise, contrast; then shrink to SIZE."""
    image = np.clip(image, 0, 1)
    if rng.random() < 0.4:
        image = cv2.GaussianBlur(image, (0, 0), rng.uniform(0.5, 1.8))
    contrast = rng.uniform(0.75, 1.25)
    image = (image - image.mean()) * contrast + image.mean() + rng.uniform(-0.08, 0.08)
    image += rng.normal(0, rng.uniform(0, 0.03), image.shape)
    image = (np.clip(image, 0, 1) * 255).astype(np.uint8)
    return cv2.resize(image, (SIZE, SIZE), interpolation=cv2.INTER_AREA)


# ---------------------------------------------------------------- real images

def load_real(labels):
    """[(path, class, pre_augmented)] for every usable real image."""
    items = []
    excluded = set(labels["exclude"])
    for folder, default_class in labels["folders"].items():
        for path in sorted((REAL_DIR / folder).iterdir()):
            if path.suffix.lower() not in IMAGE_EXTENSIONS:
                continue
            key = f"{folder}/{path.name}"
            if key in excluded:
                continue
            items.append((path, labels["overrides"].get(key, default_class)))
    return items


def to_square(path):
    """Read, shrink to SIZE x SIZE; also say whether the image is a turned copy (black corners)."""
    image = np.asarray(Image.open(path).convert("RGB"))
    corners = [image[2, 2], image[2, -3], image[-3, 2], image[-3, -3]]
    pre_augmented = sum(int(c.max()) < 12 for c in corners) >= 2
    image = cv2.resize(image, (SIZE, SIZE), interpolation=cv2.INTER_AREA)
    return image, pre_augmented


# ---------------------------------------------------------------- build

def save(image, split, cls, name):
    folder = OUT_DIR / split / cls
    folder.mkdir(parents=True, exist_ok=True)
    Image.fromarray(image).save(folder / f"{name}.png")


def split_name(rng, val=0.15, test=0.15):
    roll = rng.random()
    return "test" if roll < test else "val" if roll < test + val else "train"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--per-class", type=int, default=400, help="synthetic images per class")
    parser.add_argument("--seed", type=int, default=7)
    args = parser.parse_args()

    if OUT_DIR.exists():
        shutil.rmtree(OUT_DIR)
    rng = np.random.default_rng(args.seed)
    split_rng = random.Random(args.seed)
    font_cache = {}
    counts = {}

    labels = json.loads(LABELS_PATH.read_text(encoding="utf-8"))
    for index, (path, cls) in enumerate(load_real(labels)):
        image, pre_augmented = to_square(path)
        # A turned copy of another image would leak into val/test, so those train only
        split = "train" if pre_augmented else split_name(split_rng)
        save(image, split, cls, f"real_{index:05d}")
        counts.setdefault(cls, {}).setdefault(f"real_{split}", 0)
        counts[cls][f"real_{split}"] += 1

    chars = {cid: chr(code) for cid, code, *_ in LETTERS}
    chars[NONE_CLASS] = None
    for cls in CLASSES:
        made = 0
        while made < args.per_class:
            image = synthetic_image(rng, font_cache, chars[cls])
            if image is None:
                continue
            split = split_name(split_rng, val=0.1, test=0.1)
            save(image, split, cls, f"syn_{made:05d}")
            counts.setdefault(cls, {}).setdefault(f"syn_{split}", 0)
            counts[cls][f"syn_{split}"] += 1
            made += 1
        print(f"{cls:6s} {counts[cls]}")

    (OUT_DIR / "counts.json").write_text(json.dumps(counts, indent=1), encoding="utf-8")
    print("Done:", OUT_DIR)


if __name__ == "__main__":
    main()
