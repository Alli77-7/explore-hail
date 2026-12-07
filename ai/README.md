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

### Real letters (test only)

`src/evaluate_real.py` tests the model on letters cut from real photos of inscriptions:

```powershell
.venv\Scripts\python -m src.evaluate_real          # models/real_report.json
```

The photos are from the X account @ThamudicB (مشاري العنزي), used with his permission for
this project; only his own photos, none credited to another photographer, book or site.
They are not in git (`ai/dataset/real/` is ignored), so this test runs only where the
folder has been copied. `labels.json` there gives each letter's box, labelled by matching
the post's published reading to the Hail chart, and only where the letter was certain.
None of these letters is used for training.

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
