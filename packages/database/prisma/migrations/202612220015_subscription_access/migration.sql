ALTER TABLE "Business" ADD COLUMN "graceDays" INTEGER NOT NULL DEFAULT 0 CHECK ("graceDays" BETWEEN 0 AND 90);
ALTER TABLE "SubscriptionInvoice"
  ADD COLUMN "requestedPlanId" TEXT REFERENCES "Plan"("id") ON DELETE RESTRICT,
  ADD COLUMN "requestedPlanVersion" INTEGER,
  ADD CONSTRAINT "requested_plan_pair" CHECK (("requestedPlanId" IS NULL) = ("requestedPlanVersion" IS NULL));
