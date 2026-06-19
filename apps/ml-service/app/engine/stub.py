from typing import Optional, List
from app.schemas import (
    OcrResponse, OcrFields, ClassifyResponse, FaceMatchResponse,
    LivenessResponse, FraudCheckResponse, StubDirective,
)

DEFAULT_CONFIDENCE = 95.0


def _conf(stub: Optional[StubDirective]) -> float:
    if stub and stub.confidence is not None:
        return stub.confidence
    return DEFAULT_CONFIDENCE


class StubEngine:
    def ocr(self, image: str, stub: Optional[StubDirective]) -> OcrResponse:
        return OcrResponse(
            fields=OcrFields(name="JOHN DOE", dob="1990-01-01", idNumber="ID0001234567", address="1 Demo Street"),
            rawText="JOHN DOE 1990-01-01 ID0001234567 1 Demo Street",
            confidence=_conf(stub),
        )

    def classify(self, image: str, stub: Optional[StubDirective]) -> ClassifyResponse:
        doc_type = stub.docType if (stub and stub.docType is not None) else "passport"
        return ClassifyResponse(docType=doc_type, confidence=_conf(stub))

    def face_match(self, selfie: str, id_photo: str, stub: Optional[StubDirective]) -> FaceMatchResponse:
        match = stub.match if (stub and stub.match is not None) else True
        return FaceMatchResponse(match=match, confidence=_conf(stub))

    def liveness(self, selfie: str, stub: Optional[StubDirective]) -> LivenessResponse:
        live = stub.live if (stub and stub.live is not None) else True
        return LivenessResponse(live=live, confidence=_conf(stub))

    def fraud_check(self, docs: List[str], stub: Optional[StubDirective]) -> FraudCheckResponse:
        duplicate = stub.duplicate if (stub and stub.duplicate is not None) else False
        return FraudCheckResponse(duplicate=duplicate, matches=[], confidence=_conf(stub))
