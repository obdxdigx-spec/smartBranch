from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health():
    assert client.get("/health").json() == {"status": "ok"}


def test_ocr_default_high_confidence():
    r = client.post("/ocr", json={"image": "deadbeef"})
    body = r.json()
    assert r.status_code == 200
    assert body["confidence"] == 95.0
    assert body["fields"]["name"] == "JOHN DOE"


def test_face_match_default_true():
    r = client.post("/face-match", json={"selfie": "a", "idPhoto": "b"})
    assert r.json() == {"match": True, "confidence": 95.0}


def test_liveness_stub_directive_forces_low():
    r = client.post("/liveness", json={"selfie": "a", "_stub": {"confidence": 40, "live": False}})
    body = r.json()
    assert body["live"] is False
    assert body["confidence"] == 40.0


def test_fraud_check_default_no_duplicate():
    r = client.post("/fraud-check", json={"docs": ["a", "b"]})
    assert r.json() == {"duplicate": False, "matches": [], "confidence": 95.0}


def test_classify_stub_directive_overrides_doctype():
    r = client.post("/classify", json={"image": "x", "_stub": {"docType": "national_id"}})
    body = r.json()
    assert body["docType"] == "national_id"
    assert body["confidence"] == 95.0
