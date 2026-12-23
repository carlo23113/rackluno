ALTER TABLE "MenuItem"
  ADD COLUMN "lowStockThreshold" INTEGER NOT NULL DEFAULT 5,
  ADD CONSTRAINT "MenuItem_lowStockThreshold_range"
    CHECK ("lowStockThreshold" BETWEEN 0 AND 1000000);
