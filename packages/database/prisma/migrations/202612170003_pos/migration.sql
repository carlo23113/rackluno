-- CreateEnum
CREATE TYPE "Tender" AS ENUM ('CASH', 'GCASH', 'MAYA', 'CARD');

-- CreateEnum
CREATE TYPE "PaymentSource" AS ENUM ('MANUAL', 'GATEWAY');

-- CreateTable
CREATE TABLE "MenuItem" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price" INTEGER NOT NULL,

    CONSTRAINT "MenuItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderLine" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "addedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMPTZ(3),

    CONSTRAINT "OrderLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shift" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "openedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(3),
    "opening" BIGINT NOT NULL,
    "counted" BIGINT,

    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Receipt" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "checkoutKey" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "issuedAt" TIMESTAMPTZ(3) NOT NULL,
    "branchName" TEXT NOT NULL,
    "tableName" TEXT NOT NULL,
    "cashier" TEXT NOT NULL,
    "fee" BIGINT NOT NULL,
    "total" BIGINT NOT NULL,
    "refundShiftId" TEXT,
    "refundedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "method" "Tender" NOT NULL,
    "amount" BIGINT NOT NULL,
    "source" "PaymentSource" NOT NULL DEFAULT 'MANUAL',
    "gatewayConfirmation" TEXT,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MenuItem_businessId_branchId_id_key" ON "MenuItem"("businessId", "branchId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MenuItem_businessId_branchId_name_key" ON "MenuItem"("businessId", "branchId", "name");

-- CreateIndex
CREATE INDEX "OrderLine_businessId_branchId_sessionId_idx" ON "OrderLine"("businessId", "branchId", "sessionId");

-- CreateIndex
CREATE INDEX "Shift_businessId_branchId_userId_openedAt_idx" ON "Shift"("businessId", "branchId", "userId", "openedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Shift_businessId_branchId_id_key" ON "Shift"("businessId", "branchId", "id");

-- CreateIndex
CREATE INDEX "Receipt_businessId_branchId_shiftId_idx" ON "Receipt"("businessId", "branchId", "shiftId");

-- CreateIndex
CREATE INDEX "Receipt_businessId_branchId_refundShiftId_idx" ON "Receipt"("businessId", "branchId", "refundShiftId");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_businessId_branchId_id_key" ON "Receipt"("businessId", "branchId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_businessId_branchId_sessionId_key" ON "Receipt"("businessId", "branchId", "sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_businessId_branchId_checkoutKey_key" ON "Receipt"("businessId", "branchId", "checkoutKey");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_businessId_branchId_receiptId_method_key" ON "Payment"("businessId", "branchId", "receiptId", "method");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_businessId_branchId_gatewayConfirmation_key" ON "Payment"("businessId", "branchId", "gatewayConfirmation");

-- AddForeignKey
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_businessId_branchId_fkey" FOREIGN KEY ("businessId", "branchId") REFERENCES "Branch"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderLine" ADD CONSTRAINT "OrderLine_businessId_branchId_itemId_fkey" FOREIGN KEY ("businessId", "branchId", "itemId") REFERENCES "MenuItem"("businessId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderLine" ADD CONSTRAINT "OrderLine_businessId_branchId_sessionId_fkey" FOREIGN KEY ("businessId", "branchId", "sessionId") REFERENCES "PlaySession"("businessId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_businessId_branchId_fkey" FOREIGN KEY ("businessId", "branchId") REFERENCES "Branch"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_businessId_userId_fkey" FOREIGN KEY ("businessId", "userId") REFERENCES "Membership"("businessId", "userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_businessId_branchId_sessionId_fkey" FOREIGN KEY ("businessId", "branchId", "sessionId") REFERENCES "PlaySession"("businessId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_businessId_branchId_shiftId_fkey" FOREIGN KEY ("businessId", "branchId", "shiftId") REFERENCES "Shift"("businessId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_businessId_branchId_refundShiftId_fkey" FOREIGN KEY ("businessId", "branchId", "refundShiftId") REFERENCES "Shift"("businessId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_businessId_branchId_receiptId_fkey" FOREIGN KEY ("businessId", "branchId", "receiptId") REFERENCES "Receipt"("businessId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "one_open_shift" ON "Shift"("businessId","branchId","userId") WHERE "closedAt" IS NULL;
ALTER TABLE "MenuItem" ADD CHECK ("price" > 0);
ALTER TABLE "OrderLine" ADD CHECK ("price" > 0 AND "quantity" > 0);
ALTER TABLE "Shift" ADD CHECK ("opening" >= 0 AND "counted" >= 0),
  ADD CHECK (("closedAt" IS NULL) = ("counted" IS NULL));
ALTER TABLE "Receipt" ADD CHECK ("fee" >= 0 AND "total" >= "fee"),
  ADD CHECK (("refundedAt" IS NULL) = ("refundShiftId" IS NULL));
ALTER TABLE "Payment" ADD CHECK ("amount" > 0),
  ADD CHECK (("source" = 'MANUAL') = ("gatewayConfirmation" IS NULL));
