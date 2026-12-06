"""The Thamudic (Ancient North Arabian) letters the model knows.

Order follows the Unicode Old North Arabian block (U+10A80-U+10A9C). ES-3 (U+10A8F) is
left out: it is rare and reads as س like ES-1, so the alphabet has 28 letters, one for each
Arabic letter. "none" is the class for an image with no Thamudic letter in it.
"""

# (class id, Unicode code point, Arabic letter, transliteration, English name, Arabic name)
LETTERS = [
    ("heh", 0x10A80, "ه", "h", "Heh", "هاء"),
    ("lam", 0x10A81, "ل", "l", "Lam", "لام"),
    ("hah", 0x10A82, "ح", "ḥ", "Hah", "حاء"),
    ("meem", 0x10A83, "م", "m", "Meem", "ميم"),
    ("qaf", 0x10A84, "ق", "q", "Qaf", "قاف"),
    ("waw", 0x10A85, "و", "w", "Waw", "واو"),
    ("shin", 0x10A86, "ش", "s²", "Shin", "شين"),
    ("reh", 0x10A87, "ر", "r", "Reh", "راء"),
    ("beh", 0x10A88, "ب", "b", "Beh", "باء"),
    ("teh", 0x10A89, "ت", "t", "Teh", "تاء"),
    ("sin", 0x10A8A, "س", "s¹", "Sin", "سين"),
    ("kaf", 0x10A8B, "ك", "k", "Kaf", "كاف"),
    ("noon", 0x10A8C, "ن", "n", "Noon", "نون"),
    ("khah", 0x10A8D, "خ", "ḫ", "Khah", "خاء"),
    ("sad", 0x10A8E, "ص", "ṣ", "Sad", "صاد"),
    ("feh", 0x10A90, "ف", "f", "Feh", "فاء"),
    ("alef", 0x10A91, "ا", "ʾ", "Alef", "ألف"),
    ("ain", 0x10A92, "ع", "ʿ", "Ain", "عين"),
    ("dad", 0x10A93, "ض", "ḍ", "Dad", "ضاد"),
    ("geem", 0x10A94, "ج", "g", "Geem", "جيم"),
    ("dal", 0x10A95, "د", "d", "Dal", "دال"),
    ("ghain", 0x10A96, "غ", "ġ", "Ghain", "غين"),
    ("tah", 0x10A97, "ط", "ṭ", "Tah", "طاء"),
    ("zain", 0x10A98, "ز", "z", "Zain", "زاي"),
    ("thal", 0x10A99, "ذ", "ḏ", "Thal", "ذال"),
    ("yeh", 0x10A9A, "ي", "y", "Yeh", "ياء"),
    ("theh", 0x10A9B, "ث", "ṯ", "Theh", "ثاء"),
    ("zah", 0x10A9C, "ظ", "ẓ", "Zah", "ظاء"),
]

NONE_CLASS = "none"

CLASSES = [letter[0] for letter in LETTERS] + [NONE_CLASS]


def class_info():
    """What classes.json stores for each class, in model output order."""
    info = [
        {
            "id": cid,
            "glyph": chr(code),
            "codepoint": f"U+{code:05X}",
            "arabic": arabic,
            "translit": translit,
            "name_en": name_en,
            "name_ar": name_ar,
        }
        for cid, code, arabic, translit, name_en, name_ar in LETTERS
    ]
    info.append({
        "id": NONE_CLASS, "glyph": "", "codepoint": "", "arabic": "",
        "translit": "", "name_en": "Not a letter", "name_ar": "ليس حرفاً",
    })
    return info
