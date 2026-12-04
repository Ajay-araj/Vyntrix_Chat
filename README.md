# VYNTRIX CHAT

**Your business operations, intelligently connected.**

> **Hackathon Project** built at **Alva's Institute of Engineering and Technology** by **Team Quadcoders**.

VYNTRIX CHAT is a multi-tenant, voice-enabled Agentic AI and dual-layer RAG business operations workspace for small and medium-sized businesses (SMBs). It connects multilingual voice and text customer enquiries directly to a shop's live PostgreSQL ledger—handling catalogue retrieval, policy-grounded answers with citations, structured enquiry extraction, server-verified quotation drafting, transactional stock reservations, PDF generation, follow-ups, and full auditability.

---

## Live Deployment

- **Web App (Render Static Site):** https://vyntrix-chat-1.onrender.com/
- **API Backend (Render Web Service):** https://vyntrix-chat.onrender.com/api/v1/health

---

## Target Users

- **Business Owners:** Configure shop policies, GST/tax settings, discount caps, quotation validity, and follow-up intervals; manage product catalogues, stock adjustments, staff accounts, semantic catalogue embeddings, and Knowledge Base RAG documents; approve or reject quotations.
- **Staff Operators:** Handle customers, process text/voice enquiries, use the AI Studio assistant, create and revise draft quotations, and manage follow-ups.
- **Customers (Account Portal):** Sign up, log in, and manage customer profile details.

---

## Key Features & Innovations

### 1. LangGraph Agentic AI (`backend/app/services/agent.py`)
- Stateful LangGraph workflow (`llm -> tools -> finalize` with `MAX_TOOL_TURNS = 6`) and loop/duplicate-search guards.
- **Tool Suite (`AgentToolbox`):**
  - `search_catalogue` — Hybrid exact/alias/`pg_trgm`/semantic product matching
  - `search_knowledge` — Business Knowledge RAG with document citations
  - `check_inventory` — Live `on_hand`, `reserved`, `available`, and low-stock lookup
  - `list_product_categories` — Active catalogue categories
  - `lookup_customer` — Search active customers by name, phone, or email
  - `create_enquiry_and_match` — Idempotent enquiry logging with confirmed item matching
  - `draft_quotation_from_enquiry` — Drafts `PENDING_APPROVAL` quotations from `MATCHED` enquiries
  - `get_quotation_status` — Inspects quotation status, validity, and line items
- **Zero Hallucination on Pricing & Stock:** All unit prices, pre-tax discounts, GST rounding (nearest paisa in INR), stock checks, and quotation totals are computed deterministically by FastAPI and PostgreSQL.

### 2. Multi-Provider AI & Automatic Failover (`config.py`, `extraction.py`, `agent.py`)
- **Primary + Failover:** Supports **Gemini (`gemini-3.5-flash-lite`)** and **Groq (`llama-3.3-70b-versatile` / `llama-3.1-8b-instant`)**. When `VYNTRIX_AI_MODE=gemini` and `GROQ_API_KEY` is configured, Gemini failures automatically fail over to Groq for both structured extraction and LangGraph tool-calling.
- Also supports `VYNTRIX_AI_MODE=groq`, `openai` (`gpt-4.1-mini`), `ollama` (local inference), and `mock` (local demo/test only).

### 3. Dual-Layer RAG Architecture
- **Catalogue Retrieval (`retrieval.py`, `embeddings.py`):** Ranks exact names/SKUs, learned vernacular aliases, family matches, PostgreSQL `pg_trgm` trigram similarity, and semantic vector embeddings (`gemini-embedding-001` or Ollama via `pgvector` or cosine similarity fallback).
- **Business Knowledge Base RAG (`rag.py`):** Owners can upload, list, re-index, and remove **PDF, TXT, MD, and CSV** files (`policy`, `manual`, `catalogue_spec`, `faq`, `general`) in **Settings → Business Knowledge Base (RAG)**. Documents are chunked with overlap, embedded with `gemini-embedding-001`, searched via hybrid scoring (`0.72` semantic + `0.28` lexical), and rendered with **Knowledge Citations** inside **AI Studio**.

### 4. Multilingual Sarvam Voice Pipeline (`sarvam.py`)
- Supports Speech-to-Text (`saaras:v4`), Text-to-Speech (`bulbul:v4-flash` / `bulbul:v3`), translation, and language identification across prioritized Indian languages:
  - **English (`en-IN`)**, **Kannada (`kn-IN`)**, **Malayalam (`ml-IN`)**, **Hindi (`hi-IN`)**, **Tamil (`ta-IN`)**, **Telugu (`te-IN`)**, and **Marathi (`mr-IN`)**.
- Browser `MediaRecorder` capture with codec fallback, an editable voice transcript verification bar before sending, and on-demand audio playback.

### 5. Human-Safe Guardrails, Transactional Quoting & Security
- **Clarification Guardrails:** Automatically holds enquiries at `NEEDS_CLARIFICATION` when AI extraction omits dimensions/ratings, changes wording, detects unit mismatches, or finds ambiguous variants; owner resolutions can be saved as reusable product aliases.
- **Concurrency-Safe Approval:** Row-level locking (`SELECT ... FOR UPDATE` in stable order) and `Idempotency-Key` headers prevent double-reserving stock across concurrent approvals.
- **PDF Generation & Previews:** Generates ReportLab PDF quotations for approved quotes, plus watermarked `draft` and `rejected` previews.
- **Multi-Tenant Security:** Tenant-scoped PostgreSQL foreign keys, Argon2id password hashing, revocable JWT HttpOnly cookie sessions, login brute-force rate limiting, strict browser origin allowlist, and owner/staff RBAC.

### 6. State-Reactive 3D Frontend (`frontend/`)
- Built with **React 19**, **TypeScript**, **Vite**, **Tailwind CSS v4**, **TanStack Query**, **Framer Motion**, **GSAP**, and **Three.js (`@react-three/fiber`, `@react-three/drei`)**.
- Features a real-time 3D WebGL **AI Orb** that reacts to live assistant states (`idle`, `processing`, `responding`, `error`) with automatic WebGL and reduced-motion fallbacks, structured chat cards (inventory, enquiry summaries, quotation previews, approval prompts, RAG citations), and OpenAPI-generated TypeScript types.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS, TanStack Query, React Router, Framer Motion, GSAP, Three.js (`@react-three/fiber`), Recharts, Zod |
| **Backend** | FastAPI, Python 3.14, SQLAlchemy 2, Alembic, Pydantic v2, HTTPX, PyJWT, Argon2-CFFI, ReportLab, PyPDF |
| **AI & Voice** | LangGraph, Google Gemini (`gemini-3.5-flash-lite`, `gemini-embedding-001`), Groq (`llama-3.1-8b-instant` / `llama-3.3-70b-versatile`), OpenAI / Ollama (optional), Sarvam AI (`saaras:v4`, `bulbul:v4-flash` / `bulbul:v3`) |
| **Database** | PostgreSQL 16 (`pg_trgm` trigram index, optional `pgvector`, tenant-isolated schemas) |
| **Deployment** | Render (FastAPI Web Service + PostgreSQL 16 + Static Site) / Vercel (optional frontend proxy) |

---

## Run Locally (PowerShell)

Use Python 3.14, Node.js 24, npm, and PostgreSQL 16. Run these commands from the repository root:

```powershell
if (-not (Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
$vyntrixKey = py -c "import secrets; print(secrets.token_urlsafe(48))"
$vyntrixEnv = (Get-Content -LiteralPath .env) -replace '^VYNTRIX_JWT_SECRET=$', ('VYNTRIX_JWT_SECRET=' + $vyntrixKey)
[IO.File]::WriteAllLines((Resolve-Path -LiteralPath .env).Path, [string[]]$vyntrixEnv, [Text.UTF8Encoding]::new($false))
docker compose up -d postgres
py -m venv .venv
& ./.venv/Scripts/python.exe -m pip install -r backend/requirements-dev.txt
& ./.venv/Scripts/python.exe -m alembic -c backend/alembic.ini upgrade head
$env:PYTHONPATH = (Join-Path (Get-Location) "backend")
& ./.venv/Scripts/python.exe -m app.seed
& ./.venv/Scripts/python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload
```

In a second terminal, from the repository root:

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

| Address | Purpose |
|---|---|
| `http://127.0.0.1:5173` | Web workspace (Vite dev server + `/api` proxy) |
| `http://127.0.0.1:8000/docs` | Interactive FastAPI OpenAPI docs |
| `http://127.0.0.1:8000/api/v1/health` | API & PostgreSQL health check |

Use **Try Demo** on the landing page (when `VYNTRIX_DEMO_LOGIN=true` in demo/development mode) to explore the seeded *Suvarna Hardware & Electricals* workspace, or **Create a workspace** (`/register`) to register a new business.

---

## Environment Variables

See [`.env.example`](.env.example) and [`backend/.env.example`](backend/.env.example) for all options:

- **Database & Auth:** `DATABASE_URL`, `TEST_DATABASE_URL`, `VYNTRIX_JWT_SECRET` (32+ bytes), `VYNTRIX_ENVIRONMENT` (`demo` / `development` / `production`), `VYNTRIX_COOKIE_SECURE`, `VYNTRIX_ALLOWED_ORIGINS`
- **AI & Embeddings:** `VYNTRIX_AI_MODE` (`gemini` / `groq` / `openai` / `ollama` / `mock`), `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_EMBED_MODEL` (`gemini-embedding-001`), `GROQ_API_KEY`, `GROQ_MODEL`, `VYNTRIX_SEMANTIC_THRESHOLD`
- **Voice (Sarvam AI):** `SARVAM_API_KEY`, `SARVAM_STT_MODEL`, `SARVAM_TTS_MODEL`

---

## Walk Through the Workflow

1. Sign in via **Try Demo** (local) or register a workspace at `/register`.
2. Open **Settings** to inspect AI/Voice status, click **Rebuild catalogue index** for semantic product embeddings, and upload shop policies/manuals under **Business Knowledge Base (RAG)**.
3. Open **AI Studio** (`/chat`) and ask a combined product + policy question (or speak via **Voice**) to see verified inventory cards, **Knowledge Citations**, and structured enquiry/quotation actions.
4. Open **Enquiries** → review extracted items (`I need 20 bags of cement and 10 PVC pipes 15mm` vs ambiguous `Give me 10 pipes`) → resolve clarifications → draft a quotation.
5. Open **Quotations** → adjust quantities or discounts → **Approve quotation** → download the generated PDF and inspect stock movements in **Inventory**, customer tasks in **Follow-ups**, and events in **Activity log**.

---

## Tests & Verification

Create a separate PostgreSQL test database (`docker compose exec postgres createdb -U vyntrix vyntrix_test`) and set `TEST_DATABASE_URL` in `.env`, then run:

```powershell
& ./.venv/Scripts/python.exe -m pytest backend/tests -v -o pythonpath=backend
npm.cmd --prefix frontend run build
```

- **Backend suite (`backend/tests`):** `43 passed` covering extraction, multilingual matching, RAG chunking/indexing/citations, LangGraph tool loops, Groq failover, PostgreSQL trigrams, embeddings tenant isolation, Sarvam voice contracts, RBAC, and concurrency-safe quotation workflows.
- **Frontend build (`frontend`):** `tsc --noEmit && vite build` passes cleanly.

To regenerate OpenAPI TypeScript types after backend schema changes (with API running on `:8000`):

```powershell
npm.cmd --prefix frontend run types:api
```

---

## Documentation

- [Architecture & API Overview](docs/architecture.md)
- [PostgreSQL Schema Notes](docs/database.md)
- [Deployment Guide (Render & Vercel)](docs/deployment.md)
- [Frontend-Backend API Contract](FRONTEND_BACKEND_API_CONTRACT.md)

---

Built with care by **Team Quadcoders** at **Alva's Institute of Engineering and Technology**.
