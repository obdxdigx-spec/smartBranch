# SmartBranch — Full System Design

**Date:** 2026-06-18  
**Status:** Approved  
**Product type:** On-premise SaaS, sold to banks, one installation per bank  
**CBS target (v1):** Oracle FLEXCUBE (generic adapter for future CBS)

---

## 1. Product Vision

SmartBranch is a white-label digital banking platform that eliminates the need for customers to visit a branch for most banking operations. It operates across WhatsApp, the bank's existing mobile app (via API/SDK), and branch tablets for assisted walk-ins. Everything a branch can do — balance enquiry, statements, service requests, account opening, KYC — is available digitally. For operations that require physical presence, customers pre-fill all details online and arrive at the branch with a reference number. Bank staff use the Back-Office Portal to manage approval queues, review KYC, conduct video KYC calls, and execute transactions on the core banking system.

The platform integrates with any core banking system via a pluggable adapter layer. Oracle FLEXCUBE is the first adapter (v1), supporting direct web services, read-only DB access, and hybrid mode.

---

## 2. Key Decisions

| Decision | Choice |
|---|---|
| Deployment model | On-premise per bank (Docker Compose / K8s) |
| Architecture pattern | Modular monolith → extractable to microservices |
| CBS integration (v1) | Oracle FLEXCUBE (SOAP/REST + read-only DB + hybrid) |
| Primary channel | WhatsApp (Meta Cloud API + BSP abstraction) |
| Secondary channels | Mobile API/SDK, Branch Tablet UI |
| Back-office approvals | Fully configurable per bank (STP vs human queue per operation) |
| KYC tiers | Document upload / OCR+liveness / Video KYC — bank configures per product |
| White-label tiers | Starter (logo+colours) / Pro (full branding+flows) / Enterprise (full white-label) |
| ML/OCR | Python FastAPI microservice (EasyOCR, DeepFace, OpenCV, ONNX) |
| Video KYC | Jitsi Meet self-hosted (WebRTC, no data leaves bank infra) |

---

## 3. System Architecture

### 3.1 Module Map

SmartBranch is a modular monolith. Each module owns its own domain and database schema. Modules communicate only through defined internal service interfaces — no module reads another module's database directly.

```
┌─────────────────────────────────────────────────────────────────┐
│                        BANK DATA CENTRE                         │
│                                                                 │
│  ┌──────────────┐  ┌──────────────┐  ┌────────────────────┐   │
│  │  WhatsApp    │  │  Mobile SDK  │  │  Branch Tablet UI  │   │
│  │  (Meta/BSP)  │  │  REST API    │  │  (Web App)         │   │
│  └──────┬───────┘  └──────┬───────┘  └────────┬───────────┘   │
│         └─────────────────┼──────────────────┘                │
│                           ▼                                     │
│              ┌────────────────────────┐                        │
│              │   Channel Gateway      │                        │
│              └────────────┬───────────┘                        │
│                           ▼                                     │
│              ┌────────────────────────┐                        │
│              │  Conversation Engine   │                        │
│              └────────┬───────────────┘                        │
│                       │                                         │
│         ┌─────────────┼─────────────────┐                      │
│         ▼             ▼                 ▼                       │
│  ┌─────────────┐ ┌──────────┐ ┌────────────────┐              │
│  │  Banking    │ │   KYC /  │ │   Workflow     │              │
│  │  Operations │ │ Onboard  │ │   Engine       │              │
│  └──────┬──────┘ └────┬─────┘ └───────┬────────┘              │
│         │             │               │                         │
│         └─────────────┼───────────────┘                        │
│                       ▼                                         │
│              ┌────────────────────────┐                        │
│              │   CBS Adapter Layer    │                        │
│              └────────────┬───────────┘                        │
│                           ▼                                     │
│              ┌────────────────────────┐                        │
│              │   Oracle FLEXCUBE      │                        │
│              └────────────────────────┘                        │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │  Back-Office Portal  (bank staff + admin)               │   │
│  └─────────────────────────────────────────────────────────┘   │
│                                                                 │
│  ┌──────────────┐  ┌──────────────┐  ┌────────────────────┐   │
│  │  Config &    │  │  Audit &     │  │  Notification      │   │
│  │  Branding    │  │  Compliance  │  │  Service           │   │
│  └──────────────┘  └──────────────┘  └────────────────────┘   │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │  ML Service (Python FastAPI — OCR, face match, fraud)   │   │
│  └─────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
```

### 3.2 Module Responsibilities

| Module | Responsibility |
|---|---|
| Channel Gateway | Receives all inbound traffic (WhatsApp webhooks, REST calls, tablet requests). Handles auth, rate limiting, session management. Normalises all channels to one internal message format. |
| Conversation Engine | NLP intent classification, flow state machine, multi-turn conversation memory. Routes resolved intents to the correct downstream module. |
| Banking Operations | All transactional operations: balance, statement, transfer, cheque, withdrawal pre-fill, FD, loan summary. |
| KYC / Onboarding | Account opening flows, document upload, OCR extraction, liveness check, Video KYC scheduling and orchestration. |
| Workflow Engine | Bank-configurable STP rules and human approval queues. Evaluates each operation at runtime, routes to straight-through or approval queue. Manages SLA timers and escalations. |
| CBS Adapter Layer | Generic interface implemented per CBS. FLEXCUBE v1 supports SOAP/REST web services, read-only DB access, and hybrid mode. |
| Back-Office Portal | React web app for bank staff. Approval queues, KYC review, video KYC console, configuration panel, reports. |
| Notification Service | Sends WhatsApp messages, SMS, and email. Used by all modules. |
| ML Service (Python) | OCR, document classification, face match, liveness detection, fraud signals. Called by KYC/Onboarding module via internal HTTP. |

### 3.3 Cross-Cutting Concerns

- **Auth** — OTP + JWT. Handled at Channel Gateway. All modules trust the JWT.
- **Config & Branding** — Per-bank theming, flow toggles, workflow rules. Loaded at startup, hot-reloadable via admin panel.
- **Audit Log** — Append-only table. Every action (customer, agent, system) written with timestamp, actor, module, operation, and masked payload. No DELETE permission on audit schema.

---

## 4. Channel Layer

### 4.1 WhatsApp Banking

Bank's WhatsApp Business number is the primary customer entry point.

**Connection modes (bank picks one):**
- **Direct:** Meta Cloud API webhook → SmartBranch Channel Gateway
- **BSP:** Twilio / Gupshup / Kaleyra → SmartBranch Channel Gateway (same interface, different inbound adapter)

**Customer capabilities:**
- Send "Hi" → interactive menu (WhatsApp List Messages + buttons)
- Authenticate via OTP (sent to registered mobile number)
- Balance enquiry, mini-statement, full statement (PDF sent as WhatsApp document)
- Pre-fill service requests → receive reference number → visit branch
- Start account opening → upload ID photos → continue on web link if needed
- Receive transaction alerts, approval status, appointment confirmations

**Conversation model:**
- Button/keyword driven for 80% of journeys
- Free-text NLP for unstructured input
- Multi-turn session memory (30-minute TTL, renewable on activity)
- Language configurable per bank

### 4.2 Mobile API / SDK

Banks call SmartBranch REST APIs from their existing mobile app. No standalone app built or maintained by SmartBranch.

- Versioned REST API (`/api/v1/...`)
- JWT auth — bank's mobile app authenticates via OTP, passes token on every call
- Optional thin SDK wrapper (iOS Swift + Android Kotlin) — handles token storage, refresh, retry on 401
- Async results delivered via webhook push to bank's mobile backend
- All operations available on WhatsApp are available via API

### 4.3 Branch Tablet UI

Web application (runs in any tablet browser, no app store required). Used by branch staff to assist walk-in customers.

- Staff login with employee credentials (separate from customer auth)
- Pull up customer by account number or mobile number
- Walk customer through flows on tablet — customer signs/confirms on screen
- Submit on customer's behalf → enters same back-office workflow queue
- **Unified session:** customer who started on WhatsApp can continue on tablet — staff sees exactly where they left off
- Works offline for form filling — syncs on connection restore
- Branding matches bank (white-label theming applied)

---

## 5. Banking Operations

### 5.1 Straight-Through Operations

OTP authenticated → CBS Adapter → result returned in same session.

| Operation | Auth | Result |
|---|---|---|
| Balance enquiry | OTP | Current balance displayed |
| Mini-statement | OTP | Last 5 transactions |
| Full statement | OTP + date range | PDF sent as document |
| Transaction detail | OTP | Single transaction detail |
| Cheque status | OTP | Status from CBS |
| Fixed deposit enquiry | OTP | FD summary |
| Loan account summary | OTP | Outstanding + EMI |

### 5.2 Pre-Visit / Service Request Operations

Customer fills details online → receives reference number → visits branch (or agent approves remotely).

| Operation | Customer does online | Branch/agent does |
|---|---|---|
| Cash withdrawal | Amount, account, branch, date/time slot | Verify ID, confirm, disburse |
| Cheque book request | Type, leaves, delivery preference | Approve → CBS issues |
| Demand draft | Amount, payee, branch | Verify, create DD on CBS |
| Fixed deposit opening | Amount, tenure, instructions | Verify, create FD on CBS |
| Loan prepayment | Amount, account | Verify, process on CBS |
| Stop cheque | Cheque number, reason | Approve → CBS marks stop |
| Account closure | Reason, settlement preference | Agent reviews, initiates CBS closure |

### 5.3 OTP Authentication Flow

```
Customer sends request
       ↓
System looks up account by registered mobile number in CBS
       ↓
OTP sent to registered mobile (SMS) + optionally WhatsApp
       ↓
Customer enters OTP (3 attempts, 5-minute TTL)
       ↓
JWT session token issued (30-min validity, renewable)
       ↓
All operations in session use token — no repeat OTP per session
```

Multi-account: one mobile number linked to multiple accounts → customer picks active account at session start.

### 5.4 Configurable Operation Catalogue

Bank configures per operation:
- Enabled / disabled per channel
- STP vs approval queue (with amount thresholds if applicable)
- Approval chain depth (single / maker-checker / maker-checker-authoriser)
- SLA hours per operation type

---

## 6. KYC & Digital Onboarding

### 6.1 Onboarding Journey

```
Customer initiates "Open Account" (WhatsApp / Tablet / Mobile App)
       ↓
Selects account type
       ↓
Fills personal details (name, DOB, address, occupation)
       ↓
Uploads documents (ID + address proof + selfie)
       ↓
               ┌──────────────────────────────────┐
               │   Bank-configured KYC tier        │
               ├──────────────────────────────────┤
   Tier 1      │  Staff reviews docs manually      │
               │  Approves → CBS creates account   │
               ├──────────────────────────────────┤
   Tier 2      │  OCR extracts + validates data    │
               │  Liveness check (selfie match)    │
               │  Auto-approve if confidence ≥ X%  │
               │  Else escalate to Tier 1 queue    │
               ├──────────────────────────────────┤
   Tier 3      │  All of Tier 2 +                  │
               │  Video KYC call with bank agent   │
               │  Agent confirms live, approves    │
               └──────────────────────────────────┘
                              ↓
              Account number issued → sent via WhatsApp/SMS
              Welcome kit triggered in CBS
```

Bank configures which tier applies to which account product. Multiple tiers can apply to the same product (e.g. Tier 2 attempted first, escalate to Tier 3 if confidence low).

### 6.2 Document Handling

- Upload via WhatsApp (photo) or web form link (tablet / mobile)
- Encrypted at rest, stored inside bank's data centre — never leaves
- Supported document types configurable per bank/country: Aadhaar, PAN, Passport, Driving Licence, Utility Bill
- OCR extracts name, DOB, ID number, address → pre-fills application → customer confirms

### 6.3 Video KYC (Tier 3)

- Customer requests video KYC slot → picks date/time from available slots
- Bank agent joins from Back-Office Portal at scheduled time
- WebRTC video call via self-hosted Jitsi — no video data leaves bank infra
- Agent checklist on screen: verify face matches ID photo, confirm details verbally, capture screenshot of ID held up
- Agent clicks Approve/Reject → account creation triggered in CBS or rejection notification sent
- Full session recorded, stored in bank's data centre for regulatory compliance

### 6.4 Re-KYC

Same module handles periodic re-KYC for existing customers. Bank triggers re-KYC request → customer receives WhatsApp message with link → completes flow without visiting branch.

### 6.5 Application Data Model

```
Application
  ├── applicant_id
  ├── product_type
  ├── status (draft | submitted | under_review | approved | rejected)
  ├── kyc_tier (1 | 2 | 3)
  ├── personal_details { }
  ├── documents [ { type, file_ref, ocr_result, confidence, verified } ]
  ├── video_kyc_session { scheduled_at, agent_id, recording_ref, outcome }
  ├── assigned_agent_id
  ├── cbs_account_number (populated on approval)
  └── audit_trail [ ]
```

---

## 7. Workflow Engine & Back-Office Portal

### 7.1 Workflow Engine

Every operation passes through the Workflow Engine. Bank configures rules via a visual rule builder — no code required.

**Rule structure:**
```
IF  operation = "cash_withdrawal"
AND amount > 50000
THEN  route_to = "branch_approval_queue"
      notify_customer = true
      sla_hours = 4

IF  operation = "cash_withdrawal"
AND amount <= 50000
THEN  route_to = "straight_through"
      execute_on_cbs = true
```

**Approval chain options:**
- Single approver (checker)
- Maker → Checker (two-level)
- Maker → Checker → Authoriser (three-level, high-value ops)

**SLA tracking:** Every queued item has a configurable SLA timer. Automatic escalation to supervisor on SLA breach.

### 7.2 Back-Office Portal — Roles

| Role | Access |
|---|---|
| Agent | Assigned queue — service requests and KYC applications |
| Supervisor | All queues, SLA dashboard, escalations, team workload |
| Admin | Everything + full configuration panel |

### 7.3 Key Screens

**Approval Queue:** Prioritised list (oldest first, SLA countdown). Click item → full customer context (CBS account summary, request details, documents). Actions: Approve / Reject / Request More Info / Escalate.

**KYC Review Queue:** Documents displayed side-by-side with OCR extracted data. Agent marks each field: Verified / Mismatch / Unclear. Video KYC scheduler for Tier 3 applications.

**Video KYC Console:** WebRTC call in-browser (no plugin). Checklist alongside video feed. Screenshot capture for ID verification frame. One-click Approve/Reject with mandatory reason on reject.

**Configuration Panel (Admin):** Visual workflow rule builder, operation catalogue toggles, branding editor, user management, CBS adapter settings.

**Reports & Audit:** Daily ops volume, SLA compliance, KYC conversion rate. Regulatory audit export (date range → PDF/CSV).

---

## 8. CBS Adapter Layer

### 8.1 Design Principle

All Banking Operations and Workflow modules talk to a single `CBSAdapter` interface. The adapter translates this to whatever the CBS speaks. Adding a new CBS means writing a new adapter — nothing else changes.

```
CBSAdapter Interface
  ├── getBalance(accountId)
  ├── getStatement(accountId, from, to)
  ├── getAccountDetails(accountId)
  ├── createWithdrawal(request)
  ├── openAccount(application)
  ├── createFD(request)
  ├── stopCheque(request)
  └── ... (30+ operations)
```

### 8.2 FLEXCUBE Adapter (v1)

**Connection modes:**

| Mode | Used for | How |
|---|---|---|
| Direct SOAP/REST | Read + Write | FLEXCUBE web services (FCUBSXMLService / OBDX REST) |
| Read-Only DB | Read only | JDBC to CBS DB replica — SELECT only, no writes |
| Hybrid (recommended) | Read from DB, Write via web service | Faster reads, safe writes with full transaction guarantees |

The read-only DB user has SELECT grants only — enforced at the database level.

**Configuration:**
```yaml
cbs:
  adapter: flexcube
  read_mode: db              # db | webservice
  write_mode: webservice
  db:
    host: 10.0.0.5
    port: 1521
    service: FCUBS
    username: encrypted:...
    password: encrypted:...
    pool_size: 10
    readonly: true
  webservice:
    base_url: https://...
    auth:
      type: basic            # basic | oauth2 | certificate
      username: encrypted:...
      password: encrypted:...
  timeout_ms: 10000
  retry_attempts: 3
  maintenance_window:
    enabled: false
    start: "02:00"
    end: "04:00"
    timezone: "Asia/Kolkata"
```

**Error handling:**
- CBS timeout → retry with exponential backoff (3 attempts) → graceful failure with user-facing message
- Maintenance window → configurable → WhatsApp responds with availability message
- Partial failure → rolled back, audit logged, customer notified

### 8.3 Adapter Registry

```
adapters/
  flexcube/
    FlexcubeAdapter.ts
    FlexcubeWebServiceClient.ts
    FlexcubeDBReader.ts
    queries/                 ← SQL for balance, statement, etc.
  finacle/                   ← v2 (future)
  t24/                       ← v3 (future)
  mock/                      ← demos and testing without live CBS
```

The mock adapter enables full product demos before the bank's IT team has configured the CBS connection.

---

## 9. ML Service (Python)

Separate Python FastAPI container. Called by the KYC/Onboarding module via internal HTTP.

### 9.1 Endpoints

```
POST /ocr          → extract text + structured fields from document image
POST /classify     → identify document type (Aadhaar / Passport / PAN / etc.)
POST /face-match   → compare selfie to ID photo → confidence score
POST /liveness     → liveness check on selfie (live face vs printed photo)
POST /fraud-check  → flag duplicate documents across applications
```

### 9.2 Libraries

| Component | Library |
|---|---|
| API layer | FastAPI |
| OCR | EasyOCR / PaddleOCR (multilingual — Arabic, Hindi, English) |
| Face match | DeepFace / face_recognition |
| Liveness | MediaPipe / custom ONNX model |
| Doc classification | scikit-learn / ONNX Runtime |
| Image preprocessing | OpenCV (deskew, denoise, contrast enhance) |
| Model serving | ONNX Runtime |

### 9.3 Confidence Scoring

Every ML result returns a confidence score (0–100). Node.js checks against bank-configured threshold:
- Score ≥ threshold → auto-approve / proceed
- Score < threshold → escalate to human review queue

Threshold configurable per operation type in the Config panel.

---

## 10. Tech Stack

| Layer | Technology |
|---|---|
| Backend API | Node.js + TypeScript |
| Back-Office + Tablet UI | React + TypeScript |
| ML Service | Python + FastAPI |
| Database | PostgreSQL |
| Message Queue / Cache | Redis Streams |
| Video KYC | Jitsi Meet (self-hosted, WebRTC) |
| OCR baseline | EasyOCR / PaddleOCR |
| Auth | JWT + OTP via SMS gateway |
| CBS DB connection | oracledb (native Oracle driver for Node.js) |
| Deployment | Docker Compose → Kubernetes |
| Reverse Proxy | Nginx (TLS termination, rate limiting) |

---

## 11. Deployment

### 11.1 Docker Compose Stack (per bank)

```
nginx             ← reverse proxy + TLS
api               ← Node.js (all modules)
backoffice        ← React static files
ml-service        ← Python FastAPI (OCR, face match)
postgres          ← persistent volume
redis             ← session cache + message queue
jitsi             ← video KYC (self-hosted WebRTC)
```

Bank IT installs with:
```bash
docker compose up -d
```

Configuration via a single `.env` file (CBS credentials, WhatsApp token, SMS gateway, domain, TLS certs).

Kubernetes manifests included for banks requiring HA or higher scale.

### 11.2 Updates & Upgrades

- Versioned Docker image releases
- Database migrations run automatically on startup (Flyway)
- Rollback via previous image tags
- Breaking CBS adapter changes flagged explicitly in release notes

### 11.3 Security Baseline

- All data encrypted at rest (PostgreSQL + encrypted volumes)
- All traffic TLS 1.2+ (Nginx enforces)
- OTP brute-force protection (3 attempts → 15-min lockout)
- API rate limiting per customer session
- PII masked in all logs
- Audit trail immutable (append-only, no DELETE on audit schema)
- WhatsApp webhook HMAC signature verification
- CBS credentials AES-256 encrypted in config — never plain text

---

## 12. API Design

### 12.1 Public REST API

```
Authentication
  POST /api/v1/auth/otp/send
  POST /api/v1/auth/otp/verify

Accounts
  GET  /api/v1/accounts
  GET  /api/v1/accounts/:id/balance
  GET  /api/v1/accounts/:id/statement
  GET  /api/v1/accounts/:id/transactions/:txnId

Service Requests
  POST /api/v1/requests/withdrawal
  POST /api/v1/requests/chequebook
  POST /api/v1/requests/dd
  POST /api/v1/requests/stop-cheque
  GET  /api/v1/requests/:id

Onboarding
  POST /api/v1/onboarding/start
  PUT  /api/v1/onboarding/:id
  POST /api/v1/onboarding/:id/documents
  GET  /api/v1/onboarding/:id/status
  POST /api/v1/onboarding/:id/kyc/schedule

Webhooks (SmartBranch → bank's mobile backend)
  POST {bank_webhook_url}   ← async status updates
```

### 12.2 WhatsApp Webhooks (inbound)

```
POST /webhook/whatsapp          ← Meta Cloud API
POST /webhook/whatsapp/twilio   ← Twilio BSP
POST /webhook/whatsapp/gupshup  ← Gupshup BSP
GET  /webhook/whatsapp          ← Meta verification challenge
```

All BSP webhooks normalised to one internal format before reaching Conversation Engine.

### 12.3 Mobile SDK (optional)

Thin iOS (Swift) + Android (Kotlin) wrappers over the REST API. Handles token storage, refresh, and retry. Banks that prefer raw REST can skip the SDK.

---

## 13. White-Label Tiers

| Tier | What's included |
|---|---|
| **Starter** | Bank logo + primary/secondary colours |
| **Pro** | Full branding (logo, colours, fonts, message tone, language), custom flow configuration |
| **Enterprise** | All of Pro + custom subdomain, custom chatbot persona name ("SmartBot by XYZ Bank"), dedicated support |

---

## 14. Phased Delivery

| Phase | Scope |
|---|---|
| **Phase 1** | CBS Adapter (FLEXCUBE) + Auth + Balance + Statement + Back-Office shell |
| **Phase 2** | WhatsApp channel + Conversation Engine + full Banking Operations |
| **Phase 3** | KYC/Onboarding (Tier 1 + Tier 2) + ML Service |
| **Phase 4** | Video KYC (Tier 3) + Branch Tablet UI |
| **Phase 5** | Workflow Engine (configurable rules) + full Back-Office Portal |
| **Phase 6** | Mobile SDK + BSP abstraction + white-label Config panel |

Each phase is independently deployable and saleable.
