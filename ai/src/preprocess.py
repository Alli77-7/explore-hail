import cv2
import numpy as np
from PIL import Image
from torchvision import transforms


IMAGE_SIZE = 128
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


# No flips are wrong here: these scripts run in any direction and letters mirror with it,
# and a letter can stand at any angle on the rock.
train_transforms = transforms.Compose([
    transforms.Resize((IMAGE_SIZE, IMAGE_SIZE)),
    transforms.RandomAffine(
        degrees=180,
        translate=(0.1, 0.1),
        scale=(0.8, 1.15),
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
