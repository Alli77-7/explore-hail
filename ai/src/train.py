"""Trains ResNet-18 on ai/dataset/build (make it first with src.build_dataset).

    ai\\.venv\\Scripts\\python -m src.train --epochs 12        (run from the ai folder)

Writes ai/models/resnet18_best.pth (best validation accuracy) and ai/models/classes.json.
"""
import argparse
import json
import time
from pathlib import Path

import torch
import torch.nn as nn
from torch.utils.data import DataLoader

from .dataset import ThamudicDataset, create_sampler
from .letters import class_info
from .model import create_model
from .preprocess import IMAGE_SIZE, MEAN, STD, train_transforms, eval_transforms

MODELS_DIR = Path(__file__).resolve().parents[1] / "models"
MODEL_PATH = MODELS_DIR / "resnet18_best.pth"
CLASSES_PATH = MODELS_DIR / "classes.json"


def run_epoch(model, loader, criterion, device, optimizer=None, scheduler=None):
    training = optimizer is not None
    model.train(training)
    total_loss, correct, seen = 0.0, 0, 0
    with torch.set_grad_enabled(training):
        for images, labels in loader:
            images, labels = images.to(device), labels.to(device)
            outputs = model(images)
            loss = criterion(outputs, labels)
            if training:
                optimizer.zero_grad()
                loss.backward()
                optimizer.step()
                scheduler.step()
            total_loss += loss.item() * labels.size(0)
            correct += (outputs.argmax(1) == labels).sum().item()
            seen += labels.size(0)
    return total_loss / seen, correct / seen


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--epochs", type=int, default=12)
    parser.add_argument("--batch-size", type=int, default=64)
    parser.add_argument("--lr", type=float, default=1e-3)
    args = parser.parse_args()

    torch.manual_seed(0)
    started = time.time()
    train_set = ThamudicDataset("train", train_transforms)
    val_set = ThamudicDataset("val", eval_transforms)
    print(f"Train {len(train_set)}  Val {len(val_set)}  (loaded in {time.time() - started:.0f}s)")

    train_loader = DataLoader(train_set, batch_size=args.batch_size, sampler=create_sampler(train_set))
    val_loader = DataLoader(val_set, batch_size=128)

    info = class_info()
    model, device = create_model(len(info), pretrained=True)
    criterion = nn.CrossEntropyLoss(label_smoothing=0.1)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.OneCycleLR(
        optimizer, max_lr=args.lr, total_steps=args.epochs * len(train_loader), pct_start=0.15
    )
    print(f"Device {device}, {len(info)} classes, {args.epochs} epochs", flush=True)

    MODELS_DIR.mkdir(exist_ok=True)
    CLASSES_PATH.write_text(json.dumps({
        "image_size": IMAGE_SIZE,
        "mean": MEAN,
        "std": STD,
        "classes": info,
    }, ensure_ascii=False, indent=1), encoding="utf-8")

    best = -1.0
    for epoch in range(1, args.epochs + 1):
        tick = time.time()
        train_loss, train_acc = run_epoch(model, train_loader, criterion, device, optimizer, scheduler)
        val_loss, val_acc = run_epoch(model, val_loader, criterion, device)
        saved = ""
        if val_acc > best:
            best = val_acc
            torch.save(model.state_dict(), MODEL_PATH)
            saved = "  saved"
        print(
            f"Epoch {epoch}/{args.epochs} | train loss {train_loss:.3f} acc {train_acc:.3f} | "
            f"val loss {val_loss:.3f} acc {val_acc:.3f} | {time.time() - tick:.0f}s{saved}",
            flush=True,
        )

    print(f"Best val accuracy {best:.3f}; model in {MODEL_PATH}")


if __name__ == "__main__":
    main()
