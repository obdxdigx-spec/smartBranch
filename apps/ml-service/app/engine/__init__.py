import os
from app.engine.stub import StubEngine
from app.engine.real import RealEngine


def get_engine():
    if os.environ.get("ML_ENGINE", "stub") == "real":
        return RealEngine()
    return StubEngine()
