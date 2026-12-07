# Hero Banner Slider & Numbered URL Pagination

This document describes the admin-managed **Hero Banner Slider** and **Numbered URL-Based Pagination** implemented across `mishtibag-Server` and `mishtibag-Client`.

---

## 1. Hero Banner Slider

### Database Schema (Additive)
In `mishtibag-Server/prisma/schema/setting.prisma`:
- **`Banner` additions**:
  - `mobileImageUrl`, `mobileImagePublicId` (optional separate mobile banner asset on Cloudinary)
  - `altText`, `altTextEn` (accessibility image alt text in Bangla/English)
  - `startsAt`, `endsAt` (optional schedule window dates)
  - Indexes: `@@index([sortOrder])`, `@@index([isActive, sortOrder])`, `@@index([startsAt, endsAt])`
- **`SiteSetting` additions**:
  - `bannerAutoplayEnabled` (Boolean, default `true`)
  - `bannerAutoplaySeconds` (Int, default `3`, allowed range `2..10`)

### Image Dimension Guidance
- **Desktop banner**: `1600×600px` (landscape), JPG/PNG/WebP.
- **Mobile banner (optional)**: `800×900px` (portrait/compact crop). Falls back to desktop image if omitted.
- Cloudinary URLs are automatically transformed on the storefront using `f_auto,q_auto,w_<width>` with responsive `<picture>` `<source>` breakpoints.
- Admin uploads warn if file size exceeds `1.5 MB`.

### API Endpoints (`/api/v1/banners`)
- **`GET /api/v1/banners`** (Public, `Cache-Control: public, max-age=30, stale-while-revalidate=60`):
  - Returns active banners inside their `[startsAt, endsAt]` schedule window ordered by `sortOrder ASC, id ASC`, stripped of admin-only fields, plus `{ autoplay: { enabled, seconds } }`.
- **Admin-only (`auth(Role.ADMIN)`)**:
  - `GET /api/v1/banners/admin/all` — Paginated banner list (`page`, `limit`, `search`, `status=all|active|inactive|scheduled|expired`).
  - `GET /api/v1/banners/admin/:id` — Single banner details.
  - `POST /api/v1/banners` — Multipart (`image`, optional `mobileImage`, JSON `data`), enforces max 10 banners.
  - `PATCH /api/v1/banners/:id` — Partial update (preserves omitted fields; `mobileImageUrl: null` clears and removes Cloudinary mobile asset).
  - `PATCH /api/v1/banners/admin/reorder` (and `/reorder`) — Atomic `$transaction` updating `sortOrder`.
  - `PATCH /api/v1/banners/admin/autoplay` — Updates `bannerAutoplayEnabled` and `bannerAutoplaySeconds` (`2..10`).
  - `DELETE /api/v1/banners/:id` — Deletes banner record and desktop/mobile Cloudinary assets.

### Storefront Behaviour (`HeroBannerSlider`)
- Fetches live banners on the client via TanStack Query (`usePublicBanners`) with matching aspect-ratio skeleton and static hero fallback when empty/errored.
- **1 active banner**: Static hero (no dots, no arrows, no autoplay timer).
- **2+ active banners**: Auto-scrolls every 3 seconds (or configured interval), pausing automatically on hover, focus, touch drag, hidden browser tab, offscreen intersection, and `prefers-reduced-motion: reduce`. Supports swipe gestures, desktop arrows, and Left/Right arrow keys.

### Admin UI (`/admin/settings?tab=banners`)
- Slider Autoplay Settings card (`enabled` switch + interval seconds `2–10`).
- Live search & status filter (`All / Active / Inactive / Scheduled / Expired`), numbered pagination (`bannerPage`), active switch, schedule badge (`Live / Scheduled / Expired / Inactive`), Move Up/Down reordering, Edit modal with live Desktop/Mobile preview, and Delete confirmation dialog.

---

## 2. Reusable Numbered URL-Based Pagination

### API Convention
Every growable list endpoint uses Prisma DB `skip`/`take`, safe bounded `limit`, deterministic tiebreaker sorting (`{ id: "asc" | "desc" }`), and returns:
```json
{
  "success": true,
  "data": [...],
  "meta": { "page": 1, "limit": 12, "total": 48, "totalPages": 4 }
}
```
Covered modules:
- **Public**: `GET /products`, `GET /offers`, `GET /orders/track`, `GET /locations/districts` (optional pagination)
- **Admin**: `/orders/admin/all`, `/products/admin/all`, `/categories/admin/all`, `/offers/admin/all`, `/coupons/admin/all`, `/delivery/admin/zones`, `/customers/admin/all`, `/customers/admin/:phone/orders`, `/contacts/admin/all`, `/testimonials/admin/all`, `/admin/abandoned-carts`, `/banners/admin/all`, `/admin/notifications/whatsapp/logs`, `/admin/tracking/meta/logs`, `/payments/admin/all`.

### Storefront & Admin Client UI
- **Fixed page sizes** live in [`src/lib/pagination.ts`](../../mishtibag-Client/src/lib/pagination.ts) (`PAGINATION_LIMITS`). There is no page-size dropdown or "X of Y" total summary.
- **Range helper**: `buildPaginationRange(currentPage, totalPages)` renders `‹ Previous 1 2 3 … 12 Next ›` with current page highlighted in `#0A7D35`, Bangla digits in Bangla mode, real `<Link>` anchors preserving filters and omitting `?page=1`, compact mobile view, and `>= 44px` tap targets (`src/components/ui/pagination-nav.tsx`).
- Filter/search/sort changes reset pagination to page 1; invalid or out-of-range `?page` values are clamped safely, while TanStack Query `placeholderData: keepPreviousData` prevents layout flicker during page transitions.
