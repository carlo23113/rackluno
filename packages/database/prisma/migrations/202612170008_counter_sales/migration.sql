ALTER TABLE "Receipt" ALTER COLUMN "sessionId" DROP NOT NULL,
  ADD CONSTRAINT "Receipt_counter_fee" CHECK ("sessionId" IS NOT NULL OR "fee" = 0);

ALTER TABLE "OrderLine" ALTER COLUMN "sessionId" DROP NOT NULL,
  ADD COLUMN "receiptId" TEXT,
  ADD CONSTRAINT "OrderLine_parent" CHECK (num_nonnulls("sessionId", "receiptId") = 1),
  ADD CONSTRAINT "OrderLine_businessId_branchId_receiptId_fkey"
    FOREIGN KEY ("businessId", "branchId", "receiptId")
    REFERENCES "Receipt" ("businessId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "OrderLine_businessId_branchId_receiptId_idx"
  ON "OrderLine" ("businessId", "branchId", "receiptId");
