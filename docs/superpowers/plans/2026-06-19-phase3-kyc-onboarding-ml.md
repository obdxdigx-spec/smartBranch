# SmartBranch Phase 3 — KYC / Onboarding + ML Service Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver digital account opening with KYC Tier 1 (manual agent review) and Tier 2 (OCR + face-match + liveness auto-approve), backed by a new mock-first Python ML microservice, on top of the Phase 1/2 foundation.

**Architecture:** A new Python FastAPI **ML service** (deterministic stub engine, real-ready) runs as an internal-only container. A new Node **KYC/Onboarding module** owns application lifecycle + encrypted document storage and synchronously orchestrates ML (via an isolated `MLClient`) and the CBS (`openAccount`) in a `tier.processor`. Customers onboard via a REST API or a new WhatsApp flow; bank **agents** act on applications through authenticated REST endpoints (no UI — that is Phase 5).

**Tech Stack:** Node 20 + TypeScript 5 (strict), Express 4, PostgreSQL 16, Redis 7, axios, jsonwebtoken, jest + supertest; Python 3.12 + FastAPI + pydantic + pytest; Docker Compose, Flyway.

## Global Constraints

- Node >= 20 LTS; TypeScript strict on all packages; `tsc --noEmit` (from `apps/api`) must be clean.
- All REST routes prefixed `/api/v1/`. The ML service is **internal-only** — no nginx route, no published port; reachable solely on the Docker network.
- KYC documents stored AES-256-GCM encrypted at rest (reuse `ENCRYPTION_KEY`); decrypted only inside agent-gated endpoints and internal ML calls; **document bytes never logged**.
- PII (name, DOB, ID number, address, mobile) masked in logs; reuse the PII-masking `logger`.
- Application status enum: `draft | submitted | under_review | approved | rejected`. `kyc_tier`: `1 | 2`.
- Tier 2 auto-approves **iff** `ocr.confidence ≥ ocrMin` AND `faceMatch.match && faceMatch.confidence ≥ faceMatchMin` AND `liveness.live && liveness.confidence ≥ livenessMin` AND `!fraudCheck.duplicate`; default thresholds all 80.
- ML endpoints return a `confidence` (0–100). Stub engine is default (`ML_ENGINE=stub`); honors an optional `_stub` request directive (real engine ignores it).
- Agent JWT carries `role:'agent'` and is distinct from the customer JWT; routes enforce the correct role. Reuse `JWT_SECRET`.
- Onboarding (REST) verifies number ownership with its own OTP via the existing `otpService`; WhatsApp onboarding treats the sender's number (`msg.from`) as the verified applicant identity.
- Append-only audit log on every KYC + agent action (`actorType` extended to include `'agent'`).
- Jest tests mock `redis` (node-redis pattern) and the PG pool (`apps/api/src/db/pool`); use the Mock CBS adapter and an in-process fake `MLClient`. The repo's jest `roots` config means a literal test-path arg yields "No tests found" — use `--testPathPattern`.
- Migrations live in `apps/api/src/db/migrations/` and are applied by Flyway in filename order (existing V1–V4; add V5–V7).

---

## File Structure

```
apps/
├── ml-service/                              ← NEW Python FastAPI container
│   ├── app/
│   │   ├── __init__.py
│   │   ├── main.py                          ← FastAPI app + 5 endpoints + /health
│   │   ├── schemas.py                       ← pydantic request/response models
│   │   └── engine/
│   │       ├── __init__.py                  ← engine selector (ML_ENGINE)
│   │       ├── stub.py                      ← deterministic stub
│   │       └── real.py                      ← skeleton (raises NotImplemented)
│   ├── tests/
│   │   ├── __init__.py
│   │   └── test_endpoints.py
│   ├── requirements.txt
│   └── Dockerfile
├── api/  (existing Node monolith)
│   └── src/
│       ├── config/index.ts                  ← MODIFY: + ml, kyc (thresholds, productTiers)
│       ├── app.ts                           ← MODIFY: register onboarding + agent routers
│       ├── shared/crypto.ts                 ← MODIFY: + encryptBuffer / decryptBuffer
│       ├── adapters/
│       │   ├── cbs/CBSAdapter.ts            ← MODIFY: + openAccount + OpenAccountRequest
│       │   ├── cbs/mock/MockAdapter.ts      ← MODIFY: + openAccount
│       │   ├── cbs/flexcube/FlexcubeAdapter.ts ← MODIFY: + openAccount (WS stub)
│       │   └── ml/                          ← NEW
│       │       ├── MLClient.ts              ← interface + result types + FakeMLClient
│       │       └── HttpMLClient.ts          ← axios-based real client
│       ├── modules/
│       │   ├── kyc/                         ← NEW
│       │   │   ├── kyc.types.ts
│       │   │   ├── documents.service.ts
│       │   │   ├── tier.processor.ts
│       │   │   ├── kyc.service.ts
│       │   │   └── kyc.router.ts
│       │   ├── agent/                       ← NEW
│       │   │   ├── agent.auth.ts
│       │   │   ├── agent.middleware.ts
│       │   │   └── kyc-review.router.ts
│       │   ├── conversation/
│       │   │   ├── message.builder.ts       ← MODIFY: + menu_open_account row
│       │   │   ├── flow.router.ts           ← MODIFY: + onboarding.flow import
│       │   │   └── flows/onboarding.flow.ts ← NEW
│       │   └── whatsapp/
│       │       ├── types.ts                 ← MODIFY: + image message
│       │       └── adapters/MetaCloudAdapter.ts ← MODIFY: + image normalize + downloadMedia
│       ├── db/migrations/{V5,V6,V7}__*.sql  ← NEW
│       └── jest.config.ts                   ← MODIFY: + new env defaults
docker-compose.yml                           ← MODIFY: + ml-service
.env.example                                 ← MODIFY: + ML_* (+ optional KYC overrides)
tests/api/
├── kyc/{tier-processor,documents,kyc-router}.test.ts
├── agent/agent.test.ts
├── adapters/ml-client.test.ts
└── conversation/flows/onboarding.flow.test.ts
```

**Note (intentional simplification):** the spec listed `app/routers/*` per endpoint; for the tiny stub service the five endpoints live directly in `main.py`. This is a YAGNI call — split into routers only if/when the real engine lands.

---

## Task 1: ML Service (Python FastAPI, mock-first)

**Files:**
- Create: `apps/ml-service/app/__init__.py` (empty)
- Create: `apps/ml-service/app/schemas.py`
- Create: `apps/ml-service/app/engine/__init__.py`
- Create: `apps/ml-service/app/engine/stub.py`
- Create: `apps/ml-service/app/engine/real.py`
- Create: `apps/ml-service/app/main.py`
- Create: `apps/ml-service/tests/__init__.py` (empty)
- Create: `apps/ml-service/tests/test_endpoints.py`
- Create: `apps/ml-service/requirements.txt`
- Create: `apps/ml-service/Dockerfile`

**Interfaces:**
- Produces (HTTP contract consumed by Node Task 2):
  - `POST /ocr {image, _stub?}` → `{fields:{name,dob,idNumber,address}, rawText, confidence}`
  - `POST /classify {image, _stub?}` → `{docType, confidence}`
  - `POST /face-match {selfie, idPhoto, _stub?}` → `{match, confidence}`
  - `POST /liveness {selfie, _stub?}` → `{live, confidence}`
  - `POST /fraud-check {docs, _stub?}` → `{duplicate, matches, confidence}`
  - `GET /health` → `{status:'ok'}`

- [ ] **Step 1: Create `requirements.txt`**

```
fastapi==0.115.0
uvicorn[standard]==0.30.6
pydantic==2.9.2
httpx==0.27.2
pytest==8.3.3
```

- [ ] **Step 2: Create `app/__init__.py` and `tests/__init__.py`**

Both empty files.

- [ ] **Step 3: Create `app/schemas.py`**

```python
from typing import Optional, List
from pydantic import BaseModel


class StubDirective(BaseModel):
    confidence: Optional[float] = None
    match: Optional[bool] = None
    live: Optional[bool] = None
    duplicate: Optional[bool] = None
    docType: Optional[str] = None


class OcrRequest(BaseModel):
    image: str  # base64
    _stub: Optional[StubDirective] = None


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
    image: str
    _stub: Optional[StubDirective] = None


class ClassifyResponse(BaseModel):
    docType: str
    confidence: float


class FaceMatchRequest(BaseModel):
    selfie: str
    idPhoto: str
    _stub: Optional[StubDirective] = None


class FaceMatchResponse(BaseModel):
    match: bool
    confidence: float


class LivenessRequest(BaseModel):
    selfie: str
    _stub: Optional[StubDirective] = None


class LivenessResponse(BaseModel):
    live: bool
    confidence: float


class FraudCheckRequest(BaseModel):
    docs: List[str]
    _stub: Optional[StubDirective] = None


class FraudCheckResponse(BaseModel):
    duplicate: bool
    matches: List[str]
    confidence: float
```

> pydantic v2 treats leading-underscore names as private by default; declare the field with an alias so the JSON key `_stub` binds. Replace the `_stub` declarations above with:
> ```python
> from pydantic import Field
> stub: Optional[StubDirective] = Field(default=None, alias="_stub")
> ```
> and add `model_config = {"populate_by_name": True}` to each request model. Reference it as `req.stub` in code. (Apply this in Step 3 — the snippet shows intent; the alias form is what compiles.)

- [ ] **Step 4: Create `app/engine/stub.py`**

```python
from app.schemas import (
    OcrResponse, OcrFields, ClassifyResponse, FaceMatchResponse,
    LivenessResponse, FraudCheckResponse, StubDirective,
)

DEFAULT_CONFIDENCE = 95.0


def _conf(stub: StubDirective | None) -> float:
    if stub and stub.confidence is not None:
        return stub.confidence
    return DEFAULT_CONFIDENCE


class StubEngine:
    def ocr(self, image: str, stub: StubDirective | None) -> OcrResponse:
        return OcrResponse(
            fields=OcrFields(name="JOHN DOE", dob="1990-01-01", idNumber="ID0001234567", address="1 Demo Street"),
            rawText="JOHN DOE 1990-01-01 ID0001234567 1 Demo Street",
            confidence=_conf(stub),
        )

    def classify(self, image: str, stub: StubDirective | None) -> ClassifyResponse:
        doc_type = stub.docType if (stub and stub.docType) else "passport"
        return ClassifyResponse(docType=doc_type, confidence=_conf(stub))

    def face_match(self, selfie: str, id_photo: str, stub: StubDirective | None) -> FaceMatchResponse:
        match = stub.match if (stub and stub.match is not None) else True
        return FaceMatchResponse(match=match, confidence=_conf(stub))

    def liveness(self, selfie: str, stub: StubDirective | None) -> LivenessResponse:
        live = stub.live if (stub and stub.live is not None) else True
        return LivenessResponse(live=live, confidence=_conf(stub))

    def fraud_check(self, docs: list[str], stub: StubDirective | None) -> FraudCheckResponse:
        duplicate = stub.duplicate if (stub and stub.duplicate is not None) else False
        return FraudCheckResponse(duplicate=duplicate, matches=[], confidence=_conf(stub))
```

- [ ] **Step 5: Create `app/engine/real.py`**

```python
class RealEngine:
    _MSG = "real ML engine not wired in Phase 3 (set ML_ENGINE=stub)"

    def ocr(self, *args, **kwargs):
        raise NotImplementedError(self._MSG)

    def classify(self, *args, **kwargs):
        raise NotImplementedError(self._MSG)

    def face_match(self, *args, **kwargs):
        raise NotImplementedError(self._MSG)

    def liveness(self, *args, **kwargs):
        raise NotImplementedError(self._MSG)

    def fraud_check(self, *args, **kwargs):
        raise NotImplementedError(self._MSG)
```

- [ ] **Step 6: Create `app/engine/__init__.py`**

```python
import os
from app.engine.stub import StubEngine
from app.engine.real import RealEngine


def get_engine():
    if os.environ.get("ML_ENGINE", "stub") == "real":
        return RealEngine()
    return StubEngine()
```

- [ ] **Step 7: Create `app/main.py`**

```python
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
```

- [ ] **Step 8: Write `tests/test_endpoints.py`**

```python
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
```

- [ ] **Step 9: Run the Python tests — verify they pass**

```bash
cd apps/ml-service && python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt && PYTHONPATH=. pytest -q
```

Expected: 5 passed. (If `req.stub`/alias wiring is wrong, `_stub` test fails — fix the alias per Step 3 note.)

- [ ] **Step 10: Create `Dockerfile`**

```dockerfile
FROM python:3.12-slim
WORKDIR /app
COPY apps/ml-service/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY apps/ml-service/app ./app
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

- [ ] **Step 11: Commit**

```bash
git add apps/ml-service/
git commit -m "feat: ML service — FastAPI, stub engine, 5 endpoints + health, pytest"
```

---

## Task 2: Compose wiring + config + Node MLClient

**Files:**
- Modify: `docker-compose.yml`
- Modify: `apps/api/src/config/index.ts`
- Modify: `apps/api/jest.config.ts`
- Modify: `.env.example`
- Create: `apps/api/src/adapters/ml/MLClient.ts`
- Create: `apps/api/src/adapters/ml/HttpMLClient.ts`
- Create: `tests/api/adapters/ml-client.test.ts`

**Interfaces:**
- Consumes: ML HTTP contract from Task 1.
- Produces:
  - `OcrFields = { name: string; dob: string; idNumber: string; address: string }`
  - `MLClient` interface (see Step 4) with `ocr/classify/faceMatch/liveness/fraudCheck`
  - `FakeMLClient` (configurable, in-process) — used by Tasks 5–8 tests
  - `httpMLClient` singleton (used by tier.processor in production)
  - `config.ml = { engine, serviceUrl }`, `config.kyc = { thresholds:{ocrMin,faceMatchMin,livenessMin}, productTiers: Record<string,1|2> }`

- [ ] **Step 1: Add `ml-service` to `docker-compose.yml`**

Add this service (no published port — internal only):

```yaml
  ml-service:
    build:
      context: .
      dockerfile: apps/ml-service/Dockerfile
    environment:
      ML_ENGINE: ${ML_ENGINE:-stub}
    healthcheck:
      test: ["CMD", "python", "-c", "import urllib.request,sys; sys.exit(0) if urllib.request.urlopen('http://localhost:8000/health').status==200 else sys.exit(1)"]
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 15s
```

Add `ml-service` to the `api` service's `depends_on` with `condition: service_healthy`.

- [ ] **Step 2: Add config to `apps/api/src/config/index.ts`**

Add after the `whatsapp` block (before the closing brace of the config object):

```typescript
  ml: {
    engine: process.env.ML_ENGINE ?? 'stub',
    serviceUrl: process.env.ML_SERVICE_URL ?? 'http://ml-service:8000',
  },
  kyc: {
    thresholds: {
      ocrMin: parseInt(process.env.KYC_OCR_MIN ?? '80', 10),
      faceMatchMin: parseInt(process.env.KYC_FACE_MATCH_MIN ?? '80', 10),
      livenessMin: parseInt(process.env.KYC_LIVENESS_MIN ?? '80', 10),
    },
    productTiers: { savings: 2, current: 1 } as Record<string, 1 | 2>,
  },
```

- [ ] **Step 3: Add jest env defaults + `.env.example` entries**

In `apps/api/jest.config.ts` add to the env block:

```typescript
process.env.ML_SERVICE_URL = process.env.ML_SERVICE_URL || 'http://ml-service:8000'
```

In `.env.example` append:

```bash
# ML service (Python) — internal only
ML_ENGINE=stub
ML_SERVICE_URL=http://ml-service:8000
# KYC thresholds (optional overrides; defaults 80)
# KYC_OCR_MIN=80
# KYC_FACE_MATCH_MIN=80
# KYC_LIVENESS_MIN=80
```

- [ ] **Step 4: Create `apps/api/src/adapters/ml/MLClient.ts`**

```typescript
export interface OcrFields {
  name: string
  dob: string
  idNumber: string
  address: string
}

export interface MLClient {
  ocr(image: Buffer): Promise<{ fields: OcrFields; rawText: string; confidence: number }>
  classify(image: Buffer): Promise<{ docType: string; confidence: number }>
  faceMatch(selfie: Buffer, idPhoto: Buffer): Promise<{ match: boolean; confidence: number }>
  liveness(selfie: Buffer): Promise<{ live: boolean; confidence: number }>
  fraudCheck(docs: Buffer[]): Promise<{ duplicate: boolean; matches: string[]; confidence: number }>
}

// In-process fake for tests. Configure the returned confidence/booleans per scenario.
export class FakeMLClient implements MLClient {
  constructor(
    private opts: {
      confidence?: number
      match?: boolean
      live?: boolean
      duplicate?: boolean
      fields?: OcrFields
    } = {},
  ) {}

  private c() { return this.opts.confidence ?? 95 }

  async ocr() {
    return {
      fields: this.opts.fields ?? { name: 'JOHN DOE', dob: '1990-01-01', idNumber: 'ID0001234567', address: '1 Demo Street' },
      rawText: 'JOHN DOE',
      confidence: this.c(),
    }
  }
  async classify() { return { docType: 'passport', confidence: this.c() } }
  async faceMatch() { return { match: this.opts.match ?? true, confidence: this.c() } }
  async liveness() { return { live: this.opts.live ?? true, confidence: this.c() } }
  async fraudCheck() { return { duplicate: this.opts.duplicate ?? false, matches: [], confidence: this.c() } }
}
```

- [ ] **Step 5: Write failing test `tests/api/adapters/ml-client.test.ts`**

```typescript
jest.mock('axios')
import axios from 'axios'
import { HttpMLClient } from '../../../apps/api/src/adapters/ml/HttpMLClient'
import { FakeMLClient } from '../../../apps/api/src/adapters/ml/MLClient'

const mockedAxios = axios as jest.Mocked<typeof axios>

describe('HttpMLClient', () => {
  it('posts base64 image to /ocr and maps the response', async () => {
    mockedAxios.post = jest.fn().mockResolvedValue({
      data: { fields: { name: 'A', dob: 'B', idNumber: 'C', address: 'D' }, rawText: 'x', confidence: 91 },
    })
    const client = new HttpMLClient()
    const res = await client.ocr(Buffer.from('hello'))
    expect(res.confidence).toBe(91)
    const [url, body] = (mockedAxios.post as jest.Mock).mock.calls[0]
    expect(url).toContain('/ocr')
    expect(body.image).toBe(Buffer.from('hello').toString('base64'))
  })

  it('faceMatch sends both images base64', async () => {
    mockedAxios.post = jest.fn().mockResolvedValue({ data: { match: true, confidence: 88 } })
    const client = new HttpMLClient()
    const res = await client.faceMatch(Buffer.from('s'), Buffer.from('i'))
    expect(res.match).toBe(true)
    const [, body] = (mockedAxios.post as jest.Mock).mock.calls[0]
    expect(body.selfie).toBe(Buffer.from('s').toString('base64'))
    expect(body.idPhoto).toBe(Buffer.from('i').toString('base64'))
  })
})

describe('FakeMLClient', () => {
  it('returns configured low confidence + failed checks', async () => {
    const fake = new FakeMLClient({ confidence: 40, match: false, live: false, duplicate: true })
    expect((await fake.liveness(Buffer.from(''))).live).toBe(false)
    expect((await fake.faceMatch(Buffer.from(''), Buffer.from(''))).confidence).toBe(40)
    expect((await fake.fraudCheck([])).duplicate).toBe(true)
  })
})
```

- [ ] **Step 6: Run test — verify it fails**

```bash
cd apps/api && npx jest --testPathPattern="ml-client" --no-coverage
```

Expected: FAIL — cannot find `HttpMLClient`.

- [ ] **Step 7: Create `apps/api/src/adapters/ml/HttpMLClient.ts`**

```typescript
import axios, { AxiosInstance } from 'axios'
import { config } from '../../config'
import { MLClient, OcrFields } from './MLClient'

export class HttpMLClient implements MLClient {
  private http: AxiosInstance
  constructor() {
    this.http = axios.create({ baseURL: config.ml.serviceUrl, timeout: 15000 })
  }

  private b64(buf: Buffer) { return buf.toString('base64') }

  async ocr(image: Buffer) {
    const { data } = await this.http.post('/ocr', { image: this.b64(image) })
    return data as { fields: OcrFields; rawText: string; confidence: number }
  }
  async classify(image: Buffer) {
    const { data } = await this.http.post('/classify', { image: this.b64(image) })
    return data as { docType: string; confidence: number }
  }
  async faceMatch(selfie: Buffer, idPhoto: Buffer) {
    const { data } = await this.http.post('/face-match', { selfie: this.b64(selfie), idPhoto: this.b64(idPhoto) })
    return data as { match: boolean; confidence: number }
  }
  async liveness(selfie: Buffer) {
    const { data } = await this.http.post('/liveness', { selfie: this.b64(selfie) })
    return data as { live: boolean; confidence: number }
  }
  async fraudCheck(docs: Buffer[]) {
    const { data } = await this.http.post('/fraud-check', { docs: docs.map(d => this.b64(d)) })
    return data as { duplicate: boolean; matches: string[]; confidence: number }
  }
}

export const httpMLClient = new HttpMLClient()
```

- [ ] **Step 8: Run test + tsc — verify pass**

```bash
cd apps/api && npx jest --testPathPattern="ml-client" --no-coverage && npx tsc --noEmit
```

Expected: PASS — 3 tests; tsc clean.

- [ ] **Step 9: Commit**

```bash
git add docker-compose.yml apps/api/src/config/index.ts apps/api/jest.config.ts .env.example apps/api/src/adapters/ml/ tests/api/adapters/ml-client.test.ts
git commit -m "feat: ML service compose wiring, config, Node MLClient (Http + Fake)"
```

---

## Task 3: CBS `openAccount`

**Files:**
- Modify: `apps/api/src/adapters/cbs/CBSAdapter.ts`
- Modify: `apps/api/src/adapters/cbs/mock/MockAdapter.ts`
- Modify: `apps/api/src/adapters/cbs/flexcube/FlexcubeAdapter.ts`
- Modify: `tests/api/adapters/mock.adapter.test.ts`

**Interfaces:**
- Produces:
  - `OpenAccountRequest = { applicantMobile: string; productType: string; personalDetails: Record<string, unknown> }`
  - `CBSAdapter.openAccount(req: OpenAccountRequest): Promise<{ accountNumber: string }>`

- [ ] **Step 1: Add failing test to `tests/api/adapters/mock.adapter.test.ts`**

Append inside the `describe('MockAdapter', ...)` block:

```typescript
  it('openAccount returns a new account number', async () => {
    const res = await adapter.openAccount({ applicantMobile: '919999999999', productType: 'savings', personalDetails: { name: 'A' } })
    expect(res.accountNumber).toMatch(/^ACC/)
  })

  it('openAccount returns a distinct number each call', async () => {
    const a = await adapter.openAccount({ applicantMobile: '1', productType: 'savings', personalDetails: {} })
    const b = await adapter.openAccount({ applicantMobile: '2', productType: 'savings', personalDetails: {} })
    expect(a.accountNumber).not.toEqual(b.accountNumber)
  })
```

- [ ] **Step 2: Run — verify fail**

```bash
cd apps/api && npx jest --testPathPattern="mock.adapter" --no-coverage
```

Expected: FAIL — `adapter.openAccount is not a function`.

- [ ] **Step 3: Add to `CBSAdapter.ts`**

Add the type and interface method:

```typescript
export interface OpenAccountRequest {
  applicantMobile: string
  productType: string
  personalDetails: Record<string, unknown>
}
```

Add to the `CBSAdapter` interface:

```typescript
  openAccount(req: OpenAccountRequest): Promise<{ accountNumber: string }>
```

- [ ] **Step 4: Implement in `MockAdapter.ts`**

Update the import to include the new type:

```typescript
import { CBSAdapter, BalanceResult, FDSummary, LoanSummary, OpenAccountRequest } from '../CBSAdapter'
```

Add a module-level counter and the method (counter avoids `Date.now()`/random for deterministic tests within a run):

```typescript
let openedSeq = 1000
```

Inside the class:

```typescript
  async openAccount(_req: OpenAccountRequest): Promise<{ accountNumber: string }> {
    openedSeq += 1
    return { accountNumber: `ACC${openedSeq}` }
  }
```

- [ ] **Step 5: Implement in `FlexcubeAdapter.ts`**

Update the import and add a web-service-stub method:

```typescript
import { CBSAdapter, BalanceResult, FDSummary, LoanSummary, OpenAccountRequest } from '../CBSAdapter'
```

```typescript
  async openAccount(req: OpenAccountRequest): Promise<{ accountNumber: string }> {
    // FLEXCUBE account creation goes through the web service (write path).
    // Wired against the live WS in a later phase; not exercised in Phase 3 (mock mode).
    throw new Error('FlexcubeAdapter.openAccount not implemented in Phase 3')
  }
```

- [ ] **Step 6: Run test + tsc — verify pass**

```bash
cd apps/api && npx jest --testPathPattern="mock.adapter" --no-coverage && npx tsc --noEmit
```

Expected: PASS; tsc clean.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/adapters/cbs/ tests/api/adapters/mock.adapter.test.ts
git commit -m "feat: CBS openAccount — interface + Mock (generated number) + Flexcube WS stub"
```

---

## Task 4: Buffer crypto + migrations + documents.service

**Files:**
- Modify: `apps/api/src/shared/crypto.ts`
- Create: `apps/api/src/db/migrations/V5__create_applications.sql`
- Create: `apps/api/src/db/migrations/V6__create_kyc_documents.sql`
- Create: `apps/api/src/db/migrations/V7__create_agents.sql`
- Create: `apps/api/src/modules/kyc/kyc.types.ts`
- Create: `apps/api/src/modules/kyc/documents.service.ts`
- Create: `tests/api/kyc/documents.test.ts`

**Interfaces:**
- Consumes: `config.encryptionKey`, `db` pool.
- Produces:
  - `encryptBuffer(plain: Buffer): { ciphertext: Buffer; iv: Buffer; authTag: Buffer }`
  - `decryptBuffer(ciphertext: Buffer, iv: Buffer, authTag: Buffer): Buffer`
  - `kyc.types.ts`: `ApplicationStatus`, `KycTier`, `DocType`, `Application`, `KycDocument`, `OcrResult`
  - `documentsService.store(applicationId, docType, mimeType, bytes): Promise<{ id }>`
  - `documentsService.fetch(docId): Promise<{ bytes: Buffer; mimeType: string; docType: string } | null>`
  - `documentsService.listForApplication(applicationId): Promise<KycDocument[]>` (metadata only — no bytes)

- [ ] **Step 1: Add buffer crypto to `crypto.ts`**

Append:

```typescript
export function encryptBuffer(plain: Buffer): { ciphertext: Buffer; iv: Buffer; authTag: Buffer } {
  const key = Buffer.from(config.encryptionKey, 'hex')
  const iv = randomBytes(12)
  const cipher = createCipheriv(ALGORITHM, key, iv)
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()])
  return { ciphertext, iv, authTag: cipher.getAuthTag() }
}

export function decryptBuffer(ciphertext: Buffer, iv: Buffer, authTag: Buffer): Buffer {
  const key = Buffer.from(config.encryptionKey, 'hex')
  const decipher = createDecipheriv(ALGORITHM, key, iv)
  decipher.setAuthTag(authTag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()])
}
```

- [ ] **Step 2: Create the three migrations**

`V5__create_applications.sql`:

```sql
CREATE TABLE applications (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_mobile   VARCHAR(20) NOT NULL,
  customer_id        VARCHAR(50),
  product_type       VARCHAR(50) NOT NULL,
  status             VARCHAR(20) NOT NULL DEFAULT 'draft',
  kyc_tier           SMALLINT NOT NULL,
  personal_details   JSONB NOT NULL DEFAULT '{}',
  assigned_agent_id  UUID,
  cbs_account_number VARCHAR(50),
  ml_summary         JSONB,
  rejection_reason   TEXT,
  channel            VARCHAR(20) NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX applications_status_idx ON applications (status);
CREATE INDEX applications_mobile_idx ON applications (applicant_mobile);
```

`V6__create_kyc_documents.sql`:

```sql
CREATE TABLE kyc_documents (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES applications(id),
  doc_type       VARCHAR(20) NOT NULL,
  ciphertext     BYTEA NOT NULL,
  iv             BYTEA NOT NULL,
  auth_tag       BYTEA NOT NULL,
  mime_type      VARCHAR(50) NOT NULL,
  ocr_result     JSONB,
  confidence     NUMERIC(5,2),
  verify_status  VARCHAR(20) NOT NULL DEFAULT 'pending',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX kyc_documents_application_idx ON kyc_documents (application_id);
```

`V7__create_agents.sql`:

```sql
CREATE TABLE agents (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username      VARCHAR(50) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role          VARCHAR(20) NOT NULL DEFAULT 'agent',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Demo agent is seeded idempotently by agent.auth.ensureSeedAgent() at startup (Task 7),
-- so the scrypt hash format stays owned by the application code.
```

- [ ] **Step 3: Create `kyc.types.ts`**

```typescript
import { OcrFields } from '../../adapters/ml/MLClient'

export type ApplicationStatus = 'draft' | 'submitted' | 'under_review' | 'approved' | 'rejected'
export type KycTier = 1 | 2
export type DocType = 'aadhaar' | 'pan' | 'passport' | 'dl' | 'utility_bill' | 'selfie'

export interface OcrResult {
  fields: OcrFields
  confidence: number
}

export interface Application {
  id: string
  applicantMobile: string
  customerId: string | null
  productType: string
  status: ApplicationStatus
  kycTier: KycTier
  personalDetails: Record<string, unknown>
  assignedAgentId: string | null
  cbsAccountNumber: string | null
  mlSummary: Record<string, unknown> | null
  rejectionReason: string | null
  channel: 'whatsapp' | 'api'
  createdAt: string
}

export interface KycDocument {
  id: string
  applicationId: string
  docType: DocType
  mimeType: string
  ocrResult: OcrResult | null
  confidence: number | null
  verifyStatus: 'pending' | 'verified' | 'mismatch' | 'unclear'
}
```

- [ ] **Step 4: Write failing test `tests/api/kyc/documents.test.ts`**

```typescript
const rows: any[] = []
jest.mock('../../../apps/api/src/db/pool', () => ({
  db: {
    query: jest.fn(async (sql: string, params: any[]) => {
      if (/INSERT INTO kyc_documents/i.test(sql)) {
        const row = { id: 'doc-1', application_id: params[0], doc_type: params[1], ciphertext: params[2], iv: params[3], auth_tag: params[4], mime_type: params[5] }
        rows.push(row)
        return { rows: [{ id: 'doc-1' }] }
      }
      if (/SELECT .* FROM kyc_documents WHERE id/i.test(sql)) {
        const r = rows.find(x => x.id === params[0])
        return { rows: r ? [r] : [] }
      }
      return { rows: [] }
    }),
  },
}))

import { documentsService } from '../../../apps/api/src/modules/kyc/documents.service'

describe('documentsService', () => {
  it('stores encrypted bytes and decrypts them back on fetch', async () => {
    const original = Buffer.from('PNGDATA-secret-image')
    const { id } = await documentsService.store('app-1', 'passport', 'image/png', original)
    expect(id).toBe('doc-1')
    const fetched = await documentsService.fetch(id)
    expect(fetched).not.toBeNull()
    expect(fetched!.bytes.equals(original)).toBe(true)
    expect(fetched!.mimeType).toBe('image/png')
    // stored ciphertext must NOT equal the plaintext
    const stored = rows[0].ciphertext as Buffer
    expect(stored.equals(original)).toBe(false)
  })

  it('returns null for an unknown document id', async () => {
    expect(await documentsService.fetch('nope')).toBeNull()
  })
})
```

- [ ] **Step 5: Run — verify fail**

```bash
cd apps/api && npx jest --testPathPattern="kyc/documents" --no-coverage
```

Expected: FAIL — cannot find `documents.service`.

- [ ] **Step 6: Create `documents.service.ts`**

```typescript
import { db } from '../../db/pool'
import { encryptBuffer, decryptBuffer } from '../../shared/crypto'
import { DocType, KycDocument } from './kyc.types'

export const documentsService = {
  async store(applicationId: string, docType: DocType, mimeType: string, bytes: Buffer): Promise<{ id: string }> {
    const { ciphertext, iv, authTag } = encryptBuffer(bytes)
    const result = await db.query(
      `INSERT INTO kyc_documents (application_id, doc_type, ciphertext, iv, auth_tag, mime_type)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [applicationId, docType, ciphertext, iv, authTag, mimeType],
    )
    return { id: result.rows[0].id }
  },

  async fetch(docId: string): Promise<{ bytes: Buffer; mimeType: string; docType: string } | null> {
    const result = await db.query(
      `SELECT id, doc_type, ciphertext, iv, auth_tag, mime_type FROM kyc_documents WHERE id = $1`,
      [docId],
    )
    const row = result.rows[0]
    if (!row) return null
    const bytes = decryptBuffer(row.ciphertext, row.iv, row.auth_tag)
    return { bytes, mimeType: row.mime_type, docType: row.doc_type }
  },

  async listForApplication(applicationId: string): Promise<KycDocument[]> {
    const result = await db.query(
      `SELECT id, application_id, doc_type, mime_type, ocr_result, confidence, verify_status
       FROM kyc_documents WHERE application_id = $1 ORDER BY created_at ASC`,
      [applicationId],
    )
    return result.rows.map((r: any) => ({
      id: r.id,
      applicationId: r.application_id,
      docType: r.doc_type,
      mimeType: r.mime_type,
      ocrResult: r.ocr_result,
      confidence: r.confidence !== null ? Number(r.confidence) : null,
      verifyStatus: r.verify_status,
    }))
  },
}
```

- [ ] **Step 7: Run test + tsc — verify pass**

```bash
cd apps/api && npx jest --testPathPattern="kyc/documents" --no-coverage && npx tsc --noEmit
```

Expected: PASS — 2 tests; tsc clean.

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/shared/crypto.ts apps/api/src/db/migrations/V5__create_applications.sql apps/api/src/db/migrations/V6__create_kyc_documents.sql apps/api/src/db/migrations/V7__create_agents.sql apps/api/src/modules/kyc/kyc.types.ts apps/api/src/modules/kyc/documents.service.ts tests/api/kyc/documents.test.ts
git commit -m "feat: buffer crypto, KYC migrations (V5-V7), encrypted documents service"
```

---

> **Tasks 5–9 are in the companion file** `2026-06-19-phase3-kyc-onboarding-ml-part2.md` (tier processor, KYC service + onboarding REST, agent module, WhatsApp onboarding flow, E2E verification). Continue there after Task 4 is green.
