# Super Admin Layer & Site Mode Architecture

This document describes the isolated **Super Admin** security layer, authentication hardening, emergency CLI controls, and **Site Mode (`LIVE` / `SUSPENDED`)** circuit breaker across **mishtibag-Server** and **mishtibag-Client**.

---

## 1. Hidden Route & Zero Bundle Leakage

- **Hidden Client Route**: `/sa-7b9d4f2e1c`
  - Source: `mishtibag-Client/src/app/(super-admin)/sa-7b9d4f2e1c/page.tsx`
  - Indexed controls: `noindex, nofollow, nocache` via `(super-admin)/layout.tsx`.
  - **Isolation**: The route path and all Super Admin code/copy live strictly inside the `(super-admin)` route group and are excluded from `robots.txt`, `sitemap.xml`, shop admin sidebars, `LoginForm`, `ConsentBanner`, `MetaPixelTracker`, `SiteConfigProvider`, and shared storefront chunks.

---

## 2. Isolated Authentication, 2FA & Session Lifecycle

- **Creation Only via CLI** (no public/HTTP registration):
  ```bash
  cd mishtibag-Server
  npm run super-admin:create -- --email owner@example.com --name "Owner" --password "<strong-12+-char-password>"
  # Rotate password later:
  npm run super-admin:create -- --email owner@example.com --password "<new-strong-password>" --rotate-password
  ```
  - Enforces minimum 12 characters with uppercase, lowercase, digit, and special character; rejects common patterns; refuses duplicate runs without `--rotate-password`; never prints passwords or hashes.
- **Role & Endpoint Separation**:
  - `POST /api/v1/auth/login` (public/shop admin login) rejects `Role.SUPER_ADMIN`.
  - Super Admin authenticates strictly at `POST /api/v1/super-admin/auth/login`.
  - Separate secrets (`SUPER_ADMIN_JWT_SECRET`, `SUPER_ADMIN_REFRESH_SECRET` in `mishtibag-Server/src/app/config/index.ts`), distinct `tokenType: "super_admin"` claim, short expiry (`15m` access, `4h` refresh with atomic DB `refreshTokenVersion` rotation).
  - Client session tokens live only in **in-memory state + `sessionStorage`** (never `localStorage`), with a 15-minute client inactivity auto-signout.
- **Mandatory TOTP 2FA & Single-Use Recovery Codes**:
  - First-login requires 2FA enrollment (`requires2faEnrollment` -> scoped `super_admin_enroll` token restricted to `/super-admin/auth/2fa/setup` & `enable`; cannot access dashboard routes and cannot re-run `setup` once enabled).
  - `twoFactorSecret` is encrypted at rest with **AES-256-GCM** using `SUPER_ADMIN_ENCRYPTION_KEY` and a fresh random 12-byte IV per write.
  - Verification follows **RFC 6238** SHA-1 TOTP with `+/- 1` step window (`30s` period) and tracks `lastUsedTotpStep` in DB to reject replay within used windows.
  - Enabling 2FA or regenerating recovery codes generates 8 single-use codes (`XXXXX-XXXXX`) hashed with per-code `scrypt` salt, displayed **once**.
- **Lockout & 404 Masking**:
  - 5 consecutive failed credential / TOTP / recovery attempts lock the account for **15 minutes** (`lockedUntil`) and return generic `401 Invalid credentials`.
  - Every `/super-admin/*` route except `POST /api/v1/super-admin/auth/login` answers unauthenticated, malformed, `ADMIN`, `CUSTOMER`, enrollment-scoped, or stale-token callers with the **exact same `404` payload and headers** as an unknown Express route, while logging `SUPER_ADMIN_UNAUTHORIZED_ATTEMPT` in `audit_logs` (with zero secrets).
  - Normal shop admin APIs reject `SUPER_ADMIN` tokens, **except** the Meta Pixel endpoints (`GET /status`, `GET /logs`, `PATCH /settings`, `POST /test` under `/api/v1/admin/tracking/meta/*`) which allow `auth(Role.ADMIN, Role.SUPER_ADMIN)` cleanly.

---

## 3. Site Mode (`LIVE` / `SUSPENDED`) & Gate Behavior

- **Public Status Endpoint**: `GET /api/v1/site/status`
  - Works even while `SUSPENDED`; rate-limited cleanly for polling (`600 req/min/IP`, `Cache-Control: public, max-age=5, must-revalidate`).
  - Returns `{ mode, suspended, title, titleEn, message, messageEn, contactPhone, contactWhatsapp, shopName, shopNameEn, updatedAt }` (never returns `suspendedReason`).
  - **Fail-open** if DB read throws. Server memory cache TTL is `5s` (cleared immediately on mode update).
- **Super Admin Mode Switch**: `PUT /api/v1/super-admin/site/mode`
  - Switching to `SUSPENDED` requires typed confirmation (`confirmText: "SUSPEND"`).
  - Strips HTML tags and enforces length limits on bilingual titles/messages and internal reason; records an immutable `AuditLog` entry.
- **Emergency CLI**:
  ```bash
  cd mishtibag-Server
  npm run site:mode -- suspended --message "জরুরি রক্ষণাবেক্ষণের জন্য সাময়িকভাবে বন্ধ আছে" --reason "emergency-ops"
  npm run site:mode -- live
  ```
- **Server Gate (`siteOffGate`)**:
  - When `SUSPENDED`, customer-facing routes return `HTTP 503` `{ success: false, code: "SITE_SUSPENDED", title, titleEn, message, messageEn }` **with CORS headers** for allowed client origins.
  - Always operational while `SUSPENDED`: `GET /health`, `GET /api/v1/health`, `GET /api/v1/site/status`, `GET /api/v1/site/config`, `/api/v1/webhooks/*`, `/api/v1/cron/*`, `/api/v1/super-admin/*`, `ADMIN` login/refresh/routes (including authenticated `ADMIN` requests on shared `/products`, `/categories`, `/settings`, `/banners`, `/locations`), and `OPTIONS` preflight; genuine unknown routes continue returning `404`.
- **Client `SiteStatusGate` & Admin Banner**:
  - Wraps customer storefront routes in `src/app/(public)/(marketing)/layout.tsx`; unmounts storefront children and blocks ConsentBanner/Meta Pixel completely when `SUSPENDED`.
  - Pre-paint script in `layout.tsx` `<head>` applies cached status from `localStorage` (`5m` TTL) via `html[data-site-status="suspended"]` CSS to avoid storefront flash without hydration warnings.
  - Polls `/site/status` every `60s`, refreshes on `focus`/`online`, flips immediately if any API response returns `503 SITE_SUSPENDED`, and fails open on `/site/status` errors or timeouts.
  - Shop Admin (`DashboardShell`) remains accessible and shows a slim non-overlapping warning banner while suspended.

---

## 4. Additive Database Migration

- Local migration created at `mishtibag-Server/prisma/migrations/20261210200000_harden_super_admin_site_mode/migration.sql` (purely additive `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` on `users` and `site_brands`).
- Tested locally against fresh PostgreSQL (PGlite) with all 12 migrations applied cleanly; **not yet applied to production**. Run `npx prisma migrate deploy` when ready to ship.
