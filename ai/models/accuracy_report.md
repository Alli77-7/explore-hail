# Thamudic letter model: test accuracy

- Test images: **89.0% (2491/2800)**

Every image here is synthetic: Hail letter forms (src/hail_letters.py) carved on
generated rock, made by the same program as the training images but never trained on.
So this shows the model learned the letter shapes; it does not show how it does on
photos of real carvings, which can only be measured with real photos.

| Letter | Right | Most often mistaken for |
|---|---|---|
| ا Alef | 88% (88/100) | خ ×5, ص ×3 |
| ب Beh | 95% (95/100) | ر ×2, ك ×2 |
| ت Teh | 93% (93/100) | خ ×2, ل ×1 |
| ث Theh | 86% (86/100) | ي ×5, ن ×2 |
| ج Geem | 89% (89/100) | ر ×4, ف ×2 |
| ح Hah | 93% (93/100) | ف ×2, ب ×2 |
| خ Khah | 85% (85/100) | ت ×6, none ×3 |
| د Dal | 76% (76/100) | ي ×6, ق ×3 |
| ذ Thal | 89% (89/100) | م ×2, ن ×1 |
| ر Reh | 88% (88/100) | ف ×3, ج ×2 |
| ز Zain | 94% (94/100) | ل ×2, ي ×1 |
| س Sin | 87% (87/100) | ك ×6, ق ×2 |
| ش Shin | 96% (96/100) | ط ×1, ل ×1 |
| ص Sad | 89% (89/100) | ي ×2, ا ×2 |
| ض Dad | 96% (96/100) | none ×1, ش ×1 |
| ط Tah | 92% (92/100) | none ×3, ض ×2 |
| ع Ain | 98% (98/100) | ر ×1, ط ×1 |
| غ Ghain | 82% (82/100) | ر ×5, ك ×3 |
| ف Feh | 92% (92/100) | ش ×2, م ×1 |
| ق Qaf | 86% (86/100) | ش ×3, none ×2 |
| ك Kaf | 89% (89/100) | ب ×3, غ ×2 |
| ل Lam | 92% (92/100) | ب ×2, ن ×2 |
| م Meem | 96% (96/100) | none ×1, ض ×1 |
| ن Noon | 84% (84/100) | ل ×3, ز ×2 |
| ه Heh | 79% (79/100) | س ×6, ا ×4 |
| و Waw | 95% (95/100) | ح ×1, ف ×1 |
| ي Yeh | 78% (78/100) | ث ×5, ه ×3 |
| Not a letter | 84% (84/100) | ش ×3, ن ×3 |

How far the confidence can be trusted (all test images):

| Confidence | Images | Right |
|---|---|---|
| 0–40% | 173 | 25% |
| 40–60% | 174 | 53% |
| 60–80% | 285 | 78% |
| 80–90% | 694 | 97% |
| 90–100% | 1474 | 99% |
