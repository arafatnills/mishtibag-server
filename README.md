# Mishtibag — E-Commerce Backend & Storefront

**Tagline:** Pure Goodness, Naturally Yours  
**Categories:** Mango (আম), Khejur Gur / Patali Gur (খেজুরের গুড়), Modhu / Honey (মধু)  
**Target Market:** Bangladesh (BDT ৳, 64 Districts & 495 Thanas/Upazilas, COD + Manual bKash)

---

## Architecture

- **`mishtibag-Server/`**: Express 5 + TypeScript + Prisma 7 (PostgreSQL) + Zod + JWT + Multer/Cloudinary + Helmet + CORS + Rate Limiting, bundled with `tsup` and deployable on Vercel (`vercel.json`).
- **`mishtibag-Client/`**: Next.js 16 (App Router, `output: "export"` static generation) + Tailwind CSS v4 + shadcn/ui (Radix UI) + TanStack Query + Zustand (localStorage cart) + React Hook Form + Zod + Recharts.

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
- `FRONTEND_URL` — Allowed CORS origin(s), comma-separated (e.g. `http://localhost:3000,https://mishtibag.com`)
- `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` — Initial admin account seeded on startup/seed
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER` — Image uploads
- `VERCEL_DEPLOY_HOOK_URL` (optional) — Deploy hook triggered from Admin Settings to rebuild the static frontend

### 2. Install, Generate Prisma Client, Push Schema & Seed

```bash
npm install
npx prisma generate
npx prisma db push
npm run seed
```

`npm run seed` seeds:
- Admin account (`ADMIN_EMAIL` / `ADMIN_PASSWORD`)
- All 64 districts and 495 thanas/upazilas of Bangladesh (`prisma/data/bd-locations.json`)
- Default delivery zones (Rajshahi ৳60, Dhaka ৳80, Rest of Bangladesh ৳130)
- Site settings (including bKash number/instructions & free delivery threshold)
- 3 categories (আম, খেজুরের গুড়, মধু)
- 7 sample products including **খাঁটি খেজুরের পাটালি গুড় (৳399/kg)** with the **Buy 5 get 1 free** offer
- Sample coupon (`MISHTI10`), hero banners, and customer testimonials

### 3. Run & Build

```bash
npm run dev          # Development server (port 5000)
npm run type:check   # TypeScript check
npm run lint:check   # Biome lint
npm run build        # tsup bundle -> dist/server.js
npm start            # Run production bundle
```

---

## Frontend Setup (`mishtibag-Client`)

### 1. Environment Variables
Create `.env.local` or `.env`:

```env
NEXT_PUBLIC_API_BASE_URL=http://localhost:5000/api/v1
NEXT_PUBLIC_SITE_URL=https://mishtibag.com
```

### 2. Run & Static Export Build

```bash
cd mishtibag-Client
pnpm install
pnpm dev             # Development server (port 3000)
pnpm build           # Static export -> out/
```

### Static Generation & Newly Added Products Strategy
`mishtibag-Client` uses `output: "export"` with zero SSR/server runtime features:
1. **Build-time SSG**: Public routes (`/`, `/categories/[slug]`, `/products/[slug]`, `/sitemap.xml`, `/robots.txt`) fetch catalog data from `NEXT_PUBLIC_API_BASE_URL` at build time via `generateStaticParams`.
2. **Client Hydration**: TanStack Query hydrates product prices, stock, banners, offers, and settings on the client so stock and prices remain fresh after deployment.
### 3. Post-build Fallback & Rebuild
   - Products added after the last static build can be viewed immediately via the client-side fallback route `/products/view?slug=<slug>`.
   - To generate permanent static HTML & update `sitemap.xml` for new products, configure `VERCEL_DEPLOY_HOOK_URL` in the server `.env` and click **"স্ট্যাটিক সাইট রিবিল্ড (Vercel)"** inside `/admin/settings`.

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
