# Thamudic letter model: test accuracy

- Real photos: **99% (145/146)**
- Synthetic images: **94% (1047/1118)**

Real photos exist only for 8 letters and "not a letter"; the other 20 letters are
tested on synthetic images drawn from the same font they were trained on, so their
numbers say little about real carvings. Small real counts (under ~10) are not reliable.

**Read the real-photo number with care.** The real images reuse the same drawn stroke on
different rock backgrounds, so most real test images have a near twin in training
(checked 2026-12-06: 137 of 146 have a training image with feature similarity > 0.95).
The number shows the model knows these strokes, not that it reads a new carving. A fairer
check: the 47 epsilon-shaped images left out of training (ح per the Safaitic table) were
read as ح only once; most went to ذ or ط, with a median confidence of 48%, so the page's
low-confidence warning (under 60%) showed for most of them.

| Letter | Real photos | Synthetic | Most often mistaken for |
|---|---|---|---|
| Heh ه | 100% (7/7) | 91% (43/47) | none ×3, zain ×1 |
| Lam ل | 97% (37/38) | 91% (30/33) | reh ×1, sin ×1 |
| Hah ح | 100% (29/29) | 95% (40/42) | lam ×1, thal ×1 |
| Meem م | — | 94% (33/35) | ghain ×1, none ×1 |
| Qaf ق | — | 91% (40/44) | theh ×2, meem ×1 |
| Waw و | — | 100% (39/39) | — |
| Shin ش | — | 97% (31/32) | dad ×1 |
| Reh ر | 100% (17/17) | 96% (46/48) | feh ×1, ghain ×1 |
| Beh ب | — | 91% (41/45) | kaf ×3, alef ×1 |
| Teh ت | — | 97% (28/29) | heh ×1 |
| Sin س | — | 89% (33/37) | kaf ×4 |
| Kaf ك | — | 88% (28/32) | beh ×2, heh ×1 |
| Noon ن | — | 92% (34/37) | shin ×1, none ×1 |
| Khah خ | — | 100% (38/38) | — |
| Sad ص | 100% (17/17) | 93% (27/29) | yeh ×1, zah ×1 |
| Feh ف | — | 94% (45/48) | reh ×2, heh ×1 |
| Alef ا | — | 84% (36/43) | sin ×4, kaf ×2 |
| Ain ع | — | 100% (41/41) | — |
| Dad ض | 100% (11/11) | 100% (38/38) | — |
| Geem ج | — | 98% (44/45) | ain ×1 |
| Dal د | — | 97% (35/36) | geem ×1 |
| Ghain غ | — | 94% (44/47) | alef ×1, none ×1 |
| Tah ط | 100% (9/9) | 89% (24/27) | zah ×1, waw ×1 |
| Zain ز | — | 98% (41/42) | theh ×1 |
| Thal ذ | 100% (8/8) | 91% (32/35) | zain ×2, theh ×1 |
| Yeh ي | 100% (2/2) | 84% (32/38) | ain ×1, theh ×1 |
| Theh ث | — | 95% (36/38) | zah ×1, khah ×1 |
| Zah ظ | — | 86% (32/37) | none ×2, meem ×2 |
| Not a letter | 100% (8/8) | 100% (36/36) | — |
