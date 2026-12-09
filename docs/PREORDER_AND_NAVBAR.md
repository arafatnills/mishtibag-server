# Seasonal / Pre-Order Availability & Navbar Dropdowns

## 1. Seasonal & Pre-Order Product Availability

### Availability States (`AvailabilityStatus`)
Every product has an `availabilityStatus` (defaulting to `AVAILABLE` for all existing products):

- **`AVAILABLE`**: Standard in-stock purchase flow governed by product/variant `stock`.
- **`PRE_ORDER`**: Customers can reserve items through normal COD or Manual bKash checkout even when variant/base stock is `0`. Ordered quantities decrement `preOrderRemaining` atomically when `preOrderLimit` is configured (cancelled pre-orders restore `preOrderRemaining` up to `preOrderLimit`).
- **`COMING_SOON`**: Visible on the storefront with a muted `"শীঘ্রই আসছে"` badge; add-to-cart and checkout are blocked both in the UI and on the server (`PRODUCT_COMING_SOON`).
- **`OUT_OF_SEASON`**: Visible on the storefront with a muted `"মৌসুম শেষ"` badge; ordering is blocked on both client and server (`PRODUCT_OUT_OF_SEASON`).

### Automatic Season Expiration (`seasonEndsAt`)
If a `PRE_ORDER` product has `seasonEndsAt` in the past (`seasonEndsAt <= now`), reads compute its effective status as `OUT_OF_SEASON` automatically at request time without requiring a cron job.

### Expected Delivery & Pre-Order Metadata
- **`expectedDeliveryFrom` / `expectedDeliveryTo`**: Optional date range (validated `from <= to`) displayed in Bangla/English (e.g. `১০–১৫ জুন`) on product detail pages, cart/checkout summaries, order success, order tracking, admin order details, and WhatsApp/Telegram alerts (for `isPreOrder: true` orders).
- **`preOrderNote` / `preOrderNoteEn`**: Optional harvest/batch note shown in the product detail availability box.
- **`preOrderLimit` / `preOrderRemaining`**: Optional reservation cap managed by the admin. Public endpoints omit raw limit/remaining numbers and expose `canOrder`, `hasPreOrderLimit`, and `preOrderFewLeft` (when remaining `<= 10`).

### Mixed-Cart Separation
`PRE_ORDER` items and regular `AVAILABLE` items cannot be placed in the same order:
- **Client**: Adding a `PRE_ORDER` item when `AVAILABLE` items are in the cart (or the reverse) opens a shared confirmation dialog offering `"কার্ট খালি করে এটি যোগ করুন"` or `"বাতিল"`. If a mixed/invalid cart exists in `localStorage`, checkout disables order submission with a one-tap cleanup button.
- **Server**: `POST /api/v1/orders` validates DB availability inside the order transaction and rejects mixed carts with HTTP 400 (`MIXED_PREORDER_CART`).

### URL Filtering & Admin Tools
- **Public Shop / Category**: `?availability=all|available|preorder` filters products and resets pagination to `page=1`.
- **Home Page**: Displays a `"প্রি-অর্ডার চলছে"` row only when at least one active pre-order product exists.
- **Admin Products**: Includes the `"প্রাপ্যতা / মৌসুম"` section in the create/edit dialog plus availability filtering (`?availability=...`).
- **Admin Orders**: Displays `"প্রি-অর্ডার"` badges, `?isPreOrder=true|false` filter, and the expected delivery window in Order Details.

---

## 2. Optimized Navbar & Mobile Drawer

- **Desktop (`>= md`)**: Keeps the primary bar minimal with `"হোম"`, a `"ক্যাটাগরি"` dropdown (real categories with counts, `"সব পণ্য"`, conditional `"প্রি-অর্ডার"`, and static fallback if the API fails), `"অফার"`, `"অর্ডার ট্র্যাক"`, an `"আরও"` dropdown (About, Contact, Delivery Policy, Return Policy, Terms, Privacy), expandable search, language switcher, and cart button with count badge. Dropdowns support hover open/close delays, click, keyboard navigation (Enter/Arrow/Escape), collision handling, and auto-close on route changes.
- **Mobile (`< md`)**: Uses a minimal top bar (hamburger, logo, cart icon) plus search, and opens a `Sheet` menu (`100dvh` with `100vh` fallback) with a `>= 16px` top search field (stays open when mobile keyboard resizes viewport), `Accordion` groups for `"ক্যাটাগরি"` and `"আরও"`, plain rows (`"হোম"`, `"অফার"`, `"অর্ডার ট্র্যাক"`), language toggle, and Call/WhatsApp buttons.
