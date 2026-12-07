-- CreateEnum
CREATE TYPE "TrackingStatus" AS ENUM ('SENT', 'FAILED', 'SKIPPED');

-- AlterTable (additive, with safe default for existing rows)
ALTER TABLE "site_settings"
ADD COLUMN "metaTrackingEnabled" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "tracking_logs" (
    "id" TEXT NOT NULL,
    "eventName" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "orderId" TEXT,
    "status" "TrackingStatus" NOT NULL,
    "httpStatus" INTEGER,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tracking_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tracking_logs_eventName_eventId_key" ON "tracking_logs"("eventName", "eventId");

-- CreateIndex
CREATE INDEX "tracking_logs_eventName_idx" ON "tracking_logs"("eventName");

-- CreateIndex
CREATE INDEX "tracking_logs_orderId_idx" ON "tracking_logs"("orderId");

-- CreateIndex
CREATE INDEX "tracking_logs_createdAt_idx" ON "tracking_logs"("createdAt");

-- AddForeignKey
ALTER TABLE "tracking_logs"
ADD CONSTRAINT "tracking_logs_orderId_fkey"
FOREIGN KEY ("orderId") REFERENCES "orders"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
