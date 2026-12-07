-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('SENT', 'FAILED', 'SKIPPED');

-- AlterTable (additive, with safe defaults for existing rows)
ALTER TABLE "site_settings"
ADD COLUMN "whatsappAlertsEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "whatsappExtraNumbers" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "notification_logs" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'NEW_ORDER',
    "channel" TEXT NOT NULL DEFAULT 'WHATSAPP',
    "orderId" TEXT,
    "orderNumber" TEXT,
    "status" "NotificationStatus" NOT NULL,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "providerMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notification_logs_orderId_idx" ON "notification_logs"("orderId");

-- CreateIndex
CREATE INDEX "notification_logs_createdAt_idx" ON "notification_logs"("createdAt");

-- CreateIndex (prevent duplicate SENT alerts for the same order)
CREATE UNIQUE INDEX "notification_logs_one_sent_per_order_idx"
ON "notification_logs"("orderId", "type", "channel")
WHERE "status" = 'SENT' AND "orderId" IS NOT NULL;

-- AddForeignKey
ALTER TABLE "notification_logs"
ADD CONSTRAINT "notification_logs_orderId_fkey"
FOREIGN KEY ("orderId") REFERENCES "orders"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
