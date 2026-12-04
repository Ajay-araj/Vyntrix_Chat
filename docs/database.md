# PostgreSQL schema

Alembic `0001` creates the business ledger, `0002` adds accounts, customer profiles, and tenant constraints, and `0003` adds the catalogue embedding table and enables `pg_trgm`. The second migration backfills customer references for existing follow-ups and recipient snapshots for existing quotes.

| Records | Relationships and guarantees |
|---|---|
| Businesses, users, sessions | An owner or staff account belongs to one business. Emails are unique. A partial unique index permits one owner and multiple staff per business. Session records belong to one account and expire independently. |
| Customers, enquiries, enquiry items | Compound foreign keys keep the enquiry and its customer in the same business. Items belong to their parent enquiry and retain the requested wording and match evidence. Deactivating a contact preserves its history. |
| Products, aliases, embeddings | Product SKUs are unique per business. Aliases inherit the product’s scope. Embeddings are linked by a compound business and product key and carry a model, a content hash, and a numeric vector. |
| Quotations and quotation items | A quotation belongs to an enquiry in the same business. It snapshots the recipient, currency, and line rates. Amounts use PostgreSQL numeric types and round on the server. |
| Stock reservations and inventory transactions | Reservation uniqueness covers quotation revision and product. A partial index allows one active reservation per quote and product. Approval locks inventory rows and writes reservation and movement records in one transaction. |
| Follow-ups and audit events | Follow-ups reference a customer within their own business and can also reference a quotation. Audit events link to the business and identify the actor when the action was interactive. |

The request’s authenticated account supplies the business scope. Relationships also use tenant-aware foreign keys where a customer, enquiry, quotation, or embedding is attached. Detail and mutation routes return a missing-record response for IDs outside the authenticated business.

Embeddings use PostgreSQL real arrays for portability. When the database has `vector` installed, ranking uses the extension’s cosine distance operator over vectors from the active business and model. On databases with `pg_trgm` alone, semantic ranking uses the same persisted vectors and cosine similarity in the service.
