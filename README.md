# Prowider — Lead Generation & Automatic Distribution System

A full-stack lead generation and automated distribution platform built with **Next.js (App Router)**, **TypeScript**, **PostgreSQL**, and **Prisma ORM**.

---

## Live Architecture & Pages

| Route | Purpose |
| --- | --- |
| `/` | Architecture overview, allocation rules matrix, and quick navigation |
| `/request-service` | Public customer enquiry form with validation & DB-level duplicate blocking |
| `/dashboard` | Common live testing dashboard showing all 8 providers, quotas, search, filter, pagination, and zero-refresh SSE updates |
| `/test-tools` | Protected testing console (`TEST_TOOLS_SECRET`) for concurrency tests, payment webhooks, provider toggles, and retry queues |

---

## Tech Stack

- **Frontend:** Next.js 15 (React 19), TypeScript, Tailwind CSS, Lucide Icons
- **Backend:** Next.js App Router API routes (`nodejs` runtime)
- **Database:** PostgreSQL 16+ (Prisma ORM + row-level `FOR UPDATE` locking + `CHECK` constraints)
- **Real-Time Updates:** Server-Sent Events (`/api/events`) backed by an in-process `EventEmitter` + PostgreSQL `system_events` cursor polling (works locally and across serverless instances)
- **Security:** HMAC-SHA256 webhook verification with `crypto.timingSafeEqual`, signed `httpOnly` session cookie for `/test-tools`

---

## Local Setup Instructions

### 1. Prerequisites
- Node.js `>= 20`
- PostgreSQL `>= 15` (via Docker Compose, local install, Neon, or Supabase)

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

Fill in:
```env
DATABASE_URL="postgresql://prowider:prowider_dev@localhost:5432/prowider?schema=public"
DIRECT_URL="postgresql://prowider:prowider_dev@localhost:5432/prowider?schema=public"
WEBHOOK_SECRET="replace-with-a-strong-random-32-byte-secret"
TEST_TOOLS_SECRET="prowider-admin-2026"
SESSION_SECRET="replace-with-another-strong-random-32-byte-secret"
SIMULATE_EMAIL_FAILURE="false"
NEXT_PUBLIC_APP_URL="http://localhost:3000"
```

### 4. Start PostgreSQL (Optional via Docker)
```bash
docker compose up -d
```

### 5. Push Schema, Apply CHECK Constraints & Seed Initial Data
```bash
npm run db:generate
npm run db:push
npm run db:constraints
npm run db:seed
```

The seed script is **idempotent** (re-running never resets used quotas or rotation cursors) and creates:
- **3 Services:** `Service 1`, `Service 2`, `Service 3`
- **8 Providers:** `Provider 1` – `Provider 8` (each with monthly quota `10`)
- **Service Mappings:**
  - Providers 1–4: `Service 1` and `Service 3`
  - Providers 5–8: `Service 2` and `Service 3`
- **Persistent Allocation Rules:**
  - `Service 1`: Mandatory `Provider 1`, rotating pool `[P2, P3, P4]` (pick 2)
  - `Service 2`: Mandatory `Provider 5`, rotating pool `[P6, P7, P8]` (pick 2)
  - `Service 3`: Mandatory `Provider 1 & Provider 4`, rotating pool `[P2, P3, P5, P6, P7, P8]` (pick 1)

### 6. Run the Application
```bash
npm run dev
```
Open:
- http://localhost:3000/request-service
- http://localhost:3000/dashboard
- http://localhost:3000/test-tools (unlock with `TEST_TOOLS_SECRET`)

### 7. Run Unit Tests & Build Check
```bash
npm test
npm run typecheck
npm run build
```

---

## Deployment Guide (Vercel + Neon PostgreSQL)

1. Create a free PostgreSQL database on **Neon** (or **Supabase** / **Render**).
2. Copy both the pooled `DATABASE_URL` and non-pooled `DIRECT_URL`.
3. Push schema and seed against your production database:
   ```bash
   DATABASE_URL="<prod-pooled-url>" DIRECT_URL="<prod-direct-url>" npm run db:push
   DATABASE_URL="<prod-pooled-url>" DIRECT_URL="<prod-direct-url>" npm run db:constraints
   DATABASE_URL="<prod-pooled-url>" DIRECT_URL="<prod-direct-url>" npm run db:seed
   ```
4. Push this repository to GitHub and import it into **Vercel**.
5. Set the environment variables in Vercel Project Settings:
   - `DATABASE_URL`
   - `DIRECT_URL`
   - `WEBHOOK_SECRET` (strong random secret)
   - `TEST_TOOLS_SECRET` (passcode to share with evaluators)
   - `SESSION_SECRET` (strong random secret)
   - `NEXT_PUBLIC_APP_URL` (your deployed Vercel URL)
6. Deploy — `npm run build` automatically runs `prisma generate && next build`.

---

## API Documentation

### Public Endpoints

#### `GET /api/health`
Verifies PostgreSQL connectivity and returns entity counts.

#### `GET /api/services`
Returns the 3 configured services and their persistent allocation rules.

#### `POST /api/leads`
Submits a customer enquiry and atomically distributes it to 3 providers.
```json
{
  "customerName": "Rahul Deshmukh",
  "mobile": "9999999999",
  "city": "Bengaluru",
  "serviceCode": "SERVICE_1",
  "description": "Need 2BHK home relocation within city next weekend."
}
```
- `201 Created`: Lead saved and either `DISTRIBUTED` (with 3 assigned providers) or `PENDING_ALLOCATION` (with exact `pendingReason`).
- `409 Conflict`: Duplicate `(mobile, serviceId)` blocked by PostgreSQL unique constraint `unique_mobile_service`.
- `400 Bad Request`: Validation error with `fieldErrors`.

#### `GET /api/dashboard?search=&service=ALL&page=1&pageSize=5`
Returns all 8 providers with monthly quota, cycle used quota, remaining quota, total leads received, services offered, filtered/paginated leads, summary stats, and persistent rotation cursors.

#### `GET /api/events`
Server-Sent Events stream emitting `connected` and `update` frames whenever leads, provider statuses, subscriptions, or notifications change.

#### `POST /api/subscribe`
Creates a `PENDING` subscription and `PENDING` payment record. **Does not** activate the subscription or reset quota.
```json
{
  "providerCode": "PROVIDER_1",
  "planName": "Monthly Pro Quota (10 Leads)",
  "amountInPaise": 99900
}
```

#### `POST /api/webhook/payment-success`
Simulates a payment gateway webhook callback.
- Required header: `x-webhook-signature: <hex HMAC-SHA256 of raw request body using WEBHOOK_SECRET>`
- Payload:
```json
{
  "eventId": "evt_unique_123",
  "eventType": "payment.succeeded",
  "orderReference": "ord_provider_1_abc123",
  "gatewayPaymentId": "pay_gw_456",
  "amountInPaise": 99900,
  "currency": "INR"
}
```
- `200 OK` (`PROCESSED`): Activates subscription and resets `usedQuota = 0` (remaining `10`).
- `200 OK` (`DUPLICATE`): Duplicate `eventId` ignored safely; quota NOT reset again.
- `200 OK` (`FAILED_PAYMENT`): Marks payment & subscription `FAILED`; quota unchanged.
- `401 Unauthorized` (`REJECTED_SIGNATURE`): Missing or invalid signature logged and rejected.

### Protected Test Tools Endpoints
Require either a valid `prowider_test_session` `httpOnly` cookie (obtained via `POST /api/test-tools/auth`) or the header `x-test-tools-secret: <TEST_TOOLS_SECRET>`:
- `POST /api/test-tools/auth` — Unlock console
- `DELETE /api/test-tools/auth` — Lock console
- `GET /api/test-tools/overview` — Quotas, rotation cursors, pending leads, failed notifications, payments, and webhook event audit log
- `POST /api/test-tools/generate-leads` — Fire 1, 10, or 20 simultaneous enquiries via `Promise.all`
- `POST /api/test-tools/simulate-webhook` — Server-side signed simulation (`SUCCESS`, `FAILED`, `DUPLICATE`, `INVALID_SIGNATURE`)
- `POST /api/test-tools/toggle-provider` — Toggle provider active/inactive
- `POST /api/test-tools/retry-notifications` — Retry failed email notifications without duplicating assignments
- `POST /api/test-tools/retry-pending-leads` — Retry pending lead allocations atomically

---

## Database Design

Key tables in PostgreSQL (`prisma/schema.prisma`):
- **`services` / `providers` / `provider_services`**: Core catalog and many-to-many service capabilities.
- **`allocation_rules`**: Stores `mandatoryProviderCodes[]`, `rotatingProviderCodes[]`, `requiredTotal` (3), and persistent `rotationCursor` per service. Survives restarts.
- **`leads`**: Enforces `@@unique([mobile, serviceId])` (`unique_mobile_service`) so duplicates are impossible even under simultaneous requests.
- **`lead_assignments`**: Enforces `@@unique([leadId, providerId])` (`unique_lead_provider`) so no provider receives the same lead twice.
- **`notification_logs`**: 1:1 unique link to `lead_assignment_id` so retrying failed email deliveries updates the existing log and never creates duplicate assignments.
- **`subscriptions` / `payments`**: Tracks pending/active/failed subscriptions and `quotaResetApplied` boolean guard.
- **`payment_events`**: Complete audit trail. `idempotencyKey` (`UNIQUE`) is populated only on the first accepted processing of a valid signed `eventId`; duplicate deliveries still insert an audit row with `idempotencyKey = NULL` and `processingStatus = DUPLICATE`.
- **`system_events`**: Monotonic `BIGSERIAL` event feed backing cross-instance SSE updates.
- **SQL `CHECK` Constraints** (`prisma/apply-constraints.ts`):
  - `usedQuota >= 0 AND usedQuota <= monthlyQuota`
  - `monthlyQuota > 0`
  - `rotationCursor >= 0`

---

## Lead Distribution & Concurrency Control

Inside `createAndDistributeLead()` (`src/lib/lead-service.ts`):
1. Opens a PostgreSQL transaction (`READ COMMITTED`).
2. Locks the service's `allocation_rules` row with `SELECT ... FOR UPDATE`, serializing rotation cursor updates per service.
3. Collects all candidate provider codes for the service and locks them in **strictly ascending `code` order** (`PROVIDER_1` .. `PROVIDER_8`) via `SELECT ... ORDER BY code ASC FOR UPDATE`. Because every transaction acquires provider locks in the same global order and only locks its own service's rule row, **deadlocks are mathematically prevented** across overlapping Service 1/2/3 requests.
4. Inserts the lead — if a concurrent duplicate `(mobile, serviceId)` races in, PostgreSQL throws `23505` (`P2002`), immediately rolling back before any quota or cursor changes.
5. Validates mandatory providers strictly. If any mandatory provider is inactive or quota-exhausted (or fewer than 3 unique eligible providers exist), the lead is saved as `PENDING_ALLOCATION` with `pendingReason` — **zero partial allocations and zero quota consumption**.
6. If 3 eligible providers are found, executes conditional atomic updates:
   ```sql
   UPDATE "providers"
   SET "usedQuota" = "usedQuota" + 1
   WHERE id = $1 AND "isActive" = true AND "usedQuota" < "monthlyQuota";
   ```
   Asserts `affectedRows === 1`, creates 3 `lead_assignments` + 3 `notification_logs`, advances `rotationCursor`, and marks the lead `DISTRIBUTED`.
7. After commit, dispatches notifications. Email failure updates `notification_logs` to `FAILED` with attempt count and error text — the lead and its 3 assignments remain completely intact.

---

## Webhook Security & Duplicate Prevention

1. **No Frontend Activation:** `/api/subscribe` only creates `PENDING` records. Subscriptions activate exclusively via verified webhook callbacks.
2. **Constant-Time HMAC Verification:** `/api/webhook/payment-success` reads the raw request body via `req.text()`, computes HMAC-SHA256 using server-only `WEBHOOK_SECRET`, and compares with `crypto.timingSafeEqual`. Invalid/missing signatures return `401` and log `REJECTED_SIGNATURE`.
3. **Database Idempotency:** `payment_events.idempotencyKey` (`UNIQUE`) blocks replayed or simultaneous duplicate `eventId` deliveries inside the transaction.
4. **Double-Layer Quota Guard:** Even if a brand-new `eventId` arrives referencing an already-settled payment, the atomic conditional update `WHERE id = $1 AND "quotaResetApplied" = false` prevents resetting the provider's quota a second time.
5. **Protected Testing Surface:** `/test-tools` and all `/api/test-tools/*` endpoints enforce `TEST_TOOLS_SECRET` via header or signed `httpOnly` cookie. `WEBHOOK_SECRET` is never exposed to the browser.

---

## Error Handling & Recovery

- **Email Notification Failures:** Logged per assignment in `notification_logs` with `status = FAILED`, `attempts`, `lastError`, and `lastAttemptAt`. Clicking **Retry All** in `/test-tools` (or calling `POST /api/test-tools/retry-notifications`) retries only failed/pending logs and never creates duplicate lead assignments.
- **Pending Lead Allocations:** When mandatory or rotating capacity is unavailable, leads stay in `PENDING_ALLOCATION` with the exact reason recorded. Once the provider is reactivated or their quota is reset via subscription payment webhook, **Retry All** (`POST /api/test-tools/retry-pending-leads`) allocates those leads atomically.
