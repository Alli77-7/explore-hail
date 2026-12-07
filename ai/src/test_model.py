"""Quick check that the model builds with the right number of outputs.

    ai\\.venv\\Scripts\\python -m src.test_model
"""
from .hail_letters import CLASSES
from .model import create_model

model, device = create_model(len(CLASSES))

print("Model loaded successfully")
print("Device:", device)
print("Output classes:", model.fc.out_features)
