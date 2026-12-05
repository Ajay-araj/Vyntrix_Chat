# FRONTEND_BACKEND_API_CONTRACT.md

- **Project:** VYNTRIX CHAT
- **Base URL:** `/api/v1` on the frontend origin, forwarded to FastAPI by Vite locally and by Vercel in deployment.
- **Authentication:** Revocable JWT stored in an HttpOnly session cookie (`credentials: 'include'`).
**Standard Error Envelope:**
```json
{
  "error": {
    "code": "string_error_code",
    "message": "Human-readable error message",
    "details": {}
  }
}
```
When an unauthenticated request returns `401` with `error.code === "authentication_required"`, the frontend clears session state and redirects to `/login`.

---

## 1. Authentication & User Profile (`src/api/auth.api.ts`)

| Endpoint | Method | Auth | Role | Request Body | Response | Frontend Page | Status |
|---|---|---|---|---|---|---|---|
| `/api/v1/auth/options` | `GET` | No | Public | — | `{ "demo_available": boolean, "customer_registration_available"?: boolean, "password_reset_available"?: boolean }` | Landing | Live |
| `/api/v1/auth/me` | `GET` | Yes | Any | — | `AccountView` (`id, name, email, role, business_id, phone?, permissions?`) | App bootstrap | Live |
| `/api/v1/auth/login` | `POST` | No | Public | `{ "email": string, "password": string }` | `AccountView` (sets HttpOnly cookie) | Login | Live |
| `/api/v1/auth/register` | `POST` | No | Public | `{ "name": string, "email": string, "password": string, "currency": string, "business": { "name": string, "business_type"?: string \| null } }` | `AccountView` | Business Registration | Live |
| `/api/v1/auth/demo` | `POST` | No | Public | — | `AccountView` | Landing Demo | Live |
| `/api/v1/auth/logout` | `POST` | Yes | Any | — | `204 No Content` | Topbar / Profile Menu | Live |
| `/api/v1/auth/register-customer` | `POST` | No | Public | `{ "name": string, "email": string, "phone"?: string \| null, "password": string }` | `201 AccountView` with `role: "customer"` and `business_id: null` | Customer Registration | Live |
| `/api/v1/auth/forgot-password` | `POST` | No | Public | `{ "email": string }` | `{ "message": string }` | Forgot Password | Proposed |
| `/api/v1/auth/reset-password` | `POST` | No | Public | `{ "token": string, "password": string }` | `{ "message": string }` | Reset Password | Proposed |
| `/api/v1/auth/profile` | `PATCH` | Yes | Any | `{ "name": string, "phone"?: string \| null }` | `AccountView` | User Profile | Live |

Customer signup starts a session using the same cookie as business signup. Customers can sign in, edit their profile, and use their private assistant. Business routes require an owner or staff account. Customer discovery and ordering are planned separately.

**Common Errors:** `401 authentication_required`, `403 business_account_required`, `409 email_unavailable`, `422 invalid_input`.

---

## 2. Dashboard & Audit (`src/api/dashboard.api.ts`)

| Endpoint | Method | Auth | Role | Request / Query | Response | Frontend Page | Status |
|---|---|---|---|---|---|---|---|
| `/api/v1/dashboard` | `GET` | Yes | Owner, Staff | — | `DashboardView` (totals, `low_stock[]`, `recent_activity[]`, `enquiry_statuses`, `quotation_statuses`, processing metrics) | Dashboard, Topbar Alerts | Live |
| `/api/v1/audit` | `GET` | Yes | Owner, Staff | `?limit=50&offset=0&action=...` | `AuditView[]` | Activity Log | Live |
| `/api/v1/audit/actions` | `GET` | Yes | Owner, Staff | — | `string[]` | Activity Log filter | Live |

---

## 3. Product Catalogue & Inventory (`src/api/products.api.ts`, `src/api/inventory.api.ts`)

| Endpoint | Method | Auth | Role | Request / Query | Response | Frontend Page | Status |
|---|---|---|---|---|---|---|---|
| `/api/v1/products` | `GET` | Yes | Owner, Staff | `?search=&category=&low=true&active=true` | `ProductView[]` | Catalogue, Inventory, Enquiries | Live |
| `/api/v1/inventory/summary` | `GET` | Yes | Owner, Staff | — | Workspace product, reservation, low-stock, and out-of-stock counts | Inventory | Live |
| `/api/v1/products/{id}` | `GET` | Yes | Owner, Staff | — | `ProductView` | Catalogue Detail, Inventory Detail | Live |
| `/api/v1/products/categories` | `GET` | Yes | Owner, Staff | — | `string[]` | Catalogue filter | Live |
| `/api/v1/products` | `POST` | Yes | Owner | `ProductCreate` | `ProductView` | Catalogue Add Modal | Live |
| `/api/v1/products/{id}` | `PUT` | Yes | Owner | `ProductEdit` | `ProductView` | Catalogue Edit Modal | Live |
| `/api/v1/products/{id}` | `DELETE` | Yes | Owner | — | `204 No Content` | Catalogue Delete Confirm | Proposed |
| `/api/v1/products/{id}/image` | `POST` | Yes | Owner | `multipart/form-data` (`image`) | `{ "image_url": string }` | Catalogue Detail | Proposed |
| `/api/v1/products/{id}/aliases` | `POST` | Yes | Owner | `{ "text": string }` | `AliasView` | Catalogue Detail | Live |
| `/api/v1/products/{id}/aliases/{alias_id}` | `DELETE` | Yes | Owner | — | `204 No Content` | Catalogue Detail | Live |
| `/api/v1/products/embeddings` | `GET` | Yes | Owner | — | `EmbeddingStatus` | Settings | Live |
| `/api/v1/products/embeddings/rebuild` | `POST` | Yes | Owner | — | `EmbeddingStatus` | Settings | Live |
| `/api/v1/products/{id}/stock` | `PATCH` | Yes | Owner | `{ "on_hand": number, "note": string }` | `ProductView` | Inventory Detail | Live |
| `/api/v1/products/{id}/stock-history` | `GET` | Yes | Owner, Staff | — | `InventoryEvent[]` | Inventory Detail | Live |

**Common Errors:** `403 owner_required`, `409 stock_below_reserved`, `409 duplicate_sku`.

---

## 4. Customers (`src/api/customers.api.ts`)

| Endpoint | Method | Auth | Role | Request / Query | Response | Frontend Page | Status |
|---|---|---|---|---|---|---|---|
| `/api/v1/customers` | `GET` | Yes | Owner, Staff | `?search=&active=true` | `CustomerView[]` | Customers, Enquiries | Live |
| `/api/v1/customers/{id}` | `GET` | Yes | Owner, Staff | — | `CustomerView` | Customer Detail | Live |
| `/api/v1/customers` | `POST` | Yes | Owner, Staff | `CustomerInput` | `CustomerView` | Customers | Live |
| `/api/v1/customers/{id}` | `PUT` | Yes | Owner, Staff | `CustomerInput` | `CustomerView` | Customers | Live |
| `/api/v1/customers/{id}` | `DELETE` | Yes | Owner | — | `CustomerView` (`active: false`) | Customers | Live |

---

## 5. Enquiries & Quotations (`src/api/enquiries.api.ts`, `src/api/quotations.api.ts`)

| Endpoint | Method | Auth | Role | Request Body / Headers | Response | Frontend Page | Status |
|---|---|---|---|---|---|---|---|
| `/api/v1/enquiries` | `GET` | Yes | Owner, Staff | — | `EnquiryView[]` | Enquiries, Dashboard | Live |
| `/api/v1/enquiries/{id}` | `GET` | Yes | Owner, Staff | — | `EnquiryView` | Enquiry Detail | Live |
| `/api/v1/enquiries` | `POST` | Yes | Owner, Staff | `EnquiryCreate` | `EnquiryView` | New Enquiry | Live |
| `/api/v1/enquiries/{id}/process` | `POST` | Yes | Owner, Staff | `{ "message"?: string }` | `EnquiryView` | Enquiry Detail | Live |
| `/api/v1/enquiries/{id}/items` | `POST` | Yes | Owner, Staff | `{ "product_id": number, "quantity": number }` | `EnquiryView` | Enquiry Detail | Live |
| `/api/v1/enquiries/{id}/items/{item_id}` | `PATCH` | Yes | Owner, Staff | `{ "product_id": number, "quantity": number, "remember_alias": boolean }` | `EnquiryView` | Enquiry Detail | Live |
| `/api/v1/enquiries/{id}/items/{item_id}` | `DELETE` | Yes | Owner, Staff | — | `204` / `EnquiryView` | Enquiry Detail | Live |
| `/api/v1/enquiries/{id}/quotation` | `POST` | Yes | Owner, Staff | — | `QuoteView` | Enquiry Detail | Live |
| `/api/v1/quotations` | `GET` | Yes | Owner, Staff | — | `QuoteView[]` | Quotations | Live |
| `/api/v1/quotations/{id}` | `GET` | Yes | Owner, Staff | — | `QuoteView` | Quotation Detail | Live |
| `/api/v1/quotations/{id}` | `PUT` | Yes | Owner, Staff | `QuoteEdit` (`version, discount_percent, items[]`) | `QuoteView` | Quotation Editor | Live |
| `/api/v1/quotations/{id}/approve` | `POST` | Yes | Owner | `{ "version": number }` + `Idempotency-Key` header | `QuoteView` | Quotation Approval | Live |
| `/api/v1/quotations/{id}/reject` | `POST` | Yes | Owner | `{ "version": number }` | `QuoteView` | Quotation Rejection | Live |
| `/api/v1/quotations/{id}/pdf` | `GET` | Yes | Owner, Staff | Optional `version` query parameter. Set `preview=draft` or `preview=rejected` for a marked copy. | `application/pdf` attachment | Quotations | Live |
| `/api/v1/quotations/{id}/accept` | `POST` | Yes | Customer | `{ "version": number }` | `QuoteView` | Customer Quotations | Proposed |
| `/api/v1/quotations/{id}/request-changes` | `POST` | Yes | Customer | `{ "note": string }` | `QuoteView` | Customer Quotations | Proposed |

**Availability Conflict (`409`):** Returns `error.details.items` listing `{ sku, name, available, required, active }` so the UI shows exact stock shortages without guessing.

---

## 6. Follow-ups & Settings (`src/api/followups.api.ts`, `src/api/settings.api.ts`)

| Endpoint | Method | Auth | Role | Request Body | Response | Frontend Page | Status |
|---|---|---|---|---|---|---|---|
| `/api/v1/follow-ups` | `GET` | Yes | Owner, Staff | — | `FollowUpView[]` | Follow-ups, Dashboard | Live |
| `/api/v1/follow-ups` | `POST` | Yes | Owner, Staff | `FollowUpCreate` | `FollowUpView` | Follow-ups | Live |
| `/api/v1/follow-ups/{id}` | `GET` | Yes | Owner, Staff | — | `FollowUpView` | Follow-ups, Activity Log | Live |
| `/api/v1/follow-ups/{id}` | `PATCH` | Yes | Owner, Staff | `FollowUpEdit`, including an optional `due_date` | `FollowUpView` | Follow-ups | Live |
| `/api/v1/follow-ups/{id}/preview` | `GET` | Yes | Owner, Staff | — | `{ "simulated": true, "message": string }` | Follow-ups | Live |
| `/api/v1/business` | `GET` | Yes | Owner, Staff | — | `BusinessView` | AppShell, Settings | Live |
| `/api/v1/business` | `PUT` | Yes | Owner | `BusinessUpdate` (plus optional `gst_number`) | `BusinessView` | Settings | Live |
| `/api/v1/business/staff` | `GET` | Yes | Owner | — | `AccountView[]` | Settings | Live |
| `/api/v1/business/staff` | `POST` | Yes | Owner | `StaffCreate` | `AccountView` | Settings | Live |
| `/api/v1/health` | `GET` | No | Public | — | `{ "status": string, "database"?: string, "voice_provider"?: string }` | Settings | Live |

---

## 7. AI Chat & Sarvam Voice (`src/api/chat.api.ts`)

| Endpoint | Method | Auth | Role | Request Body | Response | Frontend Page | Status |
|---|---|---|---|---|---|---|---|
| `/api/v1/chat/threads` | `GET` | Yes | Owner, Staff | — | `ChatThread[]` without messages | AI Workspace | Live |
| `/api/v1/chat/threads/{thread_id}` | `GET` | Yes | Owner, Staff | — | `ChatThread` with messages | AI Workspace | Live |
| `/api/v1/chat/threads` | `POST` | Yes | Owner, Staff | `{ "title"?: string }` | `ChatThread` | AI Workspace | Live |
| `/api/v1/chat/threads/{thread_id}` | `DELETE` | Yes | Owner, Staff | — | `204 No Content` | AI Workspace | Live |
| `/api/v1/chat/messages` | `POST` | Yes | Owner, Staff | `{ "thread_id"?: string \| null, "message": string, "language"?: string, "raw_transcript"?: string }` | `{ "thread_id": string, "message": ChatMessage, "assistant_message": ChatMessage }` | AI Workspace | Live |
| `/api/v1/voice/transcribe` | `POST` | Yes | Owner, Staff | `multipart/form-data` (`audio`: Blob, `language`: string) | `{ "transcript": string, "language": string, "confidence": number \| null }` | AI Workspace (Sarvam STT) | Live |
| `/api/v1/voice/synthesize` | `POST` | Yes | Owner, Staff | `{ "text": string, "language": string }` | `{ "audio_url": string }` | AI Workspace (Sarvam TTS) | Live |

Threads are private to the signed-in workspace user. List requests accept `limit` and `offset` and return an `X-Total-Count` header. The detail endpoint returns saved messages and recorded inventory matches. Voice synthesis returns a playable audio data URL.

---

## 8. Customer Discovery & Razorpay Payments (`src/api/customerPortal.api.ts`, `src/api/payments.api.ts`)

The customer assistant uses `/api/v1/customer/chat/threads`, `/api/v1/customer/chat/messages`, and `/api/v1/customer/voice/{transcribe,synthesize}`. These use the chat and voice payloads above and require a customer account. Customer threads belong to individual accounts. The assistant helps with account questions and drafts requests without access to a business catalogue or quotation records.

| Endpoint | Method | Auth | Role | Request / Query | Response | Frontend Page | Status |
|---|---|---|---|---|---|---|---|
| `/api/v1/customer/search` | `GET` | Yes | Customer | `?q=...&location=...` | `{ "query": string, "interpreted_items": [], "products": [], "shops": ShopRecommendation[] }` | Customer Search | Proposed |
| `/api/v1/customer/shops` | `GET` | Yes | Customer | `?q=...` | `ShopRecommendation[]` | Nearby Shops | Proposed |
| `/api/v1/customer/enquiries` | `GET` | Yes | Customer | — | `EnquiryView[]` | My Enquiries | Proposed |
| `/api/v1/customer/enquiries` | `POST` | Yes | Customer | `{ "business_id"?: number \| null, "message": string, "language"?: string }` | `EnquiryView` | My Enquiries, Shop Card | Proposed |
| `/api/v1/customer/quotations` | `GET` | Yes | Customer | — | `QuoteView[]` | My Quotations | Proposed |
| `/api/v1/customer/orders` | `GET` | Yes | Customer | — | `CustomerOrder[]` | My Orders | Proposed |
| `/api/v1/payments/quotations/{id}` | `GET` | Yes | Owner, Staff, Customer | — | `PaymentRecord` (`status, amount, currency, refund_status?, message?`) | Quotations, PaymentPanel | Proposed |
| `/api/v1/payments/razorpay/order` | `POST` | Yes | Customer | `{ "quotation_id": number }` | `{ "payment_id": string, "razorpay_order_id": string, "razorpay_key_id": string, "amount_paise": number, "currency": string, "status": PaymentStatus }` | PaymentPanel | Proposed |
| `/api/v1/payments/razorpay/verify` | `POST` | Yes | Customer | `{ "quotation_id": number, "razorpay_order_id": string, "razorpay_payment_id": string, "razorpay_signature": string }` | `PaymentRecord` | PaymentPanel | Proposed |
| `/api/v1/payments/razorpay/cancel` | `POST` | Yes | Customer | `{ "quotation_id": number, "razorpay_order_id": string }` | `PaymentRecord` | PaymentPanel | Proposed |
