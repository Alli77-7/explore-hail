# Thamudic letter model: test accuracy

- Test images: **87.2% (2441/2800)**

Every image here is synthetic: Hail letter forms (src/hail_letters.py) carved on
generated rock, made by the same program as the training images but never trained on.
So this shows the model learned the letter shapes; it does not show how it does on
photos of real carvings, which can only be measured with real photos.

| Letter | Right | Most often mistaken for |
|---|---|---|
| ا Alef | 91% (91/100) | ص ×3, خ ×3 |
| ب Beh | 89% (89/100) | ر ×2, ل ×2 |
| ت Teh | 91% (91/100) | خ ×2, ل ×1 |
| ث Theh | 87% (87/100) | ي ×3, ن ×3 |
| ج Geem | 85% (85/100) | ر ×4, ع ×4 |
| ح Hah | 94% (94/100) | ب ×3, ك ×1 |
| خ Khah | 80% (80/100) | ت ×8, ا ×5 |
| د Dal | 78% (78/100) | ي ×5, ق ×4 |
| ذ Thal | 81% (81/100) | م ×3, ط ×3 |
| ر Reh | 84% (84/100) | ف ×4, و ×3 |
| ز Zain | 93% (93/100) | ث ×2, ل ×2 |
| س Sin | 86% (86/100) | د ×3, ه ×3 |
| ش Shin | 92% (92/100) | د ×2, ل ×2 |
| ص Sad | 88% (88/100) | ا ×3, ي ×2 |
| ض Dad | 94% (94/100) | ك ×2, ن ×2 |
| ط Tah | 86% (86/100) | ق ×3, ت ×3 |
| ع Ain | 96% (96/100) | ر ×1, د ×1 |
| غ Ghain | 79% (79/100) | ر ×6, ب ×4 |
| ف Feh | 92% (92/100) | ز ×2, م ×1 |
| ق Qaf | 83% (83/100) | د ×5, ك ×2 |
| ك Kaf | 87% (87/100) | ب ×4, ر ×2 |
| ل Lam | 91% (91/100) | ي ×2, ن ×2 |
| م Meem | 95% (95/100) | none ×1, ز ×1 |
| ن Noon | 84% (84/100) | ل ×6, none ×2 |
| ه Heh | 81% (81/100) | س ×6, ا ×5 |
| و Waw | 93% (93/100) | ح ×1, ف ×1 |
| ي Yeh | 79% (79/100) | ث ×4, ن ×3 |
| Not a letter | 82% (82/100) | ن ×5, ر ×2 |

How far the confidence can be trusted (all test images):

| Confidence | Images | Right |
|---|---|---|
| 0–40% | 174 | 25% |
| 40–60% | 238 | 50% |
| 60–80% | 323 | 79% |
| 80–90% | 812 | 96% |
| 90–100% | 1253 | 99% |
