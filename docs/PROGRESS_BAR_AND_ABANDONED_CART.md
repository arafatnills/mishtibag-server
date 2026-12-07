# Quantity Offer Progress Bar & Abandoned Cart Capture

---

## 1. "Add More to Get Free" Progress Bar

### Math & Rules
Pure calculation lives in [`calculateOfferProgress`](../../mishtibag-Client/src/lib/offerProgress.ts) and mirrors the server's [`calculateLineOffer`](../src/app/utils/helpers.ts) logic exactly:

- **Offer selection**: Evaluates currently active offers (`isActive === true` and within `startsAt` / `endsAt`). Variant-specific offers (`offer.variantId === selectedVariantId`) take precedence over product-wide offers (`offer.variantId === null`).
- **Earned free quantity**:
  $$\text{freeEarned} = \lfloor \text{paidQuantity} / N \rfloor \times M$$
  where $N = \text{buyQuantity}$ and $M = \text{freeQuantity}$ (e.g., buy 5 kg, get 1 kg free; 10 kg paid earns 2 kg free).
- **Remaining units to next reward**:
  $$\text{remainder} = \text{paidQuantity} \bmod N$$
  If `paidQuantity > 0` and `remainder === 0`, the current tier was just earned (progress bar fills to 100%) and the next target is `N` more units. Otherwise, `remainingToNext = N - remainder` (rounded cleanly for fractional quantities, never `<= 0`).
- **Stock guard**: Because free units are deducted from inventory alongside paid units (`paid + free <= stock`), the **"+ Add N more"** quick action checks whether `stock >= targetPaid + targetFree` before enabling.

### UI Locations
1. **Product Detail Page** (`/products/[slug]` & `/products/view`): Full progress bar + "+ Add N more" button near the quantity selector.
2. **Cart Drawer & Cart Page** (`/cart`): Per-line progress bar + "+ Add N more" button, plus optional free-delivery threshold hint (`SiteSetting.freeDeliveryThreshold`).
3. **Checkout Summary** (`/checkout`): Compact single-line progress bar per eligible line + free-delivery progress hint above totals.

Animations use CSS `transform: scaleX(...)` with `duration-300` and are disabled under `@media (prefers-reduced-motion: reduce)`.

---

## 2. Abandoned Cart Capture

### Trigger & Privacy Rules
- **When it captures**: Only on `/checkout` after the visitor types a valid Bangladeshi mobile number (`01[3-9]XXXXXXXX` normalized from `+880` / `880`), with a 2-second debounce (plus best-effort `navigator.sendBeacon` / `fetch(..., { keepalive: true })` on `pagehide` / `visibilitychange`).
- **Never captured**: Empty carts, invalid/incomplete phone numbers, non-checkout pages, or `/admin` routes. Checkout shows a brief Bangla/English notice under the phone input.
- **What IS stored** (`AbandonedCart` / `abandoned_carts`): `clientToken` (anonymous UUID in `localStorage`), normalized `phone`, optional `name`, `districtName`, `thanaName`, server-recomputed `items` snapshot (names, variant, quantity, free quantity, unit price, line total), server-recomputed `subtotal`, `language`, optional `utmSource`, `status` (`ACTIVE` | `CONTACTED` | `RECOVERED` | `EXPIRED`), `recoveredOrderId`, `adminNote`, `lastActivityAt`.
- **What is NEVER stored or sent**: Full street address, `deliveryNote`, bKash sender number, bKash `TrxID`, passwords, JWTs, or client-submitted prices. Nothing is sent to Meta for abandoned carts or offer progress.

### Order Recovery (`RECOVERED`)
- Right after an order commits in `OrderServices.createOrder`, `AbandonedCartServices.markRecoveredForOrder` runs inside `Promise.allSettled` (never throwing or delaying checkout) and marks matching `ACTIVE` or `CONTACTED` carts (by normalized `phone` or `clientToken`) as `RECOVERED` linked to `order.id`.
- On successful checkout, the client clears `mishtibag_abandoned_cart_token` from `localStorage`.

### Idle Threshold, Retention & Cleanup
- **30-minute idle threshold (`ABANDONED_IDLE_MINUTES = 30`)**: `ACTIVE` carts less than 30 minutes old are treated as active checkouts and hidden from the admin abandoned list until 30 minutes of inactivity.
- **30-day retention (`ABANDONED_RETENTION_DAYS = 30`)**: Records older than 30 days are automatically purged by opportunistic cleanup (at most once per hour on admin list) and by the admin **"Delete Expired"** action (`POST /api/v1/admin/abandoned-carts/cleanup` / `DELETE /api/v1/admin/abandoned-carts`).

### Admin Page (`/admin/abandoned-carts`)
- Summary cards: Abandoned (7d), Recovered Orders, Recovered Revenue.
- URL-driven filters (`search`, `status`, `dateFrom`, `dateTo`, `minTotal`, `sortBy`, `sortOrder`, `page`).
- Masked phone display (`017****5678`) with admin reveal/copy, **Call** (`tel:`), **WhatsApp** (`wa.me` with prefilled Bangla reminder naming cart items), **Mark Contacted**, **Details & Note** modal, single delete, and bulk expired delete.

### Adding a Vercel Cron Later (Optional)
Vercel Cron jobs work on paid plans or scheduled endpoints protected by a shared `CRON_SECRET`:
1. Add an optional route `GET /api/v1/admin/abandoned-carts/cron-cleanup` checking `Authorization: Bearer ${process.env.CRON_SECRET}` that calls `AbandonedCartServices.cleanupExpiredAbandonedCarts()`.
2. Add to `mishtibag-Server/vercel.json`:
   ```json
   {
     "crons": [
       {
         "path": "/api/v1/admin/abandoned-carts/cron-cleanup",
         "schedule": "0 3 * * *"
       }
     ]
   }
   ```
3. Set `CRON_SECRET` in Vercel Production env and redeploy.
