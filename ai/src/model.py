import torch
import torch.nn as nn
from torchvision.models import resnet18, ResNet18_Weights


def create_model(num_classes, pretrained=False):
    """ResNet-18 with a new last layer.

    pretrained=True starts from ImageNet weights (for training; downloads them once).
    For prediction leave it False: the trained weights are loaded on top anyway.
    """
    device = torch.device(
        "cuda" if torch.cuda.is_available() else "cpu"
    )

    model = resnet18(
        weights=ResNet18_Weights.DEFAULT if pretrained else None
    )

    model.fc = nn.Linear(
        model.fc.in_features,
        num_classes
    )

    model = model.to(device)

    return model, device
