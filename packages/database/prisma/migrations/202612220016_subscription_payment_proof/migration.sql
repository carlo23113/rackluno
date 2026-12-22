CREATE UNIQUE INDEX "SubscriptionInvoice_businessId_id_key" ON "SubscriptionInvoice" ("businessId","id");

CREATE TABLE "SubscriptionPaymentProof" (
  "id" TEXT PRIMARY KEY,
  "businessId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "submittedBy" TEXT NOT NULL,
  "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "method" TEXT NOT NULL CHECK ("method" IN ('GCash','Maya','Bank transfer')),
  "reference" TEXT NOT NULL CHECK (length("reference") BETWEEN 3 AND 80),
  "screenshot" BYTEA NOT NULL CHECK (octet_length("screenshot") BETWEEN 1 AND 5242880),
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "reviewedBy" TEXT REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "reviewedAt" TIMESTAMPTZ(3),
  "rejection" TEXT,
  FOREIGN KEY ("businessId","invoiceId") REFERENCES "SubscriptionInvoice"("businessId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
  FOREIGN KEY ("businessId","submittedBy") REFERENCES "Membership"("businessId","userId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK (("status"='PENDING' AND "reviewedBy" IS NULL AND "reviewedAt" IS NULL AND "rejection" IS NULL)
    OR ("status" IN ('APPROVED','REJECTED') AND "reviewedBy" IS NOT NULL AND "reviewedBy"<>"submittedBy" AND "reviewedAt" IS NOT NULL
      AND ("status"='REJECTED')=("rejection" IS NOT NULL)))
);
CREATE INDEX "SubscriptionPaymentProof_businessId_invoiceId_submittedAt_idx"
  ON "SubscriptionPaymentProof" ("businessId","invoiceId","submittedAt");
CREATE UNIQUE INDEX "one_live_proof_per_invoice" ON "SubscriptionPaymentProof" ("invoiceId") WHERE "status" <> 'REJECTED';
CREATE UNIQUE INDEX "one_live_payment_reference" ON "SubscriptionPaymentProof" ("method", upper(replace("reference",' ',''))) WHERE "status" <> 'REJECTED';
