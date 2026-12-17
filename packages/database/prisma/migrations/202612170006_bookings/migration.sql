-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'CUSTOMER';

-- AlterTable
ALTER TABLE "Membership" ADD COLUMN     "discountPercent" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PlaySession" ADD COLUMN     "customerId" TEXT,
ADD COLUMN     "discountPercent" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "Reservation" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "tableId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "cancelledAt" TIMESTAMPTZ(3),
    "sessionId" TEXT,

    CONSTRAINT "Reservation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Reservation_businessId_branchId_customerId_endsAt_idx" ON "Reservation"("businessId", "branchId", "customerId", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "Reservation_businessId_branchId_sessionId_key" ON "Reservation"("businessId", "branchId", "sessionId");

-- AddForeignKey
ALTER TABLE "PlaySession" ADD CONSTRAINT "PlaySession_businessId_customerId_fkey" FOREIGN KEY ("businessId", "customerId") REFERENCES "Membership"("businessId", "userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_businessId_branchId_tableId_fkey" FOREIGN KEY ("businessId", "branchId", "tableId") REFERENCES "FloorTable"("businessId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_businessId_customerId_fkey" FOREIGN KEY ("businessId", "customerId") REFERENCES "Membership"("businessId", "userId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_businessId_branchId_sessionId_fkey" FOREIGN KEY ("businessId", "branchId", "sessionId") REFERENCES "PlaySession"("businessId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Half-open windows allow a new booking exactly when the previous one ends.
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "Reservation"
  ADD CHECK ("endsAt" > "startsAt"),
  ADD CHECK ("cancelledAt" IS NULL OR "sessionId" IS NULL),
  ADD CONSTRAINT "reservation_no_overlap" EXCLUDE USING gist (
    "businessId" WITH =, "branchId" WITH =, "tableId" WITH =,
    tstzrange("startsAt", "endsAt", '[)') WITH &&
  ) WHERE ("cancelledAt" IS NULL);
ALTER TABLE "Membership" ADD CHECK ("discountPercent" BETWEEN 0 AND 100 AND
  ("discountPercent" = 0 OR "role"::text = 'CUSTOMER'));
ALTER TABLE "PlaySession" ADD CHECK ("discountPercent" BETWEEN 0 AND 100 AND
  ("discountPercent" = 0 OR "customerId" IS NOT NULL));
