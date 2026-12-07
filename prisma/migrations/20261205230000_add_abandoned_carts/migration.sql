-- CreateEnum
CREATE TYPE "AbandonedCartStatus" AS ENUM ('ACTIVE', 'CONTACTED', 'RECOVERED', 'EXPIRED');

-- CreateTable
CREATE TABLE "abandoned_carts" (
    "id" TEXT NOT NULL,
    "clientToken" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "name" TEXT,
    "districtName" TEXT,
    "thanaName" TEXT,
    "items" JSONB NOT NULL,
    "subtotal" INTEGER NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'bn',
    "utmSource" TEXT,
    "status" "AbandonedCartStatus" NOT NULL DEFAULT 'ACTIVE',
    "contactedAt" TIMESTAMP(3),
    "adminNote" TEXT,
    "recoveredOrderId" TEXT,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "abandoned_carts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "abandoned_carts_clientToken_key" ON "abandoned_carts"("clientToken");

-- CreateIndex
CREATE INDEX "abandoned_carts_phone_idx" ON "abandoned_carts"("phone");

-- CreateIndex
CREATE INDEX "abandoned_carts_status_idx" ON "abandoned_carts"("status");

-- CreateIndex
CREATE INDEX "abandoned_carts_lastActivityAt_idx" ON "abandoned_carts"("lastActivityAt");
