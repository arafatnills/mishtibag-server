# Mishtibag — E-Commerce Backend & Storefront

**Tagline:** Pure Goodness, Naturally Yours  
**Categories:** Mango (আম), Khejur Gur / Patali Gur (খেজুরের গুড়), Modhu / Honey (মধু)  
**Target Market:** Bangladesh (BDT ৳, 64 Districts & 495 Thanas/Upazilas, COD + Manual bKash)  
**Live Production:**
- Storefront: `https://mishtibag-client.vercel.app`
- API Server: `https://mishtibag-server.vercel.app`

---

## Architecture

- **`mishtibag-Server/`**: Express 5 + TypeScript + Prisma 7 (`@prisma/adapter-pg`, PostgreSQL) + Zod v4 + JWT + Multer/Cloudinary + Helmet + CORS + Rate Limiting + Meta WhatsApp Cloud API alerts, bundled with `tsup` (`dist/server.js`) and deployed on Vercel (`vercel.json`).
- **`mishtibag-Client/`**: Next.js 16 (App Router, `output: "export"` static generation) + Tailwind CSS v4 + shadcn/ui (Radix UI) + TanStack Query + Zustand (localStorage cart) + React Hook Form + Zod + Recharts + Bangla/English i18n (Bangla default).

---

## Backend Setup (`mishtibag-Server`)

### 1. Environment Variables
Copy `.env.example` to `.env` and fill in your values:

```bash
cd mishtibag-Server
cp .env.example .env
```

Required variables:
- `DATABASE_URL` — PostgreSQL connection string
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` — JWT signing secrets
- `FRONTEND_URL` — Allowed CORS origin(s), comma-separated (e.g. `http://localhost:3000,https://mishtibag-client.vercel.app`)
- `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` — Initial admin account seeded on startup/seed
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER` — Image uploads

Optional variables:
- `CLIENT_DEPLOY_HOOK_URL` — Vercel deploy hook triggered from Admin Settings to rebuild the static frontend
- `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_ADMIN_NUMBERS`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANG` (default `bn`), `WHATSAPP_API_VERSION` (default `v25.0`) — WhatsApp new-order alerts

### 2. Install, Generate Prisma Client, Run Migrations & Seed

```bash
npm install
npx prisma generate
npm run db:deploy    # Apply Prisma migrations (prisma/migrations)
npm run seed         # Seed initial data
```

`npm run seed` seeds:
- Admin account (`ADMIN_EMAIL` / `ADMIN_PASSWORD`)
- All 64 districts and 495 thanas/upazilas of Bangladesh (`prisma/data/bd-locations.json`)
- Default delivery zones (Rajshahi ৳60, Dhaka ৳80, Rest of Bangladesh ৳130)
- Site settings (bKash number/instructions, free delivery threshold, WhatsApp alert settings)
- 3 categories (আম, খেজুরের গুড়, মধু)
- 7 sample products including **খাঁটি খেজুরের পাটালি গুড় (৳399/kg)** with the **Buy 5 get 1 free** offer
- Sample coupon (`MISHTI10`), hero banners, and customer testimonials

### 3. Scripts

```bash
npm run dev                 # Development server (port 5000)
npm run type:check          # TypeScript check (tsc --noEmit)
npm run lint:check          # Biome lint
npm run format:check        # Biome format check
npm run build               # tsup bundle -> dist/server.js
npm start                   # Run production bundle
npm run db:migrate          # Create/apply dev migration
npm run db:deploy           # Apply pending migrations in production
npm run db:normalize-phones # Normalize existing order phone numbers
```

### 4. API Modules (`/api/v1`)
- `/auth` — Admin/user login, refresh, profile, password update
- `/categories`, `/products`, `/offers`, `/coupons` — Catalog, variants, Buy-X-Get-Y offers, coupons
- `/orders` — Checkout, order tracking (`/orders/track` by Order ID and/or phone), admin order & status management
- `/payments` — COD & manual bKash TrxID submission + admin verification
- `/locations`, `/delivery` — 64 districts, 495 thanas, delivery charge calculation
- `/settings`, `/banners`, `/testimonials`, `/contacts`, `/customers`, `/analytics` — Storefront CMS & admin analytics
- `/admin/notifications/whatsapp/{status,settings,test}` — WhatsApp alert status, toggle/extra numbers, test alert (rate-limited)
- `/admin/notifications/telegram/{status,logs,settings,test}` — Telegram alert status, paginated logs, toggle/extra chat IDs, test alert (rate-limited)
- `/track/event` — Public rate-limited Meta CAPI event mirroring (`ViewContent`, `AddToCart`, `InitiateCheckout`, `AddPaymentInfo`, `Search`)
- `/admin/tracking/meta/{status,settings,test}` — Admin Meta Pixel & CAPI status, toggle, and test event
- `/abandoned-carts` & `/admin/abandoned-carts` — Abandoned checkout cart capture, recovery, and admin follow-up
- `/health` & `/api/v1/health` — Health check endpoints

---

## WhatsApp New-Order Alerts

Mishtibag sends instant WhatsApp alerts to admin numbers on new orders (COD and bKash) using native `fetch` with an 8-second timeout and `NotificationLog` tracking (`SENT` / `FAILED` / `SKIPPED`), without ever blocking order creation.

See [docs/WHATSAPP_ALERTS.md](./docs/WHATSAPP_ALERTS.md) for:
- Environment variables (names only)
- Text mode vs. Template mode
- The exact 6 template parameters & ready-to-paste Bangla Utility template
- Meta WhatsApp Manager setup, permanent System User token, and production phone setup
- Troubleshooting common Meta API errors

---

## Telegram New-Order Alerts

Mishtibag sends instant Bangla new-order alerts to configured Telegram admin chat IDs concurrently alongside WhatsApp, using native `fetch` with a 6-second timeout, HTML escaping, token scrubbing, and `NotificationLog` tracking (`channel: "TELEGRAM"`).

See [docs/TELEGRAM_ALERTS.md](./docs/TELEGRAM_ALERTS.md) for:
- BotFather setup (`@mishtibag_alert_bot`) and chat ID discovery (`/start` + `getUpdates`)
- Environment variables (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_IDS`, `TELEGRAM_API_BASE`)
- Failure codes & security guarantees

---

## Meta Pixel & Conversions API

See [docs/META_PIXEL_CAPI.md](./docs/META_PIXEL_CAPI.md) for:
- Environment variables (names only)
- Full event list (`PageView`, `ViewContent`, `Search`, `AddToCart`, `InitiateCheckout`, `AddPaymentInfo`, `Purchase`)
- Browser + Server deduplication and deterministic `Purchase` event IDs
- SHA-256 PII hashing & consent behaviour
- Events Manager Test Events verification and going live

---

## Offer Progress Bar & Abandoned Cart Capture

See [docs/PROGRESS_BAR_AND_ABANDONED_CART.md](./docs/PROGRESS_BAR_AND_ABANDONED_CART.md) for:
- Quantity offer progress bar math, stock guards, and UI placements
- Abandoned-cart capture privacy boundaries, order recovery, 30-minute idle threshold, and 30-day retention cleanup
- Optional Vercel Cron setup for scheduled cleanup

---

## Hero Banner Slider & Numbered Pagination

See [docs/HERO_BANNERS_AND_PAGINATION.md](./docs/HERO_BANNERS_AND_PAGINATION.md) for:
- Admin hero banner management, image dimension specs, scheduling, reordering, and autoplay settings
- Server pagination convention (`meta`) and client `PAGINATION_LIMITS` / `PaginationNav` URL rules

---

## Seasonal / Pre-Order Availability & Navbar Dropdowns

See [docs/PREORDER_AND_NAVBAR.md](./docs/PREORDER_AND_NAVBAR.md) for:
- Seasonal/pre-order availability statuses, automatic `seasonEndsAt` expiration, mixed-cart enforcement, and atomic limit tracking
- Optimized desktop dropdowns and mobile accordion navigation sheet behavior

---

## Steadfast Courier Integration

See [docs/STEADFAST.md](./docs/STEADFAST.md) for:
- Parcel booking rules, sanitization limits, COD calculation, and bKash unverified guard
- Delivery status mapping table, approval-pending handling, and attention flags
- Webhook setup, idempotency, 401/429 circuit protection, fraud-check advisory badge, and going-live steps

---

## Frontend Setup (`mishtibag-Client`)

### 1. Environment Variables
Create `.env.local` or `.env`:

```env
NEXT_PUBLIC_API_URL=http://localhost:5000/api/v1
NEXT_PUBLIC_SITE_URL=http://localhost:3000
NEXT_PUBLIC_META_PIXEL_ID=
```

### 2. Run & Static Export Build

```bash
cd mishtibag-Client
pnpm install
pnpm dev             # Development server (port 3000)
pnpm exec tsc --noEmit
pnpm build           # Static export -> out/
```

### Static Generation & Admin Features
`mishtibag-Client` uses `output: "export"` with zero SSR/server runtime features:
1. **Build-time SSG**: Public routes (`/`, `/categories/[slug]`, `/products/[slug]`, `/sitemap.xml`, `/robots.txt`) fetch catalog data at build time via `generateStaticParams`.
2. **Client Hydration**: TanStack Query hydrates product prices, stock, banners, offers, settings, and `/track-order` on the client.
3. **Post-build Fallback & Rebuild**: Newly added products can be viewed immediately at `/products/view?slug=<slug>`, or permanently exported by clicking **"স্ট্যাটিক সাইট রিবিল্ড (Vercel)"** in `/admin/settings` (requires `CLIENT_DEPLOY_HOOK_URL`).
4. **Admin Panel**: Responsive dashboard under `/admin` with URL-driven filters, Bangla/English language toggle (Bangla default), and the WhatsApp New-Order Alerts card in `/admin/settings`.

### cPanel / Apache Static Hosting (`.htaccess`)
Since `next.config.ts` uses `output: "export"` with `trailingSlash: true`, every route exports to `<route>/index.html`. Upload the contents of `mishtibag-Client/out/` to `public_html/` and include:

```apache
DirectoryIndex index.html
ErrorDocument 404 /404/index.html
RewriteEngine On
RewriteCond %{REQUEST_FILENAME} !-f
RewriteCond %{REQUEST_FILENAME} !-d
RewriteRule ^([^./]+)$ /$1/ [L,R=301]
```
