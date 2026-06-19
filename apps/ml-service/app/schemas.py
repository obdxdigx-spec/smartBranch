from typing import Optional, List
from pydantic import BaseModel, Field


class StubDirective(BaseModel):
    confidence: Optional[float] = None
    match: Optional[bool] = None
    live: Optional[bool] = None
    duplicate: Optional[bool] = None
    docType: Optional[str] = None


class OcrRequest(BaseModel):
    model_config = {"populate_by_name": True}

    image: str  # base64
    stub: Optional[StubDirective] = Field(default=None, alias="_stub")


class OcrFields(BaseModel):
    name: str
    dob: str
    idNumber: str
    address: str


class OcrResponse(BaseModel):
    fields: OcrFields
    rawText: str
    confidence: float


class ClassifyRequest(BaseModel):
    model_config = {"populate_by_name": True}

    image: str
    stub: Optional[StubDirective] = Field(default=None, alias="_stub")


class ClassifyResponse(BaseModel):
    docType: str
    confidence: float


class FaceMatchRequest(BaseModel):
    model_config = {"populate_by_name": True}

    selfie: str
    idPhoto: str
    stub: Optional[StubDirective] = Field(default=None, alias="_stub")


class FaceMatchResponse(BaseModel):
    match: bool
    confidence: float


class LivenessRequest(BaseModel):
    model_config = {"populate_by_name": True}

    selfie: str
    stub: Optional[StubDirective] = Field(default=None, alias="_stub")


class LivenessResponse(BaseModel):
    live: bool
    confidence: float


class FraudCheckRequest(BaseModel):
    model_config = {"populate_by_name": True}

    docs: List[str]
    stub: Optional[StubDirective] = Field(default=None, alias="_stub")


class FraudCheckResponse(BaseModel):
    duplicate: bool
    matches: List[str]
    confidence: float
