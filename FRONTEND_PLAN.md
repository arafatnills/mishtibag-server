# Mishtibag Frontend Plan (Implemented)

## Stack
- Next.js 16 App Router (`output: "export"`, `images.unoptimized: true`, `trailingSlash: true`)
- TypeScript (strict), Tailwind CSS v4 (CSS-first `@theme` in `src/app/globals.css`), shadcn/ui (`radix-nova`)
- TanStack Query v5, Zustand v5 (`localStorage` cart persistence), React Hook Form + Zod v4, Recharts, Lucide React

## Brand Theme Tokens
- Primary Red: `#BB020E` (dark `#8F000A`, tint `#FDECEE`)
- Secondary Green: `#2D620B` (hover `#234818`, tint `#EAF4E4`)
- Accents: Mango `#FC9B04`, Honey `#F2A516`, Gur `#882D04`, Cream `#FFF8EC`, Border `#EADFD3`
- Fonts: `Hind_Siliguri` (Bangla/body) + `Poppins` (English headings) via `next/font/google`

## Implemented Routes
- **Public Store**: `/`, `/shop`, `/categories/[slug]`, `/products/[slug]`, `/products/view`, `/offers`, `/cart`, `/checkout`, `/order-success`, `/track-order`, `/about`, `/contact`, `/delivery-policy`, `/return-policy`, `/terms`, `/privacy`
- **Auth**: `/admin/login`, `/login`
- **Admin Panel** (`/admin/*`, guarded by `AuthGuard` + `RoleGuard`):
  - `/admin` — Dashboard (sales stats, 14-day revenue chart, low-stock alerts, top products, recent orders)
  - `/admin/orders` — Order list, filters, detail view, status timeline, bKash TrxID verification, printable invoice
  - `/admin/products` — Products & variants CRUD, Cloudinary multi-image upload/delete
  - `/admin/categories` — Categories CRUD & image upload
  - `/admin/offers` — Quantity offers (Buy X Get Y) & Coupons CRUD
  - `/admin/delivery` — Delivery zones & 64-district charge overrides
  - `/admin/settings` — Site settings, bKash config, hero banners, Vercel rebuild trigger
  - `/admin/engagement` — Customer testimonials & contact messages
  - `/admin/customers` — Order-derived customer directory & order history
  - `/admin/account` — Admin profile & password change
