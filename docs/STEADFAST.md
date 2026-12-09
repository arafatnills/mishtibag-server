# Steadfast Courier Integration Guide (`mishtibag-Server`)

## 1. Environment Variables (Names Only)

All variables are **optional** in `src/app/config/index.ts`. When credentials are unset, the backend boots cleanly and reports Steadfast as **"Not configured"**, keeping checkout and public storefront flows completely unaffected.

| Variable | Default | Purpose |
|---|---|---|
| `STEADFAST_BASE_URL` | `https://portal.packzy.com/api/v1` | Steadfast Packzy API v1 base URL |
| `STEADFAST_API_KEY` | _(empty)_ | Steadfast merchant `Api-Key` header |
| `STEADFAST_SECRET_KEY` | _(empty)_ | Steadfast merchant `Secret-Key` header |
| `STEADFAST_WEBHOOK_TOKEN` | _(empty)_ | Shared secret expected from Steadfast webhook calls |
| `STEADFAST_TIMEOUT_MS` | `15000` | Per-request timeout in ms (`2000..60000`) |

> **Never** print, commit, or place `STEADFAST_API_KEY`, `STEADFAST_SECRET_KEY`, or `STEADFAST_WEBHOOK_TOKEN` inside client env (`NEXT_PUBLIC_*`) or logs.

---

## 2. Parcel Booking & COD Amount Rules

Isolated in `src/app/module/courier/steadfast.mapper.ts` & `courier.sanitizers.ts`:

- **Invoice ID:** Always uses `order.orderNumber` (e.g. `MB-2026-000023`). Retrying after a 5xx or timeout with the same invoice prevents duplicate parcels on Steadfast.
- **Sanitization & Limits:** Strips control characters and replaces `{ } ; < > $` with spaces before sending:
  - `invoice`: max 100 chars
  - `recipient_name`: max 100 chars
  - `recipient_phone`: normalized digits-only `01XXXXXXXXX` (validated `^01[3-9]\d{8}$`, max 40 chars)
  - `recipient_address`: `"<address>, <thanaName>, <districtName>"`, max 490 chars
  - `note`: optional pre-order label + expected delivery window + customer `deliveryNote` + admin override note, max 480 chars
- **COD Amount (`cod_amount`):**
  - If `order.paymentStatus === "PAID"` (e.g., verified bKash): **`0`**
  - Otherwise (all `COD` orders, or bKash explicitly overridden by admin before verification): integer **`grandTotal`** (subtotal - discount + deliveryCharge)
- **Blocking Guards:**
  - Already booked (`consignmentId` set) or concurrent in-flight lock (`courierBookingLockUntil`): blocked (`409 Conflict`).
  - Terminal order states (`CANCELLED`, `DELIVERED`, `RETURNED`): blocked (`400 Bad Request`).
  - Unverified bKash (`PENDING_VERIFICATION`) / invalid payment (`FAILED`, `REFUNDED`): blocked unless admin explicitly checks `confirmUnverifiedPayment: true`.
- **On Booking Success:** Saves `consignmentId`, `trackingCode`, `courierStatus`, `courierBookedAt`, advances `orderStatus` to `SHIPPED` (only if currently `PENDING`, `CONFIRMED`, or `PROCESSING`), writes `OrderStatusHistory` and `CourierEvent`.

---

## 3. Status Mapping Table

Implemented in `mapSteadfastStatus` (`src/app/module/courier/steadfast.mapper.ts`). Transitions are strictly forward-only, never overwrite terminal `CANCELLED` / `DELIVERED` / `RETURNED`, and never revert a newer manual admin change (compared via `eventTime` vs `OrderStatusHistory.createdAt`):

| Steadfast Status | Mishtibag `orderStatus` | Payment / COD Action | Attention Flag | Public Customer Label |
|---|---|---|---|---|
| `pending` | Unchanged (stays `SHIPPED`) | — | No | Booked with Steadfast |
| `in_review` | Unchanged (stays `SHIPPED`) | — | No | On the way |
| `*_approval_pending` (delivered, partial, cancelled, unknown) | Unchanged (rider claim, unconfirmed) | **Never** settle COD here | No | Delivery update in progress |
| `delivered` | `DELIVERED` | If `COD`: auto-mark `PAID` | No | Delivered |
| `partial_delivered` / `partial_delivered_return_*` | `DELIVERED` | Keep unpaid (`admin review`) | **Yes** | Partially delivered |
| `cancelled` / `cancelled_return_*` | `RETURNED` | Keep unpaid | No | Returning / Returned to sender |
| `hold` | Unchanged | — | **Yes** | Shipment on hold |
| `exceptional` | Unchanged | — | **Yes** | Shipment under review |
| `unknown` | Unchanged | — | **Yes** | Delivery update in progress |

---

## 4. Webhook Setup & Adapter Guide

- **Endpoint URL:** `https://mishtibag-server.vercel.app/api/v1/webhooks/steadfast`
- **Authentication:** Sends `Authorization: Bearer <STEADFAST_WEBHOOK_TOKEN>` (also supports fallback header `X-Webhook-Token: <STEADFAST_WEBHOOK_TOKEN>`), verified in constant time (`crypto.timingSafeEqual`). If `STEADFAST_WEBHOOK_TOKEN` is unset, all webhook calls are rejected with `401`.
- **Adapting Payload Fields:** All webhook parsing lives in one isolated file:
  `src/app/module/courier/steadfast.webhook.adapter.ts` (`ADJUST TO STEADFAST WEBHOOK DOCS` comment). Update the key arrays inside `parseSteadfastWebhookPayload` once Steadfast provides the exact payload spec.
- **Safety Guarantees:** Unknown/unmatched/payout/return-list events are recorded in `courier_events` with `processingStatus = "IGNORED"` and answered `200 OK` so Steadfast does not retry indefinitely. Duplicate events are rejected idempotently via `CourierEvent.eventKey` SHA-256 unique index.
- **Telegram Alerts:** Only `hold`, `exceptional`, `partial_delivered`, and `cancelled` changes received via webhook trigger a one-line Telegram alert (when Telegram alerts are enabled). WhatsApp is never triggered by courier webhooks.

---

## 5. Circuit Breakers, Rate Limits & Fraud Check

- **401 Lockout Protection:** Steadfast locks accounts for 60 minutes after 10 failed auth attempts in 5 minutes. On any `401`, `SteadfastClient` **never retries** and opens an in-memory 10-minute circuit (`credentialsRejected: true`) surfaced as a red alert banner in Admin Settings and Order Details.
- **429 Backoff & 60s Cache:** Honors `Retry-After` (or 60s cooldown) with zero retry storms. Balance, payments, trackings (`/trackings_by_invoice`), and manual status refreshes respect a 60-second cache.
- **Retries:** Up to 2 retries with backoff apply **only** to network errors, timeouts, and `5xx` responses, always using the same `invoice`.
- **Customer Delivery Risk (`/fraud_check/score/{phone}`):** Cached per phone in `courier_fraud_cache` for 24 hours. **Advisory only** — never blocks an order automatically, and never triggers live requests per row on the orders list.

---

## 6. Safe Testing

- Steadfast provides **no sandbox**. Never call `POST /create_order`, `/bulk-order`, `/create_pickup_request`, or `/create_return_request` against production during tests.
- Run mocked + endpoint tests locally:
  ```bash
  npx tsx src/scripts/test-steadfast.ts
  ```
- Optional read-only live checks (`GET /ping`, `GET /get_balance`, `GET /police_stations`, `GET /parcel_states`, `GET /status_by_invoice/NONEXISTENT-TEST-0001`) stop immediately if `401` occurs.

---

## 7. Going Live & Rotating Keys

1. In the Steadfast merchant portal, create your API key named **`mishtibag-website`** and note the `Api-Key` and `Secret-Key`.
2. Generate a random webhook secret (e.g. `openssl rand -hex 32`).
3. Set variables on Vercel Production (`mishtibag-Server` project):
   ```bash
   printf '%s' 'YOUR_API_KEY' | vercel env add STEADFAST_API_KEY production
   printf '%s' 'YOUR_SECRET_KEY' | vercel env add STEADFAST_SECRET_KEY production
   printf '%s' 'YOUR_WEBHOOK_TOKEN' | vercel env add STEADFAST_WEBHOOK_TOKEN production
   ```
4. Redeploy `mishtibag-Server` with `vercel --prod`.
5. In the Steadfast portal webhook settings, set callback URL `https://mishtibag-server.vercel.app/api/v1/webhooks/steadfast` and the same `STEADFAST_WEBHOOK_TOKEN`.
6. Open **Admin → Settings → Steadfast Courier** to confirm status shows **Configured** and current balance loads, then test booking one real order.
7. **Rotating keys:** Update `STEADFAST_API_KEY` / `STEADFAST_SECRET_KEY` (and `STEADFAST_WEBHOOK_TOKEN` if rotating webhook auth) in Vercel env and run `vercel --prod` to clear any cold-instance state immediately.
