"""The Thamudic letters of Jubbah (Hail) as pen strokes, drawn from the chart "أشكال حروف جبة
الثمودية" published by the Hail Region Development Authority (هيئة تطوير منطقة حائل, X post
@HRDA_HAIL, 6 Dec 2023). The chart was only looked at; its image is not used anywhere. Each
shape here is our own drawing of the letter form it shows.

Coordinates are in a 1 x 1 box, x to the right and y DOWN. A stroke is a list of (x, y)
points joined by lines; ("dot", x, y, r) is a filled dot. The chart has 27 letters: ظ is not
on it, so the model does not know ظ.
"""
import math


def arc(cx, cy, rx, ry, start, end, steps=18):
    """Points on an ellipse from angle start to end (degrees, 0 = right, 90 = down)."""
    return [
        (cx + rx * math.cos(math.radians(a)), cy + ry * math.sin(math.radians(a)))
        for a in (start + (end - start) * i / steps for i in range(steps + 1))
    ]


def circle(cx, cy, r):
    return arc(cx, cy, r, r, 0, 360, 28)


# (class id, Arabic letter, transliteration, English name, Arabic name, strokes)
HAIL_LETTERS = [
    ("alef", "ا", "ʾ", "Alef", "ألف", [
        [(0.5, 0.34), (0.5, 0.68)],
        [(0.5, 0.34), (0.36, 0.2), (0.26, 0.03)],
        [(0.5, 0.34), (0.64, 0.2), (0.76, 0.04)],
        [(0.5, 0.68), (0.32, 0.96)],
        [(0.5, 0.68), (0.68, 0.96)],
    ]),
    ("beh", "ب", "b", "Beh", "باء", [
        [(0.15, 0.95), (0.15, 0.24), (0.21, 0.1), (0.79, 0.1), (0.85, 0.24), (0.85, 0.95)],
    ]),
    ("teh", "ت", "t", "Teh", "تاء", [
        [(0.5, 0.05), (0.5, 0.95)],
        [(0.06, 0.48), (0.94, 0.48)],
    ]),
    ("theh", "ث", "ṯ", "Theh", "ثاء", [
        circle(0.5, 0.16, 0.13),
        [(0.5, 0.29), (0.5, 0.74)] + arc(0.45, 0.84, 0.1, 0.1, -60, 300, 16),
    ]),
    ("geem", "ج", "g", "Geem", "جيم", [
        arc(0.5, 0.5, 0.45, 0.27, 0, 360, 30),
    ]),
    ("hah", "ح", "ḥ", "Hah", "حاء", [
        [(0.24, 0.1), (0.76, 0.1), (0.76, 0.9), (0.24, 0.9)],
        [(0.3, 0.5), (0.76, 0.5)],
    ]),
    ("khah", "خ", "ḫ", "Khah", "خاء", [
        [(0.22, 0.02), (0.4, 0.3), (0.56, 0.6), (0.66, 0.8), (0.78, 0.98)],
        [(0.78, 0.02), (0.6, 0.3), (0.44, 0.6), (0.34, 0.8), (0.22, 0.98)],
    ]),
    ("dal", "د", "d", "Dal", "دال", [
        [(0.58, 0.04), (0.58, 0.96)],
        arc(0.58, 0.3, 0.2, 0.16, -90, -270, 14),
    ]),
    ("thal", "ذ", "ḏ", "Thal", "ذال", [
        [(0.05, 0.3), (0.4, 0.24), (0.7, 0.28), (0.94, 0.46)],
        [(0.05, 0.5), (0.94, 0.46)],
        [(0.12, 0.76), (0.45, 0.72), (0.72, 0.62), (0.94, 0.46)],
    ]),
    ("reh", "ر", "r", "Reh", "راء", [
        [(0.18, 0.12), (0.5, 0.12)] + arc(0.5, 0.5, 0.36, 0.38, -90, 90, 16) + [(0.18, 0.88)],
    ]),
    ("zain", "ز", "z", "Zain", "زاي", [
        [(0.5, 0.1), (0.5, 0.9)],
        [(0.24, 0.1), (0.76, 0.1)],
        [(0.24, 0.9), (0.76, 0.9)],
    ]),
    ("sin", "س", "s¹", "Sin", "سين", [
        [(0.42, 0.02), (0.42, 0.5), (0.26, 0.96)],
        [(0.42, 0.5), (0.58, 0.44), (0.72, 0.56), (0.76, 0.96)],
    ]),
    ("shin", "ش", "s²", "Shin", "شين", [
        arc(0.5, 0.17, 0.13, 0.165, -90, 90, 10) + arc(0.5, 0.5, 0.13, 0.165, -90, -270, 10)[1:]
        + arc(0.5, 0.83, 0.13, 0.165, -90, 90, 10)[1:],
    ]),
    ("sad", "ص", "ṣ", "Sad", "صاد", [
        circle(0.5, 0.17, 0.14),
        [(0.5, 0.31), (0.5, 0.64)],
        [(0.5, 0.64), (0.24, 0.95)],
        [(0.5, 0.64), (0.76, 0.95)],
    ]),
    ("dad", "ض", "ḍ", "Dad", "ضاد", [
        [(0.3, 0.0), (0.27, 1.0)],
        [(0.72, 0.14), (0.74, 1.0)],
        [(0.28, 0.42), (0.73, 0.4)],
        [(0.28, 0.72), (0.74, 0.7)],
    ]),
    ("tah", "ط", "ṭ", "Tah", "طاء", [
        [(0.5, 0.02), (0.5, 0.98)],
        [(0.14, 0.18), (0.5, 0.15), (0.86, 0.12)],
        [(0.14, 0.42), (0.5, 0.4), (0.86, 0.38)],
        [(0.16, 0.66), (0.5, 0.64), (0.84, 0.62)],
    ]),
    ("ain", "ع", "ʿ", "Ain", "عين", [
        circle(0.5, 0.5, 0.4),
    ]),
    ("ghain", "غ", "ġ", "Ghain", "غين", [
        [(0.02, 0.9), (0.22, 0.9), (0.22, 0.56)] + arc(0.52, 0.56, 0.3, 0.42, 180, 360, 16)
        + [(0.82, 0.95)],
    ]),
    ("feh", "ف", "f", "Feh", "فاء", [
        arc(0.6, 0.3, 0.26, 0.2, -60, -270, 14) + arc(0.6, 0.71, 0.3, 0.22, -90, -300, 14)[1:],
    ]),
    ("qaf", "ق", "q", "Qaf", "قاف", [
        [(0.5, 0.02), (0.5, 0.98)],
        circle(0.5, 0.5, 0.17),
    ]),
    ("kaf", "ك", "k", "Kaf", "كاف", [
        [(0.3, 0.02), (0.3, 0.98)],
        [(0.3, 0.42), (0.42, 0.26), (0.6, 0.24), (0.72, 0.38), (0.75, 0.98)],
    ]),
    ("lam", "ل", "l", "Lam", "لام", [
        [(0.3, 0.16), (0.42, 0.05), (0.58, 0.06), (0.66, 0.18), (0.68, 0.96)],
    ]),
    ("meem", "م", "m", "Meem", "ميم", [
        [(0.05, 0.92), (0.05, 0.5)] + arc(0.5, 0.5, 0.45, 0.4, 180, 360, 16) + [(0.95, 0.92)],
        [(0.3, 0.92), (0.3, 0.66)] + arc(0.52, 0.66, 0.22, 0.24, 180, 360, 12) + [(0.74, 0.92)],
        [(0.05, 0.92), (0.3, 0.92)],
    ]),
    ("noon", "ن", "n", "Noon", "نون", [
        ("dot", 0.5, 0.5, 0.3),
    ]),
    ("heh", "ه", "h", "Heh", "هاء", [
        [(0.5, 0.5), (0.5, 0.98)],
        [(0.5, 0.5), (0.34, 0.3), (0.22, 0.04)],
        [(0.5, 0.5), (0.68, 0.32), (0.8, 0.06)],
    ]),
    ("waw", "و", "w", "Waw", "واو", [
        arc(0.5, 0.5, 0.3, 0.42, 0, 360, 28),
        [(0.22, 0.5), (0.78, 0.5)],
    ]),
    ("yeh", "ي", "y", "Yeh", "ياء", [
        circle(0.5, 0.17, 0.14),
        [(0.5, 0.31), (0.5, 0.98)],
    ]),
]

# Other forms of a letter seen in real Thamudic B inscriptions from Hail (photos of
# @ThamudicB, read by the account's owner) that the chart does not draw. Training uses
# both; the web page shows the chart form.
VARIANTS = {
    "noon": [[[(0.5, 0.1), (0.5, 0.9)]]],     # a short upright stroke, not the chart's dot
}

NONE_CLASS = "none"
CLASSES = [letter[0] for letter in HAIL_LETTERS] + [NONE_CLASS]


def web_shape(strokes):
    """The shape for the web page, in a 100 x 100 box: an SVG path for the lines and the
    dots as [x, y, r]."""
    lines, dots = [], []
    for stroke in strokes:
        if stroke and stroke[0] == "dot":
            _, x, y, r = stroke
            dots.append([round(x * 100, 1), round(y * 100, 1), round(r * 100, 1)])
        else:
            lines.append("M" + " L".join(f"{x * 100:.1f} {y * 100:.1f}" for x, y in stroke))
    return {"lines": " ".join(lines), "dots": dots}


def class_info():
    """What classes.json stores for each class, in model output order."""
    info = [
        {
            "id": cid,
            "shape": web_shape(strokes),
            "arabic": arabic,
            "translit": translit,
            "name_en": name_en,
            "name_ar": name_ar,
        }
        for cid, arabic, translit, name_en, name_ar, strokes in HAIL_LETTERS
    ]
    info.append({
        "id": NONE_CLASS, "shape": None, "arabic": "", "translit": "",
        "name_en": "Not a letter", "name_ar": "ليس حرفاً",
    })
    return info
