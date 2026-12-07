# Thamudic letter model: test accuracy

- Test images: **93.0% (2604/2800)**

Every image here is synthetic: Hail letter forms (src/hail_letters.py) carved on
generated rock, made by the same program as the training images but never trained on.
So this shows the model learned the letter shapes; it does not show how it does on
photos of real carvings, which can only be measured with real photos.

| Letter | Right | Most often mistaken for |
|---|---|---|
| ا Alef | 93% (93/100) | خ ×3, ص ×2 |
| ب Beh | 92% (92/100) | ك ×3, ر ×2 |
| ت Teh | 95% (95/100) | خ ×4, ل ×1 |
| ث Theh | 94% (94/100) | د ×3, ن ×1 |
| ج Geem | 97% (97/100) | ر ×1, ع ×1 |
| ح Hah | 97% (97/100) | ض ×2, none ×1 |
| خ Khah | 92% (92/100) | ت ×7, ه ×1 |
| د Dal | 80% (80/100) | ي ×9, ق ×3 |
| ذ Thal | 97% (97/100) | ز ×1, د ×1 |
| ر Reh | 89% (89/100) | غ ×6, ع ×2 |
| ز Zain | 96% (96/100) | ل ×2, ح ×1 |
| س Sin | 91% (91/100) | ك ×4, ه ×3 |
| ش Shin | 99% (99/100) | ز ×1 |
| ص Sad | 90% (90/100) | ا ×2, د ×2 |
| ض Dad | 96% (96/100) | ص ×1, ف ×1 |
| ط Tah | 96% (96/100) | ت ×1, ي ×1 |
| ع Ain | 97% (97/100) | ج ×1, ك ×1 |
| غ Ghain | 92% (92/100) | ر ×2, م ×1 |
| ف Feh | 93% (93/100) | ح ×2, غ ×2 |
| ق Qaf | 92% (92/100) | د ×4, ي ×2 |
| ك Kaf | 94% (94/100) | غ ×1, ب ×1 |
| ل Lam | 92% (92/100) | ي ×2, ر ×1 |
| م Meem | 98% (98/100) | غ ×1, ق ×1 |
| ن Noon | 100% (100/100) | — |
| ه Heh | 86% (86/100) | س ×5, none ×2 |
| و Waw | 96% (96/100) | ج ×1, ل ×1 |
| ي Yeh | 87% (87/100) | د ×4, ص ×3 |
| Not a letter | 83% (83/100) | ل ×3, ن ×2 |

How far the confidence can be trusted (all test images):

| Confidence | Images | Right |
|---|---|---|
| 0–40% | 88 | 36% |
| 40–60% | 143 | 59% |
| 60–80% | 198 | 75% |
| 80–90% | 764 | 98% |
| 90–100% | 1607 | 99% |
