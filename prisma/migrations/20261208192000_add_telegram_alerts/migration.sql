-- AlterTable
ALTER TABLE "site_settings" ADD COLUMN     "telegramAlertsEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "telegramExtraChatIds" TEXT NOT NULL DEFAULT '';

-- CreateIndex
CREATE INDEX "notification_logs_channel_createdAt_idx" ON "notification_logs"("channel", "createdAt");

-- CreateIndex
CREATE INDEX "notification_logs_orderId_type_channel_status_idx" ON "notification_logs"("orderId", "type", "channel", "status");
