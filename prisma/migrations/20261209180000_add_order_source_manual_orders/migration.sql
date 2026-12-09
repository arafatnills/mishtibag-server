-- CreateEnum (additive, idempotent)
DO $$
BEGIN
    CREATE TYPE "OrderSource" AS ENUM ('WEBSITE', 'FACEBOOK', 'WHATSAPP', 'PHONE', 'OTHER');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END
$$;

-- AlterTable
ALTER TABLE "orders"
ADD COLUMN IF NOT EXISTS "orderSource" "OrderSource" NOT NULL DEFAULT 'WEBSITE',
ADD COLUMN IF NOT EXISTS "createdByAdminId" TEXT;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "orders_orderSource_idx" ON "orders"("orderSource");
