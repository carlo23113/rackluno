ALTER TABLE "User" ADD COLUMN "platformOwner" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Business"
  ADD COLUMN "subscriptionVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "plan" TEXT,
  ADD COLUMN "subscriptionStatus" TEXT NOT NULL DEFAULT 'UNASSIGNED',
  ADD COLUMN "monthlyPrice" INTEGER,
  ADD COLUMN "nextBill" TEXT,
  ADD CONSTRAINT "subscription_valid" CHECK (
    ("subscriptionStatus" = 'UNASSIGNED' AND "plan" IS NULL AND "monthlyPrice" IS NULL AND "nextBill" IS NULL)
    OR ("subscriptionStatus" IN ('TRIAL','ACTIVE','PAUSED','CANCELLED') AND "plan" IS NOT NULL AND "monthlyPrice" IS NOT NULL AND "monthlyPrice" >= 0 AND "nextBill" IS NOT NULL)
  );

CREATE TABLE "SubscriptionInvoice" (
  "id" TEXT PRIMARY KEY,
  "businessId" TEXT NOT NULL REFERENCES "Business"("id") ON DELETE RESTRICT,
  "plan" TEXT NOT NULL,
  "amount" INTEGER NOT NULL CHECK ("amount" > 0),
  "due" TEXT NOT NULL,
  "issuedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "status" TEXT NOT NULL DEFAULT 'OPEN' CHECK ("status" IN ('OPEN','PAID','VOID')),
  "paidAt" TIMESTAMPTZ(3),
  CONSTRAINT "payment_status" CHECK (("status" = 'PAID') = ("paidAt" IS NOT NULL))
);
CREATE UNIQUE INDEX "one_live_invoice" ON "SubscriptionInvoice" ("businessId","due") WHERE "status" <> 'VOID';

CREATE TABLE "PlatformAudit" (
  "id" TEXT PRIMARY KEY,
  "businessId" TEXT NOT NULL REFERENCES "Business"("id") ON DELETE RESTRICT,
  "actorId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT,
  "action" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "PlatformAudit_businessId_at_idx" ON "PlatformAudit"("businessId","at");
