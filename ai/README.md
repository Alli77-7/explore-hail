# Explore Hail AI Module

Recognises **one Thamudic letter** in a photo with ResNet-18 (PyTorch) and gives the
matching Arabic letter, the model's confidence and the two next closest letters. Reading
whole inscriptions is a later stage.

## Letters

The 27 Thamudic letters of Jubbah as shown on the chart "أشكال حروف جبة الثمودية" by the Hail
Region Development Authority (هيئة تطوير منطقة حائل), plus a `none` class for photos with no
letter. ظ is not on the chart, so the model does not know it. Each form is redrawn as pen
strokes in `src/hail_letters.py` (the chart image itself is not used); the table is saved as
`models/classes.json` with the model, and the web page draws the same strokes.

## Data

All training images are synthetic, made by `src/build_dataset.py` (1000 per class, split
80 / 10 / 10 into train, val and test):

- the letter is redrawn with a shaky hand each time: corners moved, lines that wander,
  random stroke width (often thick and round-ended, as pecked lines are), size (15–90% of
  the frame), place, mirror and slant; most stand about upright, some at any angle;
- ن is drawn both as the chart's dot and as a short upright stroke, the way it is usually
  carved (`VARIANTS` in `src/hail_letters.py`; the web page still shows the chart form);
- it is pecked into a generated rock face: sandstone with desert varnish (dark brown, red,
  tan, grey), cracks, pits, sun from one side; the stroke shows lighter fresh rock (or,
  less often, is re-varnished or darker), with hammer marks, wear and an edge shadow;
- sometimes parts of other letters stand cut off at the edges, as in a crop from a real
  inscription; `none` is bare rock, sometimes with such parts;
- camera effects: uneven light, blur, noise, contrast, JPEG, and sometimes a small,
  soft photo blown up (a letter cropped from a wide shot of a rock);
- an image where the letter would not stand out from the rock is thrown away.

Test accuracy is on images from the same program, so it says how well the shapes were
learned, not how the model does on photos of real carvings.

### Real letters (fine-tuning and a fair test)

148 letters cut from real photos of inscriptions, in `ai/dataset/real/` (not in git: the
folder is ignored, so these steps run only where it has been copied). `labels.json` there
gives each letter's box; `posts.json` lists every source and its permission or license.

| Source | Letters | Permission |
|---|---|---|
| X: @ThamudicB (مشاري العنزي), @Alsarem_15 (ممدوح الفاضل), @Meshari_0000 (مشاري النشمي), @falah1alnze (فلاح العنزي) | 72 | each owner, for this project; only their own photos, none credited to another photographer, book or site |
| سعيد بن فايز السعيد، «نقوش ثمودية من تيماء»، مجلة جامعة الملك سعود م17 (2004) | 14 | the author |
| سليمان الذييب، «قراءات 9»، مركز الملك فيصل للبحوث والدراسات الإسلامية (2017) | 21 | the author and the centre; only inscriptions the book credits to the author's own work |
| Wikimedia Commons, Richard Mortel, Jubbah rock art site | 8 | open license CC BY 2.0 |
| photos from the project owner: their own, and others' shared with them | 33 | the owner; for photos by others, each photographer agreed to their use for training |

Letters from X posts and books are labelled by matching the published reading to the Hail
chart, and only where the letter was certain. The Commons photos have no published reading,
and nor do the project owner's photos, so there only letters whose shape is unambiguous on
the chart are labelled.

`src/finetune_real.py` trains the synthetic model a little further on these letters (each
repeated and changed at random, mixed with synthetic images so the drawn shapes are kept):

```powershell
.venv\Scripts\python -m src.finetune_real --cv --base models\resnet18_v3_backup.pth   # fair test, ~1.5 h
.venv\Scripts\python -m src.finetune_real --final --base models\resnet18_v3_backup.pth # writes models\resnet18_finetuned.pth
```

The fair test keeps every source (one X post, one book, one rock) wholly in train or wholly
in test, five times over. Result for the model now in `models/resnet18_best.pth`:

| | Synthetic-only model | Fine-tuned (current) |
|---|---|---|
| Real letters, right first guess | 63 / 148 (43%) | 95 / 148 (64%) |
| Real letters, right in top 3 | 91 / 148 (61%) | 115 / 148 (78%) |
| Synthetic test set | 89.0% | 87.3% |

It still mixes up ع with ج and ل with ب and د, and has not learnt س, ن or خ from real photos; some
letters have only one or two real examples, so these numbers move as letters are added.
The synthetic-only model is kept locally as `models/resnet18_v3_backup.pth` (not in git;
it is also in git history).

`src/evaluate_real.py` runs the current model on all real letters. Since the current model
was trained on them, that number is not a fair test; use `finetune_real --cv` for that.

## Setup and training (Windows, CPU)

From the `ai` folder:

```powershell
py -3.13 -m venv .venv
.venv\Scripts\python -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m src.build_dataset          # ai/dataset/build, 28,000 images, 7 processes at once
.venv\Scripts\python -m src.train --epochs 16      # about 4 hours on a laptop CPU; resumes if stopped
.venv\Scripts\python -m src.evaluate               # models/accuracy_report.md
```

Training writes `models/resnet18_best.pth` and `models/classes.json` (both kept in git, so
a fresh clone can read letters without training; `npm run setup:ai` from the root sets up Python).
Images are 160×160, grey with local contrast (CLAHE).

## API

```powershell
.venv\Scripts\python -m uvicorn src.app:app --port 8000
```

The model is loaded once at start. `GET /` reports `model_loaded`. `POST /predict` takes a
`file` (JPG, PNG, WEBP or BMP, up to 5 MB) and answers:

```json
{"success": true, "prediction": {"is_letter": true,
  "best": {"id": "lam", "arabic": "ل", "shape": {"lines": "M30 16 L42 5 ...", "dots": []},
           "confidence": 93.1, ...},
  "alternatives": [{"id": "noon", ...}, {"id": "reh", ...}]}}
```

The website calls it through the backend (`POST /api/inscriptions/predict`, `AI_SERVICE_URL`).

Try one image from the command line:

```powershell
.venv\Scripts\python -m src.predict path\to\letter.png
```
