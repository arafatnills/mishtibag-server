# Mishtibag Branding, Theme & Super Admin Architecture

This document explains how white-label branding, runtime theming, feature flags, WCAG AA contrast validation, Super Admin access control, and multi-site onboarding work across **mishtibag-Server** and **mishtibag-Client**.

---

## 1. Security & Access Boundary (`SUPER_ADMIN` vs `ADMIN`)

- **Role isolation**: `Role.SUPER_ADMIN` is completely separated from shop-level `Role.ADMIN` and `Role.CUSTOMER`.
- **Masked routes**:
  - All API routes under `/api/v1/super-admin/*` use `requireSuperAdmin`, returning the exact `notFound` `404` JSON payload (`{ message: "Route not found", path, date }`) to unauthenticated callers, `CUSTOMER`, and `ADMIN` accounts.
  - On the client (`mishtibag-Client`), `/sa-console` renders a neutral `404` view unless the signed-in user has `role === "SUPER_ADMIN"`, and is excluded in `src/app/robots.ts` and omitted from `sitemap.ts`, navigation menus, and the admin sidebar.
- **TOTP 2FA**:
  - RFC-6238 SHA-1 TOTP (`src/app/utils/totp.ts`, 6-digit 30-second window with +/-1 step tolerance) is supported via `POST /api/v1/super-admin/auth/2fa/setup`, `enable`, and `disable`.
  - When enabled on `User.twoFactorEnabled`, `POST /api/v1/auth/login` returns `{ requires2fa: true }` until a valid `totpCode` is submitted.
- **Audit Logging**:
  - All Super Admin mutations (`PUT /brand`, `restore`, `reset-defaults`, `upload`, `rebuild`, `PATCH /site-status`, `2fa/*`) record immutable rows in `AuditLog` (`actorId`, `action`, `summary`, `metadata`, `ipAddress`, `userAgent`).

---

## 2. Editable Brand, Asset & Contact Fields

Stored in `SiteBrand` (single live row with optional `draftConfig` JSON + `SiteBrandVersion` retaining the latest 20 snapshots).

| Group | Fields | Notes |
| --- | --- | --- |
| Identity | `shopName` (bn), `shopNameEn`, `tagline` (bn), `taglineEn` | Used in header, footer, consent banner, checkout, policies, invoices, WhatsApp/Telegram alerts, daily summary, and build-time metadata. |
| Assets | `logoUrl`, `logoAlt`, `logoAltEn`, `faviconUrl`, `ogImageUrl` | Uploaded via `POST /api/v1/super-admin/brand/upload` to Cloudinary (`png`, `jpeg`, `webp` only; SVG rejected). Binary magic bytes & pixel dimensions validated (`logo` <= 2MB & 1600x1600, `favicon` <= 512KB & 512x512, `ogImage` <= 3MB & 2400x1600). |
| Contact & Social | `phone`, `whatsappNumber`, `email`, `address`, `addressEn`, `facebookUrl`, `instagramUrl`, `youtubeUrl`, `tiktokUrl` | Updates footer links, contact page, floating Call/WhatsApp buttons, invoice header, and policy pages. |

---

## 3. Theme Tokens, Contrast Validation & Font Immutability

### Color Palette (`#RRGGBB` only)
Free CSS, HTML/script tags, or arbitrary class names are never accepted. All colors must match `/^#[0-9A-Fa-f]{6}$/`:
- `primary` (default `#0A7D35`) & optional `primaryHover` (auto-derived `#076A2C` if omitted)
- `accent` (default `#F2A516`)
- `background` (default `#FFFFFF`), `surface` (default `#F7FDF6`), `border` (default `#E4ECE3`)
- `textColor` (default `#1B2B1F`), `mutedText` (default `#5F6B62`)
- `danger` (default `#BB020E`), `success` (default `#0A7D35`)

Deterministic HSL/mixing derivation computes: `primaryHover`, `primaryMid`, `secondary`, `mintAccent`, `headerTint`, `accentTint`, `dangerTint`, `dangerBorder`, `textDisabled`, and `ring`. When using Mishtibag defaults, the exact historical hex values are preserved.

### WCAG AA Contrast Enforcement (`>= 4.5:1`)
Before saving or publishing, `evaluateThemeContrast` checks 6 foreground/background pairs and rejects invalid combinations with a `400` error naming the failing pair and a suggested accessible hex:
1. White `#FFFFFF` on `primary`
2. White `#FFFFFF` on derived `primaryHover`
3. `textColor` on `background`
4. `textColor` on `surface`
5. `mutedText` on `background`
6. `mutedText` on `surface`
7. `danger` on `#FFFFFF` (in addition to the 6 core surface/primary pairs — 7 total checks)

### Shape & Layout Tokens
- `radius`: `sm` (`0.5rem`), `md` (`0.625rem`), `lg` (`0.75rem`, default), `xl` (`1rem`) mapped to `--radius`.
- `buttonStyle`: `solid` (default) | `outline` | `soft` applied via `html[data-button-style]`.
- `headerStyle`: `white` (default) | `tinted` applied via `html[data-header-style]`.

### Font Immutability (Non-Editable)
**Fonts cannot be edited** by this feature. Next.js `Noto_Sans_Bengali` and `Poppins` font loading and Bangla-safe typography rules (`line-height`, zero `tracking-*`) in `mishtibag-Client/src/app/layout.tsx` and `globals.css` stay fixed at build time.

---

## 4. Feature Flags & Exact Enforcement

Every flag defaults to `true`. Disabling a flag updates both UI visibility and server enforcement (`403 FEATURE_DISABLED`):

| Flag | Server Behavior When Disabled | Client Behavior When Disabled |
| --- | --- | --- |
| `preOrder` | Checkout rejects `PRE_ORDER` items cleanly. | Hides pre-order storefront filters & checkout pre-order flow hints. |
| `heroBanners` | `GET /banners` returns `[]` cleanly; `/banners/admin/*` returns `403`. | Hides Home hero slider (falls back to clean default hero) and hides Banners tab in Admin Settings. |
| `coupons` | `/coupons/*` routes return `403`; checkout ignores/rejects `couponCode`. | Hides coupon inputs in checkout & Coupons link in Admin sidebar. |
| `offers` | `/offers/*` routes return `403`; order pricing skips Buy-X-Get-Y offers. | Hides `/offers` link & Offers link in Admin sidebar. |
| `progressBar` | Exposed via `/site/config`. | Hides `OfferProgressBar` in Cart drawer/page & header. |
| `abandonedCart` | `/abandoned-carts/*` returns `403`. | Disables checkout abandoned-cart beacon & Admin Abandoned Carts link. |
| `courierPanel` | `/courier/*` and `/tracking/*` return `403`. | Hides Admin Courier link & Steadfast cards/actions. |
| `whatsappAlerts` | Notification dispatcher skips WhatsApp; WhatsApp endpoints return `403`. | Hides WhatsApp alert card in `/admin/alerts`. |
| `telegramAlerts` | Notification dispatcher, daily summary & low-stock alerts skip Telegram; endpoints return `403`. | Hides Telegram alert card in `/admin/alerts`. |
| `metaTracking` | `/analytics/events` drops/blocks CAPI events (`403`). | Disables `MetaPixelTracker` & Admin Pixel link. |
| `reports` | `/reports/*` returns `403`. | Hides Admin Reports link. |
| `manualOrders` | `POST /admin/orders/manual*` returns `403`. | Hides "New Order" button & Admin manual order flow. |

### Site Maintenance Switch (`siteEnabled`)
`PATCH /api/v1/super-admin/site-status` toggles `siteEnabled` (default `true`). When `false`, public API routes return `503 SITE_MAINTENANCE` (while `/site/config`, `/admin`, `/super-admin`, `/auth`, `/health`, `/cron`, and `/webhooks` remain reachable) and storefront client pages render a bilingual maintenance screen.

---

## 5. Runtime Theme Loader & Static Rebuild Behavior

1. **Zero-flash Pre-paint Script**: `mishtibag-Client` caches the last fetched `/api/v1/site/config` JSON in `localStorage` (`mishtibag_site_config_v1`) and Draft device preview in `sessionStorage` (`mishtibag_brand_preview_v1`). A small inline script (`PREPAINT_THEME_SCRIPT`) in `layout.tsx` `<head>` applies validated `#RRGGBB` CSS variables to `document.documentElement` before React hydrates — with zero font changes and zero hydration mismatch.
2. **Draft vs Publish vs Device Preview**:
   - **Device Preview**: Stored only in the Super Admin browser's `sessionStorage`; visible across navigation and reloads via a sticky `<output>` banner until exited.
   - **Save Draft**: Saves `draftConfig` in PostgreSQL without changing what visitors see.
   - **Publish**: Validates contrast & payload, saves to `SiteBrand` + creates a `SiteBrandVersion` snapshot (max 20 kept), clears `draftConfig`, and invalidates the 5s server cache (`GET /site/config` sets `Cache-Control: public, max-age=30, stale-while-revalidate=60`).
3. **What Requires Static Rebuild (`POST /super-admin/brand/rebuild`)**:
   - Runtime updates take effect within ~30s for colors, buttons, header style, logo/favicon, footer, contact details, offers/banners visibility, and feature toggles.
   - Build-time SEO `<title>`, `<meta description>`, `<meta og:image>` inside statically exported `.html` files are generated by `generateMetadata()` in `layout.tsx` via `getStaticSiteConfig()`. Click **"Rebuild Static Site"** (requires `CLIENT_DEPLOY_HOOK_URL` set on the server) after changing `shopName`, `tagline`, or `ogImageUrl` to refresh crawler-visible HTML tags.

---

## 6. New Client White-Label Onboarding Checklist

1. **Databases**: Create a dedicated Neon PostgreSQL database (`DATABASE_URL`) and run `npx prisma migrate deploy` inside `mishtibag-Server`.
2. **Cloudinary**: Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER`.
3. **Deploy Server (Vercel)**: Configure all server env vars (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `FRONTEND_URL`, `BACKEND_URL`, `ADMIN_*`, `CRON_SECRET`, `BACKUP_HEARTBEAT_TOKEN`, optional `CLIENT_DEPLOY_HOOK_URL` pointing to the client Vercel Deploy Hook).
4. **Deploy Client (Vercel Static Export)**: Set `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_SITE_URL`, and optional `NEXT_PUBLIC_META_PIXEL_ID`.
5. **Bootstrap Super Admin**: Create a `User` row with `role = 'SUPER_ADMIN'` (bcrypt password), sign in via `/admin/login` (automatically redirects to `/sa-console`), and immediately enable TOTP 2FA on the **Versions, Rebuild & Security** tab.
6. **Configure Brand**: Upload logo, favicon, and OG image; customize store identity, colors, corner radius, button style, and feature flags; preview on device; publish; then trigger a static rebuild so SEO metadata reflects the new shop name.
