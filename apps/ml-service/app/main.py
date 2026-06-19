from fastapi import FastAPI
from app.engine import get_engine
from app.schemas import (
    OcrRequest, OcrResponse, ClassifyRequest, ClassifyResponse,
    FaceMatchRequest, FaceMatchResponse, LivenessRequest, LivenessResponse,
    FraudCheckRequest, FraudCheckResponse,
)

app = FastAPI(title="SmartBranch ML Service")
engine = get_engine()


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/ocr", response_model=OcrResponse)
def ocr(req: OcrRequest):
    return engine.ocr(req.image, req.stub)


@app.post("/classify", response_model=ClassifyResponse)
def classify(req: ClassifyRequest):
    return engine.classify(req.image, req.stub)


@app.post("/face-match", response_model=FaceMatchResponse)
def face_match(req: FaceMatchRequest):
    return engine.face_match(req.selfie, req.idPhoto, req.stub)


@app.post("/liveness", response_model=LivenessResponse)
def liveness(req: LivenessRequest):
    return engine.liveness(req.selfie, req.stub)


@app.post("/fraud-check", response_model=FraudCheckResponse)
def fraud_check(req: FraudCheckRequest):
    return engine.fraud_check(req.docs, req.stub)
