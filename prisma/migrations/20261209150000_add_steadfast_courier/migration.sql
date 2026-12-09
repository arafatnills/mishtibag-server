-- CreateEnum
CREATE TYPE "CourierEventSource" AS ENUM ('BOOKING', 'REFRESH', 'WEBHOOK', 'PICKUP_REQUEST', 'RETURN_REQUEST');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "bookedByAdminId" TEXT,
ADD COLUMN     "consignmentId" TEXT,
ADD COLUMN     "courierBookedAt" TIMESTAMP(3),
ADD COLUMN     "courierBookingLockUntil" TIMESTAMP(3),
ADD COLUMN     "courierCodAmount" INTEGER,
ADD COLUMN     "courierError" TEXT,
ADD COLUMN     "courierLastRaw" JSONB,
ADD COLUMN     "courierNeedsAttention" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "courierProvider" TEXT,
ADD COLUMN     "courierStatus" TEXT,
ADD COLUMN     "courierStatusUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "trackingCode" TEXT;

-- AlterTable
ALTER TABLE "site_settings" ADD COLUMN     "courierEnabled" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "courier_events" (
    "id" TEXT NOT NULL,
    "orderId" TEXT,
    "source" "CourierEventSource" NOT NULL,
    "status" TEXT,
    "eventKey" TEXT,
    "processingStatus" TEXT NOT NULL DEFAULT 'PROCESSED',
    "note" TEXT,
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "courier_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courier_fraud_cache" (
    "phone" TEXT NOT NULL,
    "riskLevel" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "totalParcels" INTEGER,
    "deliveredCount" INTEGER,
    "cancelledCount" INTEGER,
    "successRate" DOUBLE PRECISION,
    "rawResponse" JSONB NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "courier_fraud_cache_pkey" PRIMARY KEY ("phone")
);

-- CreateIndex
CREATE UNIQUE INDEX "courier_events_eventKey_key" ON "courier_events"("eventKey");

-- CreateIndex
CREATE INDEX "courier_events_orderId_idx" ON "courier_events"("orderId");

-- CreateIndex
CREATE INDEX "courier_events_createdAt_idx" ON "courier_events"("createdAt");

-- CreateIndex
CREATE INDEX "courier_events_orderId_createdAt_idx" ON "courier_events"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "courier_fraud_cache_fetchedAt_idx" ON "courier_fraud_cache"("fetchedAt");

-- CreateIndex
CREATE INDEX "orders_courierStatus_idx" ON "orders"("courierStatus");

-- CreateIndex
CREATE INDEX "orders_consignmentId_idx" ON "orders"("consignmentId");

-- CreateIndex
CREATE INDEX "orders_trackingCode_idx" ON "orders"("trackingCode");

-- CreateIndex
CREATE INDEX "orders_courierNeedsAttention_idx" ON "orders"("courierNeedsAttention");

-- AddForeignKey
ALTER TABLE "courier_events" ADD CONSTRAINT "courier_events_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
