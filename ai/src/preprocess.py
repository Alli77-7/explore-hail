import cv2
import numpy as np
from PIL import Image
from torchvision import transforms


IMAGE_SIZE = 160
MEAN = [0.485, 0.456, 0.406]
STD = [0.229, 0.224, 0.225]


def preprocess_image(image):
    """Grey + local contrast (CLAHE): the carving matters, not the rock's colour."""
    image_np = np.array(image.convert("RGB"))

    gray = cv2.cvtColor(
        image_np,
        cv2.COLOR_RGB2GRAY
    )

    clahe = cv2.createCLAHE(
        clipLimit=2.0,
        tileGridSize=(8, 8)
    )

    enhanced = clahe.apply(gray)

    enhanced_rgb = cv2.cvtColor(
        enhanced,
        cv2.COLOR_GRAY2RGB
    )

    return Image.fromarray(enhanced_rgb)


# Flips are right here: these scripts run in either direction and letters mirror with it.
# The turn stays small: build_dataset already lays some letters at any angle, and a full
# turn on every image would make ب (∩) and ر (⊃) the same shape.
train_transforms = transforms.Compose([
    transforms.Resize((IMAGE_SIZE, IMAGE_SIZE)),
    transforms.RandomAffine(
        degrees=15,
        translate=(0.08, 0.08),
        scale=(0.85, 1.1),
        shear=8,
        fill=128
    ),
    transforms.RandomHorizontalFlip(),
    transforms.ColorJitter(
        brightness=0.25,
        contrast=0.25
    ),
    transforms.ToTensor(),
    transforms.Normalize(MEAN, STD)
])


eval_transforms = transforms.Compose([
    transforms.Resize((IMAGE_SIZE, IMAGE_SIZE)),
    transforms.ToTensor(),
    transforms.Normalize(MEAN, STD)
])
