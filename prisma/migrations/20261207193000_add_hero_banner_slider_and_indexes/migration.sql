-- AlterTable
ALTER TABLE "banners" ADD COLUMN     "altText" TEXT,
ADD COLUMN     "altTextEn" TEXT,
ADD COLUMN     "endsAt" TIMESTAMP(3),
ADD COLUMN     "mobileImagePublicId" TEXT,
ADD COLUMN     "mobileImageUrl" TEXT,
ADD COLUMN     "startsAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "site_settings" ADD COLUMN     "bannerAutoplayEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "bannerAutoplaySeconds" INTEGER NOT NULL DEFAULT 3;

-- CreateIndex
CREATE INDEX "banners_sortOrder_idx" ON "banners"("sortOrder");

-- CreateIndex
CREATE INDEX "banners_isActive_sortOrder_idx" ON "banners"("isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "banners_startsAt_endsAt_idx" ON "banners"("startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "coupons_isActive_createdAt_idx" ON "coupons"("isActive", "createdAt");

-- CreateIndex
CREATE INDEX "delivery_zones_isActive_sortOrder_idx" ON "delivery_zones"("isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "offers_isActive_createdAt_idx" ON "offers"("isActive", "createdAt");

-- CreateIndex
CREATE INDEX "offers_startsAt_endsAt_idx" ON "offers"("startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "products_sortOrder_idx" ON "products"("sortOrder");

-- CreateIndex
CREATE INDEX "products_isActive_sortOrder_idx" ON "products"("isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "testimonials_isActive_sortOrder_idx" ON "testimonials"("isActive", "sortOrder");

