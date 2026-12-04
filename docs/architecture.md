# Architecture and API

The React workspace uses versioned FastAPI routes through Vite’s local proxy. Pydantic validates request bodies and SQLAlchemy maps the PostgreSQL ledger. Alembic creates the schema and the seed passes fictional records through the same services used by the API.

## Authentication and tenant isolation

Registration creates a business and its owner in one transaction. Argon2id protects passwords. A signed JWT identifies a revocable session, and each request resolves the active account and business from PostgreSQL. Logout deletes that session. The API uses the session’s business for record lookup and checks owner permission before changing business policies, managing inventory, or deciding on a quotation.

The frontend uses same-origin HttpOnly cookies through Vite’s local proxy. Private responses are marked `no-store`. Origin checks protect state-changing browser requests. API request logs include a request ID, route, status, and elapsed time. Audit events record the business action and actor.

## Workflow

1. Store the original enquiry. An owner-reviewed transcription or correction can be analysed separately.
2. In live mode, OpenAI or Ollama extracts products, quantities, and units as structured data. Tenant-scoped lookup ranks exact names, SKUs, aliases, trigram scores, and optional catalogue embeddings. Fuzzy and semantic matches, conflicting units, and ambiguous variants require review. The local mock is labeled. During an outage, users can add catalogue items manually.
3. Build quotation lines from current catalogue rates. Store currency, rates, and tax for the reviewed revision. Catalogue changes apply to new drafts and saved revisions. Approval and PDF download use the reviewed snapshot. Apply discounts before taxes and round each discount and tax to the nearest paisa in the INR demo.
4. On approval, lock the quotation and the affected products in a stable order. Check the reviewed version, current stock, and product availability. Commit the quote decision, stock reservations, stock ledger entries, audit events, and follow-up in one transaction.
5. Generate the PDF from the approved snapshot after commit. Retry rendering independently of approval. Revising an approved quote releases active reservations, cancels its pending follow-up, and requires a fresh review.

The audit log records actor and timestamp. The dashboard counts current records. Its processing duration covers extraction and matching for live enquiries with approved quotations. Its time-saved estimate compares those durations to a configurable demonstration baseline and omits seeded durations.

## API

See `/docs` for the complete API contract. Product, customer, and quote IDs come from the database. Mutations accept the fields their schemas declare. In particular, quotation edits accept catalogue product IDs, quantities, a review version, and a permitted discount.

| Path under `/api/v1` | Operations |
|---|---|
| `/auth/register`, `/auth/login`, `/auth/logout`, `/auth/me` | Register a business owner, start or revoke a session, and read the account profile |
| `/business`, `/business/staff`, `/health`, `/dashboard` | Business settings, owner-managed staff, readiness, and metrics |
| `/customers` and `/customers/{id}` | Create, search, view, update, and deactivate contacts |
| `/enquiries` | Create an enquiry and list the inbox |
| `/enquiries/{id}/process` | Analyse or retry an enquiry |
| `/enquiries/{id}/items` | Add a catalogue item and quantity manually |
| `/enquiries/{id}/items/{item_id}` | Confirm or correct a product and quantity, or remove a misread line |
| `/enquiries/{id}/quotation` | Draft the quotation |
| `/products` and `/products/{id}` | Search, filter, inspect, add, and edit products |
| `/products/{id}/aliases` | Manage catalogue aliases |
| `/products/match`, `/products/embeddings`, `/products/embeddings/rebuild` | Match a phrase, inspect index coverage, and rebuild tenant embeddings |
| `/products/{id}/stock` and `/products/{id}/stock-history` | Adjust physical stock and inspect stock movements |
| `/quotations/{id}` | Read or revise a quotation |
| `/quotations/{id}/approve` and `/quotations/{id}/reject` | Decide on a reviewed revision. Approval accepts an `Idempotency-Key` header. |
| `/quotations/{id}/pdf` | Retrieve or retry the approved PDF |
| `/follow-ups` and `/follow-ups/{id}/preview` | Create and track customer follow-ups and view simulated messages |
| `/audit` and `/audit/actions` | Review recorded business events and their filter options |

Errors use an `error` object containing `code`, `message`, and optional `details`. An availability conflict lists the affected stock lines and leaves the quote pending for owner review.
