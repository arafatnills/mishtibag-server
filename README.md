# Mishtibag Server (`mishtibag-Server`)

Backend REST API and operational engine for **Mishtibag** (`মিষ্টিবাগ`) — a Bangladesh seasonal e-commerce store specializing in **Mango (আম)**, **Khejur & Akher Gur (খেজুর ও আখের গুড়)**, and **Natural Honey (মধু)**.

- **Production API:** `https://mishtibag-server.vercel.app`
- **Production Storefront:** `https://mishtibag-client.vercel.app`
- **Full Cross-Repo Reference:** [`../docs/all-features.md`](../docs/all-features.md)

---

## Tech Stack

- **Runtime & Framework:** Node.js, Express 5, TypeScript (`es2023`, ESM)
- **Database & ORM:** PostgreSQL (Neon) + Prisma 7 (`@prisma/adapter-pg`, modular schema in `prisma/schema/*.prisma` across 22 files)
- **Validation & Security:** Zod v4, JWT (`jsonwebtoken` + HTTP-only cookies + Bearer + isolated Super Admin tokens & TOTP 2FA), `bcryptjs`, Helmet, CORS allowlist, per-route `express-rate-limit`
- **Uploads & Alerts:** Multer + Cloudinary (`uploadToCloudinary` / `deleteFromCloudinary`), Meta WhatsApp Cloud API, Telegram Bot API, Meta Conversions API (CAPI), Steadfast Courier API
- **Build & Deploy:** `tsup` (`dist/server.js`) on Vercel Serverless (`vercel.json`) with Vercel Cron & GitHub Actions backup/summary schedules

---

## Quick Start

### 1. Environment Variables

```bash
cp .env.example .env
```

Key variable groups in `.env` (see [`.env.example`](.env.example) for exact variable names):
- **Core:** `NODE_ENV`, `PORT`, `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN`, `BCRYPT_SALT_ROUNDS`, `BACKEND_URL`, `FRONTEND_URL`
- **Admin & Uploads:** `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER`, `CLIENT_DEPLOY_HOOK_URL`
- **Notifications & Tracking (optional):** `WHATSAPP_*`, `TELEGRAM_*`, `META_PIXEL_ID`, `META_CAPI_ACCESS_TOKEN`, `META_TEST_EVENT_CODE`, `META_API_VERSION`
- **Steadfast Courier (optional):** `STEADFAST_BASE_URL`, `STEADFAST_API_KEY`, `STEADFAST_SECRET_KEY`, `STEADFAST_WEBHOOK_TOKEN`, `STEADFAST_TIMEOUT_MS`
- **Operations & Super Admin:** `CRON_SECRET`, `BACKUP_HEARTBEAT_TOKEN`, `BACKUP_PASSPHRASE`, `SUPER_ADMIN_JWT_SECRET`, `SUPER_ADMIN_REFRESH_SECRET`, `SUPER_ADMIN_ENCRYPTION_KEY`, `SUPER_ADMIN_ACCESS_EXPIRES_IN`, `SUPER_ADMIN_REFRESH_EXPIRES_IN`

### 2. Install, Migrate & Seed

```bash
npm install
npx prisma generate
npm run db:deploy                    # Apply Prisma migrations (prisma/migrations/)
npm run seed                         # Seed admin, settings, locations, delivery zones, sample data
npm run seed:locations               # Idempotent seed for 3 delivery zones, 64 districts, 495 thanas, 2 slots
npm run seed:real-catalog -- --dry-run   # Preview realistic seasonal catalog replacement
npm run seed:real-catalog -- --confirm   # Apply realistic seasonal catalog (16 products, 4 categories, 5 bundles, 3 flash sales)
npm run super-admin:create           # Provision isolated Super Admin account
```

### 3. NPM Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run watch dev server (`tsx watch src/server.ts`) |
| `npm run type:check` | TypeScript check (`tsc --noEmit`) |
| `npm run lint:check` / `lint:fix` | Biome lint check / autofix |
| `npm run format:check` / `format:fix` | Biome format check / autofix |
| `npm run build` | Bundle production entrypoint with `tsup` -> `dist/server.js` |
| `npm start` | Run bundled production server |
| `npm run db:migrate` | Create/apply dev migration (`prisma migrate dev`) |
| `npm run db:deploy` | Apply pending migrations safely (`prisma migrate deploy`) |
| `npm run db:normalize-phones` | Normalize existing order phone numbers |
| `npm run seed` | Seed base admin, settings, locations, and initial sample data |
| `npm run seed:locations` | Seed 64 districts, 495 thanas, 3 delivery zones, and 2 default delivery slots |
| `npm run seed:real-catalog` | Idempotent seasonal Bangladesh catalog reseed (`--dry-run` default / `--confirm`) |
| `npm run super-admin:create` | Create or manage isolated `SUPER_ADMIN` user |
| `npm run site:mode` | Emergency CLI site toggle (`live` / `suspended`) |

---

## Implemented Platform Features

### Catalog, Availability & Discovery
- **Products, Categories & Variants (`product.prisma`, `category.prisma`)**: Bilingual (`nameBn`/`nameEn`), slug uniqueness, multi-image Cloudinary uploads with delete cleanup, active variant pricing/stock sync, `effectivePrice` denormalization, numbered URL pagination, and price/stock/offer/availability filters.
- **Seasonal & Pre-Order Availability (`product.availability.ts`)**: `AVAILABLE`, `PRE_ORDER` (atomic `preOrderRemaining` quota + delivery window + low-remaining threshold), `COMING_SOON`, `OUT_OF_SEASON`, automatic `seasonEndsAt` expiry without cron, and server-side mixed-cart guard (`MIXED_PREORDER_CART`).
- **Stock "Notify Me" (`notifyRequest.prisma`, `notify-request/`)**: Deduplicated BD phone waitlist (`(productId, variantId, phone)` including partial unique index for base products), WhatsApp dispatch + click-to-chat template links, CSV export, and availability-change subscriber prompt.
- **Recommendations & Search Suggest (`recommendation.prisma`, `recommendation/`)**: Debounced bilingual search autocomplete, Frequently Bought Together (`ProductCoPurchase`) rebuilt daily via cron or manual trigger with Admin pin/exclude overrides, and Recently Viewed product validation.
- **Product Q&A (`productQa.prisma`, `product-qa/`)**: Moderated Q&A (auto-approve off by default), honeypot + blocked-words spam protection, rate limiting, optional Telegram alerts, unanswered count badge, and phone-free public responses.

### Pricing, Offers, Bundles, Flash Sales & Loyalty
- **Wholesale / Bulk Price Tiers (`bulkTier.prisma`, `bulk-pricing/`)**: Quantity-based unit pricing (`resolveUnitPriceWithTier`) shared identically across product views, cart preview, checkout, manual orders, and `OrderItem` snapshots.
- **Combo Bundles & Flash Sales (`bundleFlash.prisma`, `bundle-flash/`)**:
  - Multi-product/variant bundles with Cloudinary `imageUrl` + `imagePublicId` upload/replace/delete cleanup, server-computed savings, atomic component stock/pre-order deduction & restore on cancel.
  - Time-limited Flash Sales (`PERCENT`, `FIXED_AMOUNT`, `FIXED_PRICE`) on products, variants, or bundles with `serverTime`, atomic SQL `maxQuantity` cap enforcement, and admin stacking settings (`allowFlashSaleWithCoupon`, `allowFlashSaleWithTier`, `allowFlashSaleWithOffer`, `allowBundleWithCoupon`, all default `false`).
- **Buy X Get Y Offers & Coupons (`offer.prisma`, `offer/`, `coupon/`)**: Product/variant quantity offers (`calculateLineOffer`), authoritative free-item stock deduction, and promo coupons with min order, discount caps, schedules, and atomic `usedCount`.
- **Loyalty Points & Referral Rewards (`loyalty.prisma`, `loyalty/`)**: Normalized BD phone accounts, idempotent earn on `DELIVERED` (Admin + Steadfast webhook), idempotent reversal on `CANCELLED`/`RETURNED`, FIFO expiry, safe `phone + orderNumber` balance check, checkout point redemption caps, referral first-order friend discount (blocking self/repeat referral), audit-logged manual adjustments, and CSV export.

### Checkout, Orders, Gift Options & Delivery Scheduling
- **Authoritative Checkout & Orders (`order.prisma`, `order/`, `payment/`)**: All pricing, discounts, delivery charges, gift wrap fees, and stock deductions run inside atomic `$transaction` blocks. Supports **COD** and manual **bKash** (`TrxID` verification).
- **Gift Orders (`giftOption`)**: Optional recipient name/phone/address/district/thana, gift message, hide-prices-on-invoice flag, and paid gift wrapping; uses recipient location for delivery charge and Steadfast booking while masking sensitive gift fields on public order tracking.
- **Delivery Locations & Time Slots (`location/`, `delivery/`, `deliverySlot.prisma`)**: 64 districts & 495 thanas, zone & district override delivery rates, free delivery threshold, plus configurable time slots enforced race-safely via `pg_advisory_xact_lock`, blackout dates, lead days, `Asia/Dhaka` cutoff time, allowed weekdays, and pre-order window validation.
- **Manual Orders, Order Tracking & Abandoned Carts**: Admin manual orders (`/manual`, `/manual/preview`) with source tagging (`WEBSITE`, `FACEBOOK`, `WHATSAPP`, `PHONE`, `OTHER`) and auto cart recovery; public tracking by order number/phone; privacy-safe abandoned cart capture & 30-day expiry cleanup.

### Steadfast Courier, Alerts, Tracking, Reports & Backups
- **Steadfast Courier (`courier/`)**: Single & bulk booking, booking lock, status refresh cache, tracking steps, timing-safe authenticated webhook (`POST /api/v1/webhooks/steadfast`), forward-only mapper preserving manual overrides, attention flags + Telegram exception alerts, 24h fraud risk check cache, 401 circuit breaker, balance & payouts.
- **WhatsApp, Telegram, Daily Summary & Low-Stock Alerts (`notification/`)**: Non-blocking parallel `Promise.allSettled` notifications with `NotificationLog`, daily `21:00 Asia/Dhaka` summary report + on-demand send, and 24h-deduplicated instant low-stock alerts (`LowStockAlertLog`).
- **Meta CAPI & Dynamic OG Previews (`tracking/`, `og/`)**: Server-side `Purchase` & public event mirroring (`TrackingLog`) plus dynamic `<meta>` OG HTML endpoints (`/og/product/:slugOrId`, `/og/product/view`) with Cloudinary social image optimization and XSS escaping.
- **Analytics, Reports & Backups (`analytics/`, `report/`, `backup/`)**: Date-range KPIs, Recharts datasets, CSV exports, and encrypted Neon backup heartbeat monitoring (`BackupHeartbeatLog`) + `scripts/backup/` (`age`/`pg_dump`).

### Super Admin, Site Mode & Feature Governance (`brand/`)
- Isolated `SUPER_ADMIN` auth with TOTP 2FA, recovery codes, brute-force lockout, audit logs, and **masked 404** for unauthorized callers on `/api/v1/super-admin/*`.
- **Site Mode (`LIVE` / `SUSPENDED`)**: `siteOffGate` returns HTTP `503 SITE_SUSPENDED` on customer routes while keeping Admin, Super Admin, `/health`, `/webhooks/*`, `/cron/*`, and `/api/v1/site/*` online.
- **Live Brand/Theme/Contrast + 20 Feature Flags (`requireFeature(...)`)**: Deterministic WCAG AA contrast enforcement, 20-version rollback (`SiteBrandVersion`), and server+client feature gates (`preOrder`, `heroBanners`, `coupons`, `offers`, `progressBar`, `abandonedCart`, `courierPanel`, `whatsappAlerts`, `telegramAlerts`, `metaTracking`, `reports`, `manualOrders`, `notifyMe`, `recommendations`, `productQa`, `bulkPricing`, `bundlesFlashSales`, `giftOption`, `deliverySlots`, `loyaltyReferral`).

---

## Mounted Route Map (`src/app.ts`)

| Prefix | Scope | Purpose |
| --- | --- | --- |
| `/health`, `/api/v1/health` | Public | Server health check |
| `/og`, `/api/v1/og` | Crawler / Public | Dynamic OG HTML tags for products & brand |
| `/api/v1/site` | Public | Published brand config, theme, feature flags & site status |
| `/api/v1/super-admin` | Super Admin (masked 404) | Brand/theme drafts & publish, 20 versions, site mode, meta, rebuild hook |
| `/api/v1/auth` | Public / Auth | Admin/user login, refresh, profile, password |
| `/api/v1/categories`, `/api/v1/products`, `/api/v1/offers`, `/api/v1/coupons` | Public + Admin | Catalog, variants, offers, coupons |
| `/api/v1/orders`, `/api/v1/admin/orders` | Public + Admin | Checkout, tracking, manual orders, status & bulk print |
| `/api/v1/payments` | Admin | bKash & payment verification |
| `/api/v1/locations`, `/api/v1/delivery` | Public + Admin | Districts/thanas, zones, delivery fee calc, time slots & blackouts |
| `/api/v1/notify-requests`, `/api/v1/admin/notify-requests` | Public + Admin | Back-in-stock reminders & WhatsApp dispatch |
| `/api/v1/recommendations`, `/api/v1/admin/recommendations` | Public + Admin | Search suggest, FBT, recent validation, admin pins |
| `/api/v1/product-qa`, `/api/v1/admin/product-qa` | Public + Admin | Product questions, moderation & answers |
| `/api/v1/bulk-pricing`, `/api/v1/admin/bulk-pricing` | Public + Admin | Wholesale bulk price tiers |
| `/api/v1/bundles`, `/api/v1/flash-sales`, `/api/v1/admin/bundles`, `/api/v1/admin/flash-sales` | Public + Admin | Combo bundles, flash sales & stacking settings |
| `/api/v1/loyalty`, `/api/v1/admin/loyalty` | Public + Admin | Loyalty lookup, referral validation, accounts & ledger |
| `/api/v1/settings`, `/api/v1/banners`, `/api/v1/testimonials`, `/api/v1/contacts`, `/api/v1/customers`, `/api/v1/admin/customers`, `/api/v1/analytics`, `/api/v1/admin/reports` | Public + Admin | CMS, customer directory, fraud risk, analytics & CSV reports |
| `/api/v1/abandoned-carts`, `/api/v1/admin/abandoned-carts` | Public + Admin | Cart capture & admin follow-up |
| `/api/v1/track`, `/api/v1/admin/tracking` | Public + Admin | Meta Pixel CAPI forwarding & logs |
| `/api/v1/admin/notifications`, `/api/v1/admin/courier`, `/api/v1/admin/backup` | Admin | WhatsApp/Telegram alerts, Steadfast courier & backup health |
| `/api/v1/webhooks/steadfast`, `/api/v1/webhooks/backup-heartbeat` | Secret-authenticated | Courier webhook & encrypted DB backup heartbeat |
| `/api/v1/cron/daily-summary`, `/api/v1/cron/recalculate-fbt` | `CRON_SECRET` | Vercel Cron endpoints (`0 15 * * *` & `0 19 * * *` UTC) |

---

## Documentation & Test Scripts

Detailed module guides live in [`docs/`](docs/):
- [`SUPER_ADMIN.md`](docs/SUPER_ADMIN.md), [`BRANDING_AND_THEME.md`](docs/BRANDING_AND_THEME.md), [`BACKUPS.md`](docs/BACKUPS.md), [`STEADFAST.md`](docs/STEADFAST.md), [`WHATSAPP_ALERTS.md`](docs/WHATSAPP_ALERTS.md), [`TELEGRAM_ALERTS.md`](docs/TELEGRAM_ALERTS.md), [`META_PIXEL_CAPI.md`](docs/META_PIXEL_CAPI.md), [`HERO_BANNERS_AND_PAGINATION.md`](docs/HERO_BANNERS_AND_PAGINATION.md), [`PREORDER_AND_NAVBAR.md`](docs/PREORDER_AND_NAVBAR.md), [`PROGRESS_BAR_AND_ABANDONED_CART.md`](docs/PROGRESS_BAR_AND_ABANDONED_CART.md), [`QA_CHECKLIST.md`](docs/QA_CHECKLIST.md)

Automated verification scripts (`npx tsx src/scripts/<name>.ts`) cover:
- `test-og.ts`, `test-brand-superadmin.ts`, `test-reports-summary-backup.ts`, `test-manual-orders.ts`, `test-steadfast.ts`, `test-telegram.ts`, `test-whatsapp.ts`, `test-meta-tracking.ts`, `test-abandoned-carts.ts`, `test-banners-pagination.ts`, `test-preorder.ts`, `test-notify-requests.ts`, `test-recommendations.ts`, `test-product-qa.ts`, `test-bulk-pricing.ts`, `test-bundles-flash.ts`, `test-gift-orders.ts`, `test-delivery-slots.ts`, `test-loyalty-referral.ts`, `verify-real-catalog.ts`
