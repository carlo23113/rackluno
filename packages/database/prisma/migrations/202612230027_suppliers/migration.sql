CREATE TABLE "Supplier" (
  "id" TEXT PRIMARY KEY,
  "businessId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "contact" TEXT NOT NULL DEFAULT '',
  "phone" TEXT NOT NULL DEFAULT '',
  "email" TEXT NOT NULL DEFAULT '',
  "address" TEXT NOT NULL DEFAULT '',
  "notes" TEXT NOT NULL DEFAULT '',
  "version" INTEGER NOT NULL DEFAULT 0,
  "archived" BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE ("businessId","branchId","id"),
  FOREIGN KEY ("businessId","branchId") REFERENCES "Branch" ("businessId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Supplier_branch_name" ON "Supplier" ("businessId","branchId",lower("name"));

ALTER TABLE "MenuItem" ADD COLUMN "supplierId" TEXT,
  ADD FOREIGN KEY ("businessId","branchId","supplierId") REFERENCES "Supplier" ("businessId","branchId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockMovement" ADD COLUMN "supplierId" TEXT,
  ADD COLUMN "supplierName" TEXT,
  ADD FOREIGN KEY ("businessId","branchId","supplierId") REFERENCES "Supplier" ("businessId","branchId","id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "StockMovement_delivery" CHECK (
    ("supplierId" IS NULL AND "supplierName" IS NULL) OR
    ("supplierId" IS NOT NULL AND "supplierName" IS NOT NULL AND "kind" = 'ADJUSTMENT' AND "delta" > 0)
  );
