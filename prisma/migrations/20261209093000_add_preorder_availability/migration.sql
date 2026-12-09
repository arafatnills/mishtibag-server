-- CreateEnum
CREATE TYPE "AvailabilityStatus" AS ENUM ('AVAILABLE', 'PRE_ORDER', 'COMING_SOON', 'OUT_OF_SEASON');

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "availabilityStatus" "AvailabilityStatus" NOT NULL DEFAULT 'AVAILABLE';

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "expectedDeliveryFrom" TIMESTAMP(3),
ADD COLUMN     "expectedDeliveryTo" TIMESTAMP(3),
ADD COLUMN     "isPreOrder" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "availabilityStatus" "AvailabilityStatus" NOT NULL DEFAULT 'AVAILABLE',
ADD COLUMN     "expectedDeliveryFrom" TIMESTAMP(3),
ADD COLUMN     "expectedDeliveryTo" TIMESTAMP(3),
ADD COLUMN     "preOrderLimit" INTEGER,
ADD COLUMN     "preOrderNote" TEXT,
ADD COLUMN     "preOrderNoteEn" TEXT,
ADD COLUMN     "preOrderRemaining" INTEGER,
ADD COLUMN     "seasonEndsAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "orders_isPreOrder_idx" ON "orders"("isPreOrder");

-- CreateIndex
CREATE INDEX "products_availabilityStatus_idx" ON "products"("availabilityStatus");

-- CreateIndex
CREATE INDEX "products_isActive_availabilityStatus_idx" ON "products"("isActive", "availabilityStatus");
