# VYNTRIX CHAT

Your business operations, intelligently connected.

VYNTRIX CHAT is a business operations workspace for small and medium-sized businesses. Each business manages its own customers, catalogue, inventory, enquiries, quotations, and follow-ups. A fictional hardware shop is available as an optional local demo.

## Run locally

Use Python 3.11 or later, Node.js 20.19+ or 22.12+, npm, and PostgreSQL 16. The database can run through Docker Compose, a native PostgreSQL installation, or a Supabase PostgreSQL connection. Run the commands below from the project root in PowerShell.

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
& ./.venv/Scripts/python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

Use your database connection string for `DATABASE_URL` in `.env` if PostgreSQL is already available. Existing installations should add `VYNTRIX_JWT_SECRET` if absent and upgrade to the latest migration. The seed is optional and safe to run again. To use Supabase, use a connection and role with migration access and `pg_trgm` support.

In another terminal, from the project root:

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

| Address | Purpose |
|---|---|
| `http://127.0.0.1:5173` | Owner workspace |
| `http://127.0.0.1:8000/docs` | Interactive FastAPI reference |
| `http://127.0.0.1:8000/api/v1/health` | Database readiness |

Use **Create a workspace** to register and sign in as an owner. Owners configure business details, manage inventory and staff, and approve quotations. Staff can work with customers, enquiries, draft quotations, and follow-ups. Set `VYNTRIX_DEMO_LOGIN=true` to make the separate fictional workspace available from the local landing page.

The app uses revocable JWT sessions in HttpOnly cookies. For a shared deployment, run with `VYNTRIX_ENVIRONMENT=production`, serve the same origin over HTTPS, and configure exact `VYNTRIX_ALLOWED_ORIGINS` if the UI is hosted separately. Public account registration is intended for the prototype. Email verification, password recovery, and login rate limiting are deployment gaps.

The fictional shop, catalogue, and enquiry examples live under `database/demo/`. The seed command runs only in demo, development, or test. Catalogue search, quotations, inventory, activity, and metrics read the resulting PostgreSQL records.

### Live enquiry analysis

Set `VYNTRIX_AI_MODE=openai`, `OPENAI_API_KEY`, and `OPENAI_MODEL` in the root `.env`, then restart the API. Live analysis sends enquiry text to the configured model and validates its structured response. Catalogue prices, inventory, and totals are handled by FastAPI and PostgreSQL.

For local inference, start Ollama with a structured-output-capable model, then set `VYNTRIX_AI_MODE=ollama`, `OLLAMA_URL`, and `OLLAMA_MODEL`. The same validation and catalogue matching apply. The workspace shows the extraction source on each enquiry.

The sample `.env` explicitly selects the labeled development mock for the fictional demo. If live analysis is unavailable, the owner can save an enquiry and add catalogue items manually. An analysis failure is recorded in the activity log.

### Catalogue retrieval

Names, SKUs, and aliases take precedence. PostgreSQL trigram scores rank spelling variations. Set `OLLAMA_EMBED_MODEL` to enable optional semantic suggestions, then use **Settings → Rebuild catalogue index**. Each batch saves its progress, and catalogue edits invalidate affected vectors. PostgreSQL stores vectors per business and uses cosine similarity with `pgvector` when installed. The local database can also compare the stored vectors without that extension. A semantic suggestion requires human review.

## Walk through the workflow

1. Open the local demo from the landing page. Select **New enquiry** and enter `I need 20 bags of cement and 10 PVC pipes 15mm.`
2. Review quantities, match sources, and available stock. Use `Give me 10 pipes.` in a second enquiry to see the clarification workflow.
3. Draft the first quotation. Change a quantity or add a discount, save the revision, then select **Approve quotation** and **Confirm approval**.
4. Download the PDF. Open Inventory, Follow-ups, and Activity log to inspect the stock movement, customer task, and audit events.
5. Open Meera Iyer’s seeded quotation to see approval blocked for 15 wall fans when stock is insufficient.

## Tests

Create an empty, separate PostgreSQL test database. For the Compose setup, run `docker compose exec postgres createdb -U vyntrix vyntrix_test`. Set `TEST_DATABASE_URL` in `.env` to `postgresql+psycopg://vyntrix:vyntrix@127.0.0.1:55432/vyntrix_test`. Each integration test applies the migration to an isolated schema on that database.

```powershell
& ./.venv/Scripts/python.exe -m pytest backend/tests -q -o pythonpath=backend
npm.cmd --prefix frontend run build
```

[Architecture and API notes](docs/architecture.md) · [Database schema](docs/database.md)

To refresh the generated TypeScript API types after a schema change, start the API and run `npm.cmd --prefix frontend run types:api`.
