-- CreateEnum
CREATE TYPE "MovementKind" AS ENUM ('ADJUSTMENT', 'SALE', 'REFUND');

-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "onHand" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "kind" "MovementKind" NOT NULL,
    "delta" INTEGER NOT NULL,
    "balance" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "receiptId" TEXT,
    "requestId" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "spentOn" DATE NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMPTZ(3),
    "voidedBy" TEXT,
    "voidReason" TEXT,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StockMovement_businessId_branchId_at_idx" ON "StockMovement"("businessId", "branchId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_businessId_branchId_requestId_key" ON "StockMovement"("businessId", "branchId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_businessId_branchId_receiptId_itemId_kind_key" ON "StockMovement"("businessId", "branchId", "receiptId", "itemId", "kind");

-- CreateIndex
CREATE INDEX "Expense_businessId_branchId_spentOn_idx" ON "Expense"("businessId", "branchId", "spentOn");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_businessId_branchId_requestId_key" ON "Expense"("businessId", "branchId", "requestId");

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_businessId_branchId_itemId_fkey" FOREIGN KEY ("businessId", "branchId", "itemId") REFERENCES "MenuItem"("businessId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_businessId_actorId_fkey" FOREIGN KEY ("businessId", "actorId") REFERENCES "Membership"("businessId", "userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_businessId_branchId_receiptId_fkey" FOREIGN KEY ("businessId", "branchId", "receiptId") REFERENCES "Receipt"("businessId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_businessId_branchId_fkey" FOREIGN KEY ("businessId", "branchId") REFERENCES "Branch"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_businessId_actorId_fkey" FOREIGN KEY ("businessId", "actorId") REFERENCES "Membership"("businessId", "userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_businessId_voidedBy_fkey" FOREIGN KEY ("businessId", "voidedBy") REFERENCES "Membership"("businessId", "userId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MenuItem" ADD CHECK ("onHand" >= 0);
ALTER TABLE "StockMovement"
  ADD CHECK ("balance" >= 0 AND "delta" <> 0 AND length(trim("reason")) > 0),
  ADD CHECK (
    ("kind" = 'ADJUSTMENT' AND "receiptId" IS NULL) OR
    ("kind" = 'SALE' AND "delta" < 0 AND "receiptId" IS NOT NULL) OR
    ("kind" = 'REFUND' AND "delta" > 0 AND "receiptId" IS NOT NULL)
  );
ALTER TABLE "Expense" ADD CHECK ("amount" > 0),
  ADD CHECK (("voidedAt" IS NULL AND "voidedBy" IS NULL AND "voidReason" IS NULL)
    OR ("voidedAt" IS NOT NULL AND "voidedBy" IS NOT NULL AND "voidReason" IS NOT NULL AND length(trim("voidReason")) > 0));
