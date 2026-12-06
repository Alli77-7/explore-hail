"""Reads the images that build_dataset.py wrote to ai/dataset/build/<split>/<class>/."""
from pathlib import Path

import numpy as np
import torch
from PIL import Image
from torch.utils.data import Dataset
from torch.utils.data.sampler import WeightedRandomSampler

from .letters import CLASSES
from .preprocess import preprocess_image

BUILD_DIR = Path(__file__).resolve().parents[1] / "dataset" / "build"


class ThamudicDataset(Dataset):
    """One split, kept in memory after the grey/contrast step (it is small at 128 px)."""

    def __init__(self, split, transform=None, build_dir=BUILD_DIR):
        self.transform = transform
        self.paths, self.labels = [], []
        for index, cls in enumerate(CLASSES):
            for path in sorted((Path(build_dir) / split / cls).glob("*.png")):
                self.paths.append(path)
                self.labels.append(index)
        self.is_real = np.array([p.name.startswith("real_") for p in self.paths])
        self.images = [
            np.asarray(preprocess_image(Image.open(p)).convert("L"))
            for p in self.paths
        ]

    def __len__(self):
        return len(self.paths)

    def __getitem__(self, idx):
        image = Image.fromarray(self.images[idx]).convert("RGB")
        if self.transform:
            image = self.transform(image)
        return image, self.labels[idx]


def create_sampler(dataset, real_weight=3.0):
    """Each class drawn equally often; within a class, real photos 3x as often as synthetic."""
    labels = np.array(dataset.labels)
    weights = np.where(dataset.is_real, real_weight, 1.0)
    for cls in np.unique(labels):
        in_class = labels == cls
        weights[in_class] /= weights[in_class].sum()
    return WeightedRandomSampler(
        torch.DoubleTensor(weights),
        num_samples=len(labels),
        replacement=True
    )
