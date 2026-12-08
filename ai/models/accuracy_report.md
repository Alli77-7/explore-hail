# Thamudic letter model: test accuracy

- Test images: **87.3% (2445/2800)**

Every image here is synthetic: Hail letter forms (src/hail_letters.py) carved on
generated rock, made by the same program as the training images but never trained on.
So this shows the model learned the letter shapes; it does not show how it does on
photos of real carvings, which can only be measured with real photos.

| Letter | Right | Most often mistaken for |
|---|---|---|
| ا Alef | 90% (90/100) | خ ×3, ت ×2 |
| ب Beh | 91% (91/100) | ر ×2, ك ×2 |
| ت Teh | 92% (92/100) | ل ×1, خ ×1 |
| ث Theh | 86% (86/100) | د ×5, ي ×3 |
| ج Geem | 85% (85/100) | ر ×4, ع ×3 |
| ح Hah | 93% (93/100) | ب ×3, ك ×2 |
| خ Khah | 77% (77/100) | ت ×10, ا ×6 |
| د Dal | 77% (77/100) | ي ×7, ق ×5 |
| ذ Thal | 85% (85/100) | ط ×3, ح ×2 |
| ر Reh | 85% (85/100) | ف ×3, ع ×2 |
| ز Zain | 89% (89/100) | ل ×3, ث ×2 |
| س Sin | 86% (86/100) | ه ×5, د ×3 |
| ش Shin | 93% (93/100) | ل ×2, ف ×2 |
| ص Sad | 88% (88/100) | ي ×2, ت ×2 |
| ض Dad | 94% (94/100) | ن ×2, none ×1 |
| ط Tah | 88% (88/100) | ت ×4, none ×2 |
| ع Ain | 98% (98/100) | ر ×1, ث ×1 |
| غ Ghain | 77% (77/100) | ب ×6, ر ×5 |
| ف Feh | 91% (91/100) | ش ×2, س ×2 |
| ق Qaf | 85% (85/100) | none ×3, ك ×2 |
| ك Kaf | 82% (82/100) | س ×6, ب ×4 |
| ل Lam | 93% (93/100) | ن ×2, ه ×1 |
| م Meem | 92% (92/100) | ر ×2, ق ×1 |
| ن Noon | 86% (86/100) | ل ×4, ي ×2 |
| ه Heh | 81% (81/100) | س ×6, ا ×3 |
| و Waw | 91% (91/100) | ع ×2, ح ×1 |
| ي Yeh | 81% (81/100) | ث ×3, ل ×2 |
| Not a letter | 89% (89/100) | و ×2, ن ×2 |

How far the confidence can be trusted (all test images):

| Confidence | Images | Right |
|---|---|---|
| 0–40% | 187 | 30% |
| 40–60% | 230 | 56% |
| 60–80% | 325 | 77% |
| 80–90% | 935 | 96% |
| 90–100% | 1123 | 99% |
