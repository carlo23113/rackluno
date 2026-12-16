-- CreateTable
CREATE TABLE "FloorTable" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "hourly" INTEGER NOT NULL,
    "maintenance" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "FloorTable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlaySession" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "tableId" TEXT NOT NULL,
    "hourly" INTEGER NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "stoppedAt" TIMESTAMPTZ(3),
    "finalFee" BIGINT,
    "settledAt" TIMESTAMPTZ(3),

    CONSTRAINT "PlaySession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlayPause" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "endedAt" TIMESTAMPTZ(3),

    CONSTRAINT "PlayPause_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FloorTable_businessId_branchId_id_key" ON "FloorTable"("businessId", "branchId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FloorTable_businessId_branchId_name_key" ON "FloorTable"("businessId", "branchId", "name");

-- CreateIndex
CREATE INDEX "PlaySession_businessId_branchId_tableId_idx" ON "PlaySession"("businessId", "branchId", "tableId");

-- CreateIndex
CREATE UNIQUE INDEX "PlaySession_businessId_branchId_id_key" ON "PlaySession"("businessId", "branchId", "id");

-- CreateIndex
CREATE INDEX "PlayPause_businessId_branchId_sessionId_idx" ON "PlayPause"("businessId", "branchId", "sessionId");

-- AddForeignKey
ALTER TABLE "FloorTable" ADD CONSTRAINT "FloorTable_businessId_branchId_fkey" FOREIGN KEY ("businessId", "branchId") REFERENCES "Branch"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaySession" ADD CONSTRAINT "PlaySession_businessId_branchId_tableId_fkey" FOREIGN KEY ("businessId", "branchId", "tableId") REFERENCES "FloorTable"("businessId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayPause" ADD CONSTRAINT "PlayPause_businessId_branchId_sessionId_fkey" FOREIGN KEY ("businessId", "branchId", "sessionId") REFERENCES "PlaySession"("businessId", "branchId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Stopping freezes the price but keeps the table reserved until settlement.
CREATE UNIQUE INDEX "one_unsettled_session" ON "PlaySession" ("tableId") WHERE "settledAt" IS NULL;
CREATE UNIQUE INDEX "one_active_pause" ON "PlayPause" ("sessionId") WHERE "endedAt" IS NULL;
ALTER TABLE "FloorTable" ADD CHECK ("hourly" > 0);
ALTER TABLE "PlaySession" ADD CHECK ("hourly" > 0 AND "finalFee" >= 0),
  ADD CHECK (("stoppedAt" IS NULL) = ("finalFee" IS NULL)),
  ADD CHECK ("stoppedAt" >= "startedAt"),
  ADD CHECK ("settledAt" IS NULL OR ("stoppedAt" IS NOT NULL AND "settledAt" >= "stoppedAt"));
ALTER TABLE "PlayPause" ADD CHECK ("endedAt" >= "startedAt");
