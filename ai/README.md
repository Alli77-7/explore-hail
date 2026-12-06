# Explore Hail AI Module

Recognises **one Thamudic letter** in a photo with ResNet-18 (PyTorch) and gives the
matching Arabic letter, the model's confidence and the two next closest letters. Reading
whole inscriptions is a later stage.

## Letters

28 letters of the Ancient North Arabian alphabet (Unicode U+10A80–U+10A9C, ES-3 left out
because it reads as س like ES-1), plus a `none` class for photos with no letter. The table,
with Arabic letters, is in `src/letters.py` and is saved as `models/classes.json` with the model.

## Data

- **Synthetic:** `src/build_dataset.py` draws every letter from Noto Sans Old North Arabian
  (`assets/fonts`, SIL Open Font License) on procedural rock, turned, mirrored, thickened,
  worn and shadowed like a carving. 400 images per class.
- **Real:** the labelled images in `D:\Thamudic_classes_CH4_test` (8 letters + "not a letter").
  `dataset_labels.json` says which folder is which letter. The `haa` folder holds two letters:
  Y-fork shapes are ه and ε/E/3 shapes are ح (as in the Safaitic letter table on Wikipedia).
  The ε images in `ttaa` are left out. The original folder is only read.
- Turned copies (black corners) of real images are kept in training only, so they can't leak
  into validation or test.

## Setup and training (Windows, CPU)

From the `ai` folder:

```powershell
py -3.13 -m venv .venv
.venv\Scripts\python -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m src.build_dataset          # ai/dataset/build, about 8 minutes
.venv\Scripts\python -m src.train --epochs 12      # about 1 hour on a laptop CPU
.venv\Scripts\python -m src.evaluate               # models/accuracy_report.md
```

Training writes `models/resnet18_best.pth` (not in git) and `models/classes.json`.
Images are 128×128, grey with local contrast (CLAHE).

## API

```powershell
.venv\Scripts\python -m uvicorn src.app:app --port 8000
```

The model is loaded once at start. `GET /` reports `model_loaded`. `POST /predict` takes a
`file` (JPG, PNG, WEBP or BMP, up to 5 MB) and answers:

```json
{"success": true, "prediction": {"is_letter": true,
  "best": {"id": "lam", "arabic": "ل", "glyph": "𐪁", "confidence": 93.1, ...},
  "alternatives": [{"id": "noon", ...}, {"id": "reh", ...}]}}
```

The website calls it through the backend (`POST /api/inscriptions/predict`, `AI_SERVICE_URL`).

Try one image from the command line:

```powershell
.venv\Scripts\python -m src.predict path\to\letter.png
```
