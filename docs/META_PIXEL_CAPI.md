# Meta (Facebook) Pixel & Conversions API (CAPI)

Mishtibag tracks storefront events in the browser (Meta Pixel `fbevents.js`) and mirrors key conversion events from the server (`POST /events` via Meta Conversions API) with **event deduplication** and **cookie consent**.

---

## 1. Environment Variables (Names Only)

### Server (`mishtibag-Server`)
| Variable | Required | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `META_PIXEL_ID` | Yes | `""` | Meta Pixel / Dataset ID (`1406304994914403`). |
| `META_CAPI_ACCESS_TOKEN` | Yes | `""` | Meta Conversions API Bearer token (never commit, log, or expose to client). |
| `META_TEST_EVENT_CODE` | No | `""` | When set, adds `test_event_code` so server events appear in **Test Events** only. Remove to go live. |
| `META_API_VERSION` | No | `v25.0` | Meta Graph API version. |

### Client (`mishtibag-Client`)
| Variable | Required | Purpose |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_META_PIXEL_ID` | Yes | Public Meta Pixel ID baked into the static export at build time. |

---

## 2. Events & Parameters

All monetary values use `"BDT"`. Never fires on `/admin*` routes and never fires before the user accepts cookie consent.

| Event | Where It Fires | Browser / Server | Key `custom_data` Parameters |
| :--- | :--- | :--- | :--- |
| `PageView` | Every storefront route & route change (`MetaPixelTracker`) | Browser only | Standard URL & referrer |
| `ViewContent` | Product detail page (`/products/[slug]` & `/products/view`) | Browser + `/api/v1/track/event` | `content_ids`, `content_type: "product"`, `content_name`, `contents`, `currency: "BDT"`, `value` |
| `Search` | Navbar search submit & Shop debounced search | Browser + `/api/v1/track/event` | `search_string` |
| `AddToCart` | Product card quick-add & Product detail Add/Order Now | Browser + `/api/v1/track/event` | `content_ids`, `content_type: "product"`, `content_name`, `contents`, `currency: "BDT"`, `value`, `num_items` (free offer items carry no paid value) |
| `InitiateCheckout` | Checkout page load (non-empty cart) | Browser + `/api/v1/track/event` | `value` (subtotal - discount), `currency: "BDT"`, `content_ids`, `contents`, `content_type: "product"`, `num_items` |
| `AddPaymentInfo` | Checkout payment method selection (`COD` / `BKASH`) | Browser + `/api/v1/track/event` | `value`, `currency: "BDT"`, `content_ids`, `content_type: "product"`, `num_items` |
| `Purchase` | Server on `createOrder` DB commit; Browser on `/order-success` (once per order) | Browser + Server (`createOrder`) | `order_id`, `value` (server `grandTotal`), `currency: "BDT"`, `content_ids`, `contents`, `content_type: "product"`, `num_items` |

---

## 3. Event Deduplication

- Every browser event generates a unique `event_id` (`crypto.randomUUID()` with fallback) and passes it to `fbq("track", eventName, params, { eventID: eventId })` **and** to `POST /api/v1/track/event` (`keepalive: true`).
- For **`Purchase`**, both browser and server compute the deterministic ID:
  ```text
  purchase_<ORDER_NUMBER>   (e.g. purchase_MB-2026-000123)
  ```
- The browser guards `/order-success` with `localStorage` (`mishtibag_tracked_purchase_<orderNumber>`) so refreshes never re-fire.
- The server enforces a database unique constraint on `(eventName, eventId)` in `tracking_logs` (`TrackingLog`) so duplicate sends never occur.

---

## 4. Privacy & Hashing

- **Hashed (SHA-256)** before sending to Meta CAPI:
  - `em`: trimmed, lowercased email
  - `ph`: digits-only international Bangladesh format (`8801XXXXXXXXX`)
  - `fn`, `ln`: trimmed, lowercased first/last name
  - `ct`: trimmed, lowercased district name
  - `country`: `"bd"`
  - `external_id`: trimmed, lowercased phone identifier
- **Passed as-is for matching** (when consent is granted): `client_ip_address` (first IP in `x-forwarded-for`), `client_user_agent`, `_fbp`, `_fbc` (built from `fbclid` if `_fbc` cookie is absent).
- **Never sent to Meta**: full street address, bKash TrxID, bKash sender number, passwords, JWTs, or admin panel activity.

---

## 5. Consent Behaviour

- Storefront pages display a compact cookie consent banner (`ConsentBanner`) in Bangla (or English when switched).
- `fbevents.js` is **not** injected and no events are fired or mirrored until the user clicks **Accept** (`mishtibag_cookie_consent = "accepted"` in `localStorage`).
- If the user clicks **Decline**, `POST /api/v1/track/event` and `createOrder` record `SKIPPED` in `tracking_logs` without calling Meta.
- Users can reopen and change their choice anytime via **কুকি সেটিংস / Cookie Settings** in the footer.

---

## 6. Verifying in Meta Events Manager

1. Open **Meta Events Manager -> Data Sources -> Mishtibag Pixel (`1406304994914403`) -> Test Events**.
2. Confirm `META_TEST_EVENT_CODE` is set on Vercel (`mishtibag-Server`).
3. Browse the live site, accept cookies, view a product, add to cart, and place a test order (or click **Send Test Event** in `/admin/settings`).
4. Verify in **Test Events**:
   - Events show **Browser** and **Server** sources with **Deduplicated** status.
   - Check **Diagnostics** and **Event Match Quality** (email, phone, `fbp`, `fbc`, IP, user agent).

---

## 7. Going Live (Removing Test Mode)

1. Remove `META_TEST_EVENT_CODE` from Vercel Production:
   ```bash
   cd mishtibag-Server
   vercel env rm META_TEST_EVENT_CODE production
   vercel --prod
   ```
2. Verify in `/admin/settings` that the test-mode warning banner disappears.

---

## 8. Rotating the Access Token

1. Generate a new Conversions API token in **Meta Events Manager -> Settings -> Conversions API -> Generate access token** (or via System User in Business Settings).
2. Update `META_CAPI_ACCESS_TOKEN` in `mishtibag-Server/.env` and on Vercel:
   ```bash
   cd mishtibag-Server
   vercel env rm META_CAPI_ACCESS_TOKEN production
   printf '%s' "$NEW_TOKEN" | vercel env add META_CAPI_ACCESS_TOKEN production
   vercel --prod
   ```

---

## 9. Troubleshooting

- **Ad blockers**: Browser `fbevents.js` may be blocked; client code catches this silently with zero UI errors, and server-side `Purchase` still records conversions when consent was granted.
- **Missing `_fbp` / `_fbc`**: If `_fbc` cookie is missing on ad clicks, the client builds `fb.1.<timestamp>.<fbclid>` from the URL `fbclid` parameter and stores it in `sessionStorage`.
- **Permission / Dataset assignment errors (codes `10`, `200`, `298`)**: Ensure the token's System User has **Full Control** over both the Pixel/Dataset and the App in Meta Business Settings.
- **iOS / Safari measurement limits**: Server CAPI (`Purchase` + `ViewContent`/`AddToCart` mirroring) preserves conversion measurement even when ITP shortens browser cookies.
- **Domain verification**: Once you attach a custom domain (e.g. `mishtibag.com`), verify it in **Meta Business Settings -> Brand Safety -> Domains** via DNS TXT record.
