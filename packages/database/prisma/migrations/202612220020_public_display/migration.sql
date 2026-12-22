CREATE TABLE "PublicDisplay" (
  "businessId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  CONSTRAINT "PublicDisplay_pkey" PRIMARY KEY ("businessId", "branchId"),
  CONSTRAINT "PublicDisplay_businessId_branchId_fkey"
    FOREIGN KEY ("businessId", "branchId") REFERENCES "Branch"("businessId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PublicDisplay_key_key" ON "PublicDisplay"("key");
