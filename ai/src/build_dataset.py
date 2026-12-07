"""Builds the training set: synthetic images only, one Thamudic letter carved on rock each.

    ai\\.venv\\Scripts\\python -m src.build_dataset            (run from the ai folder)

The letter forms come from src/hail_letters.py (the Jubbah letters on the Hail Region
Development Authority chart, redrawn as pen strokes). Every image is new: the stroke is
redrawn with a shaky hand, a random width, size, place, turn and mirror, then pecked into a
generated rock face (sandstone with desert varnish, cracks, pits and sun shading), worn,
and finished with camera blur, noise and JPEG. Sometimes parts of other letters stand at
the edges, as in a crop from a real inscription. "none" is rock with no whole letter.

Output: ai/dataset/build/{train,val,test}/<class>/syn_*.png, every image SIZE x SIZE.
"""
import argparse
import json
import shutil
from multiprocessing import Pool
from pathlib import Path

import cv2
import numpy as np

from .hail_letters import CLASSES, HAIL_LETTERS, NONE_CLASS, VARIANTS
from .preprocess import IMAGE_SIZE

AI_DIR = Path(__file__).resolve().parents[1]
OUT_DIR = AI_DIR / "dataset" / "build"

SIZE = IMAGE_SIZE     # size the model sees
WORK = SIZE * 2       # drawn at twice the size, then shrunk for smooth edges
PX = WORK / 256       # sizes in pixels below were set for WORK = 256

# Round letters keep their roundness: a stretched ع (circle) would look like ج (oval)
ROUND = {"ain", "geem", "waw", "noon"}

STROKES = {cid: [strokes] + VARIANTS.get(cid, []) for cid, *_, strokes in HAIL_LETTERS}   # chart form first
LETTER_IDS = list(STROKES)

# Rock surfaces (RGB 0-1): dark desert varnish, red and tan sandstone, grey granite.
# Each is paired with the colour of fresh rock under it, which a pecked stroke shows.
ROCKS = [
    ((0.24, 0.16, 0.12), (0.72, 0.52, 0.38)),
    ((0.34, 0.22, 0.15), (0.78, 0.6, 0.44)),
    ((0.46, 0.3, 0.2), (0.8, 0.62, 0.46)),
    ((0.6, 0.38, 0.26), (0.84, 0.66, 0.5)),
    ((0.72, 0.58, 0.43), (0.86, 0.76, 0.62)),
    ((0.55, 0.53, 0.5), (0.78, 0.76, 0.72)),
    ((0.4, 0.38, 0.36), (0.7, 0.68, 0.64)),
]


# ---------------------------------------------------------------- rock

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


def cracks(rng, count):
    """Thin wandering dark lines (0-1 mask), like the joints and cracks in a rock face."""
    mask = np.zeros((WORK, WORK), np.float32)
    for _ in range(count):
        point = rng.uniform(0, WORK, 2)
        angle = rng.uniform(0, 2 * np.pi)
        points = [point.copy()]
        for _ in range(int(rng.integers(8, 30))):
            angle += rng.normal(0, 0.35)
            point = point + 8 * PX * np.array([np.cos(angle), np.sin(angle)])
            points.append(point.copy())
        cv2.polylines(mask, [np.int32(points)], False, 1.0, int(rng.integers(1, 3)), cv2.LINE_AA)
    return cv2.GaussianBlur(mask, (0, 0), 0.6)


def rock_face(rng):
    """(rock image, fresh-rock colour, relief): a rock surface lit from one side."""
    height = fractal_noise(rng, WORK, octaves=7, persistence=rng.uniform(0.45, 0.6))
    grit = fractal_noise(rng, WORK, octaves=7, persistence=rng.uniform(0.7, 0.85))
    gy, gx = np.gradient(cv2.GaussianBlur(0.4 * height + 0.6 * grit, (0, 0), 0.7))
    sun = rng.uniform(0, 2 * np.pi)
    relief = 0.5 + rng.uniform(8, 22) * (gx * np.cos(sun) + gy * np.sin(sun))
    grain = rng.normal(0, rng.uniform(0.02, 0.06), (WORK, WORK)).astype(np.float32)
    shade = np.clip(0.55 * relief + 0.45 * height + grain, 0, 1)

    surface, fresh = (np.array(c, np.float32) for c in ROCKS[rng.integers(len(ROCKS))])
    # one small shift for all three channels keeps the rock brown, red, tan or grey
    surface = np.clip(surface * rng.uniform(0.85, 1.15) + rng.normal(0, 0.01, 3), 0, 1)
    fresh = np.clip(fresh * rng.uniform(0.9, 1.1) + rng.normal(0, 0.01, 3), 0, 1)
    # varnish is patchy: some parts of the face are darker than others
    patches = fractal_noise(rng, WORK, octaves=4)[..., None]
    surface = surface * (0.75 + 0.5 * patches)
    rock = shade[..., None] * surface * 1.5

    if rng.random() < 0.6:                                   # cracks and joints
        rock *= 1 - rng.uniform(0.3, 0.7) * cracks(rng, int(rng.integers(1, 4)))[..., None]
    if rng.random() < 0.5:                                   # pits and small holes
        pits = np.zeros((WORK, WORK), np.float32)
        for _ in range(int(rng.integers(3, 25))):
            centre = tuple(int(v) for v in rng.integers(0, WORK, 2))
            cv2.circle(pits, centre, int(rng.integers(1, 4)), 1.0, -1, cv2.LINE_AA)
        rock *= 1 - 0.5 * cv2.GaussianBlur(pits, (0, 0), 0.8)[..., None]
    return np.clip(rock, 0, 1), fresh, relief


# ---------------------------------------------------------------- letter

def resample(points, step):
    """Evenly spaced points along a polyline."""
    points = np.asarray(points, np.float32)
    lengths = np.linalg.norm(np.diff(points, axis=0), axis=1)
    total = lengths.sum()
    if total == 0:
        return points
    along = np.concatenate([[0], np.cumsum(lengths)])
    samples = np.linspace(0, total, max(2, int(total / step) + 1))
    return np.stack([np.interp(samples, along, points[:, 0]), np.interp(samples, along, points[:, 1])], 1)


def shaky(rng, strokes):
    """The letter as a carver would cut it: corners moved a little, lines that wander."""
    out = []
    corner = rng.uniform(0.01, 0.035)
    wander = rng.uniform(0.0, 0.02)
    for stroke in strokes:
        if stroke[0] == "dot":
            _, x, y, r = stroke
            out.append(("dot", x + rng.normal(0, corner), y + rng.normal(0, corner), r * rng.uniform(0.8, 1.2)))
            continue
        points = np.asarray(stroke, np.float32) + rng.normal(0, corner, (len(stroke), 2))
        dense = resample(points, 0.01)
        t = np.linspace(0, 1, len(dense))[:, None]
        wave = sum(np.sin(2 * np.pi * (f * t + rng.random(2))) * rng.normal(0, wander, 2)
                   for f in (0.7, 1.6, 3.1))
        out.append(dense + wave)
    return out


def place(rng, strokes, size, centre, turn, mirror, aspect, shear):
    """Strokes moved from the 1 x 1 box into image pixels."""
    cos, sin = np.cos(turn), np.sin(turn)
    matrix = np.array([[cos, -sin], [sin, cos]]) @ np.array([[aspect, shear], [0, 1 / aspect]])
    if mirror:
        matrix = matrix @ np.array([[-1, 0], [0, 1]])
    placed = []
    for stroke in strokes:
        if isinstance(stroke, tuple):
            _, x, y, r = stroke
            xy = (np.array([x, y]) - 0.5) @ matrix.T * size + centre
            placed.append(("dot", xy, r * size))
        else:
            placed.append((stroke - 0.5) @ matrix.T * size + centre)
    return placed


def draw(placed, width, canvas):
    """Draw placed strokes as a 0-1 mask, at 2x for smooth edges."""
    big = np.zeros((canvas * 2, canvas * 2), np.uint8)
    for stroke in placed:
        if isinstance(stroke, tuple):
            _, xy, r = stroke
            cv2.circle(big, tuple(np.int32(xy * 2)), max(1, int(r * 2)), 255, -1, cv2.LINE_AA)
        else:
            cv2.polylines(big, [np.int32(stroke * 2)], False, 255, max(1, int(width * 2)), cv2.LINE_AA)
            for end in (stroke[0], stroke[-1]):               # round ends, as a pecked line has
                cv2.circle(big, tuple(np.int32(end * 2)), max(1, int(width)), 255, -1, cv2.LINE_AA)
    return cv2.resize(big, (canvas, canvas), interpolation=cv2.INTER_AREA).astype(np.float32) / 255


def letter_pose(rng, cid):
    """Turn, mirror, stretch and slant. Most letters stand about upright; some lie at any angle."""
    turn = rng.uniform(-0.45, 0.45) if rng.random() < 0.7 else rng.uniform(0, 2 * np.pi)
    if cid in ROUND:
        return turn, rng.random() < 0.5, rng.uniform(0.96, 1.04), rng.uniform(-0.04, 0.04)
    return turn, rng.random() < 0.5, rng.uniform(0.85, 1.18), rng.uniform(-0.15, 0.15)


def letter_mask(rng, cid, fill, inside=True):
    """One letter as a 0-1 mask. fill = its longest side as a share of the frame.
    inside: the whole letter in the frame; otherwise it is cut off at an edge."""
    turn, mirror, aspect, shear = letter_pose(rng, cid)
    forms = STROKES[cid]
    strokes = shaky(rng, forms[rng.integers(len(forms))])
    size = fill * WORK
    # mostly fine lines; a quarter wide and blunt, as many real pecked letters are
    share = rng.uniform(0.05, 0.14) if rng.random() < 0.75 else rng.uniform(0.14, 0.26)
    width = max(3.5 * PX, size * share)                     # thinner lines vanish when worn
    placed = place(rng, strokes, size, np.zeros(2), turn, mirror, aspect, shear)

    points = np.concatenate([
        np.stack([s[1] - s[2], s[1] + s[2]]) if isinstance(s, tuple) else s for s in placed
    ])
    low, high = points.min(0) - width, points.max(0) + width
    if inside:
        span = high - low
        if (span > WORK).any():
            return None
        offset = rng.uniform(-low, WORK - high)               # anywhere it fits
    else:
        side = rng.integers(4)                                # mostly outside one edge
        offset = rng.uniform(0, WORK, 2)
        reach = (high - low) * rng.uniform(0.25, 0.55)
        axis, sign = side % 2, side // 2
        offset[axis] = (-high[axis] + reach[axis]) if sign == 0 else (WORK - low[axis] - reach[axis])
    placed = [("dot", s[1] + offset, s[2]) if isinstance(s, tuple) else s + offset for s in placed]
    return draw(placed, width, WORK)


def carve(rng, rock, fresh, relief, mask):
    """Peck a mask into the rock: rough edges, pecking marks, wear, edge shadow."""
    rough = fractal_noise(rng, WORK, octaves=6)
    mask = cv2.GaussianBlur(mask, (0, 0), rng.uniform(0.6, 2.0))
    mask = np.clip((mask - 0.5 + 0.35 * (rough - 0.5)) * 4 + 0.5, 0, 1)
    if rng.random() < 0.6:                                    # separate hammer marks
        dots = (rng.random((WORK, WORK)) < rng.uniform(0.05, 0.25)).astype(np.float32)
        dots = cv2.GaussianBlur(dots, (0, 0), rng.uniform(0.6, 1.4))
        mask *= np.clip(0.45 + 2.5 * dots, 0, 1)
    if rng.random() < 0.6:                                    # worn-away parts
        wear = fractal_noise(rng, WORK, octaves=5)
        mask *= np.clip((wear - rng.uniform(0.1, 0.3)) * 5, 0.35, 1)
    mask = cv2.GaussianBlur(mask, (0, 0), rng.uniform(0.4, 1.2))

    if rng.random() < 0.6:                                    # the cut edge throws a shadow
        shift = rng.uniform(1, 4, 2) * PX * rng.choice([-1, 1], 2)
        moved = cv2.warpAffine(mask, np.float32([[1, 0, shift[0]], [0, 1, shift[1]]]), (WORK, WORK))
        rock = rock * (1 - rng.uniform(0.15, 0.4) * moved[..., None])

    roll = rng.random()
    if roll < 0.7:                    # fresh rock shows: lighter than the varnish
        colour = fresh * rng.uniform(0.85, 1.1)
    elif roll < 0.9:                  # old carving, varnished again: only a little lighter
        colour = rock.mean((0, 1)) * rng.uniform(1.15, 1.5)
    else:                             # in shade or filled with dirt: darker
        colour = rock.mean((0, 1)) * rng.uniform(0.4, 0.75)
    texture = (0.75 + 0.5 * np.clip(relief, 0, 1))[..., None]
    alpha = rng.uniform(0.45, 1.0) * mask[..., None]
    return rock * (1 - alpha) + np.clip(colour * texture, 0, 1) * alpha


def finish(rng, image):
    """Light and camera: uneven sun, blur, noise, contrast, JPEG; then shrink to SIZE."""
    if rng.random() < 0.5:
        ramp = np.linspace(rng.uniform(0.6, 1.0), rng.uniform(1.0, 1.35), WORK, dtype=np.float32)
        light = np.outer(ramp, np.ones(WORK, np.float32))
        light = cv2.warpAffine(light, cv2.getRotationMatrix2D((WORK / 2, WORK / 2), rng.uniform(0, 360), 1.5),
                               (WORK, WORK), borderMode=cv2.BORDER_REFLECT)
        image = image * light[..., None]
    if rng.random() < 0.4:
        image = cv2.GaussianBlur(image, (0, 0), rng.uniform(0.5, 2.0))
    if rng.random() < 0.35:           # a small letter in a phone photo: few pixels, soft
        small = int(rng.integers(28, 72))
        image = cv2.resize(cv2.resize(image, (small, small), interpolation=cv2.INTER_AREA),
                           (WORK, WORK), interpolation=cv2.INTER_LINEAR)
    contrast = rng.uniform(0.7, 1.3)
    image = (image - image.mean()) * contrast + image.mean() + rng.uniform(-0.1, 0.1)
    image += rng.normal(0, rng.uniform(0, 0.03), image.shape)
    image = (np.clip(image, 0, 1) * 255).astype(np.uint8)
    image = cv2.resize(image, (SIZE, SIZE), interpolation=cv2.INTER_AREA)
    if rng.random() < 0.6:
        ok, data = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, int(rng.integers(35, 95))])
        image = cv2.imdecode(data, cv2.IMREAD_UNCHANGED)
    return image


def letter_fill(rng):
    """How much of the frame the letter fills: mostly a good crop, sometimes a loose one."""
    return rng.uniform(0.3, 0.9) if rng.random() < 0.8 else rng.uniform(0.15, 0.3)


def synthetic_image(rng, cls):
    rock, fresh, relief = rock_face(rng)
    marks = np.zeros((WORK, WORK), np.float32)
    if cls != NONE_CLASS:
        mask = letter_mask(rng, cls, letter_fill(rng))
        if mask is None:
            return None
        marks = mask
    # parts of neighbouring letters cut off at the edges
    if rng.random() < (0.35 if cls != NONE_CLASS else 0.3):
        for _ in range(int(rng.integers(1, 3))):
            other = letter_mask(rng, LETTER_IDS[rng.integers(len(LETTER_IDS))],
                                rng.uniform(0.3, 0.8), inside=False)
            marks = np.maximum(marks, other)
    if marks.max() > 0:
        carved = carve(rng, rock, fresh, relief, marks)
        if cls != NONE_CLASS and not visible(rock, carved, mask):
            return None
        rock = carved
    return finish(rng, rock)


def visible(rock, carved, mask):
    """A letter no one could see teaches the model nothing: it must stand out from the rock."""
    core = mask > 0.5
    if core.sum() < 60 * PX * PX:
        return False
    change = np.abs(carved.mean(2) - rock.mean(2))[core].mean()
    return change > max(0.09, 0.8 * rock.mean(2).std())


# ---------------------------------------------------------------- build

def build_class(job):
    """All images of one class (run in its own process; each class has its own seed)."""
    cls, per_class, seed = job
    rng = np.random.default_rng(seed)
    counts = {}
    made = 0
    while made < per_class:
        image = synthetic_image(rng, cls)
        if image is None:
            continue
        roll = made / per_class                               # exact 80 / 10 / 10 split
        split = "train" if roll < 0.8 else "val" if roll < 0.9 else "test"
        folder = OUT_DIR / split / cls
        folder.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(folder / f"syn_{made:05d}.png"), cv2.cvtColor(image, cv2.COLOR_RGB2BGR))
        counts[split] = counts.get(split, 0) + 1
        made += 1
    return cls, counts


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--per-class", type=int, default=1000, help="images per class")
    parser.add_argument("--seed", type=int, default=11)
    parser.add_argument("--workers", type=int, default=7)
    args = parser.parse_args()

    if OUT_DIR.exists():
        shutil.rmtree(OUT_DIR)
    jobs = [(cls, args.per_class, args.seed * 1000 + index) for index, cls in enumerate(CLASSES)]
    counts = {}
    with Pool(args.workers) as pool:
        for cls, class_counts in pool.imap_unordered(build_class, jobs):
            counts[cls] = class_counts
            print(f"{cls:6s} {class_counts}  ({len(counts)}/{len(jobs)})", flush=True)

    (OUT_DIR / "counts.json").write_text(json.dumps(counts, indent=1), encoding="utf-8")
    print("Done:", OUT_DIR)


if __name__ == "__main__":
    main()
