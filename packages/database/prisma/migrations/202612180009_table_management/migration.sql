ALTER TABLE "FloorTable"
 ADD COLUMN "archived" BOOLEAN NOT NULL DEFAULT false,
 ADD COLUMN "room" TEXT NOT NULL DEFAULT 'Main hall',
 ADD COLUMN "posX" INTEGER,
 ADD COLUMN "posY" INTEGER,
 ADD COLUMN "rotation" INTEGER NOT NULL DEFAULT 0 CHECK ("rotation" BETWEEN 0 AND 359),
 ADD CHECK (("posX" IS NULL) = ("posY" IS NULL) AND "posX" BETWEEN 0 AND 1060 AND "posY" BETWEEN 0 AND 100000);

CREATE TABLE "TableCategory" (
 "id" TEXT PRIMARY KEY, "businessId" TEXT NOT NULL, "branchId" TEXT NOT NULL,
 "name" TEXT NOT NULL, "hourly" INTEGER NOT NULL CHECK ("hourly" BETWEEN 1 AND 100000000),
 "version" INTEGER NOT NULL DEFAULT 0,
 UNIQUE ("businessId","branchId","name"),
 FOREIGN KEY ("businessId","branchId") REFERENCES "Branch"("businessId","id") ON UPDATE CASCADE ON DELETE RESTRICT
);
INSERT INTO "TableCategory" ("id","businessId","branchId","name","hourly")
 SELECT gen_random_uuid()::text,"businessId","branchId","category",mode() WITHIN GROUP (ORDER BY hourly)
 FROM "FloorTable" GROUP BY "businessId","branchId","category";

CREATE TABLE "TableVisit" (
 "id" TEXT PRIMARY KEY, "businessId" TEXT NOT NULL, "branchId" TEXT NOT NULL,
 "tableId" TEXT NOT NULL, "sessionId" TEXT NOT NULL,
 "enteredAt" TIMESTAMPTZ(3) NOT NULL, "leftAt" TIMESTAMPTZ(3) NOT NULL,
 CHECK ("leftAt">="enteredAt"),
 FOREIGN KEY ("businessId","branchId","tableId") REFERENCES "FloorTable"("businessId","branchId","id") ON UPDATE CASCADE ON DELETE RESTRICT,
 FOREIGN KEY ("businessId","branchId","sessionId") REFERENCES "PlaySession"("businessId","branchId","id") ON UPDATE CASCADE ON DELETE RESTRICT
);
CREATE INDEX "TableVisit_businessId_branchId_tableId_enteredAt_idx" ON "TableVisit"("businessId","branchId","tableId","enteredAt");
CREATE INDEX "TableVisit_businessId_branchId_sessionId_idx" ON "TableVisit"("businessId","branchId","sessionId");
