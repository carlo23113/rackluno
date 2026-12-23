-- NULL preserves unknown costs for legacy products and existing orders.
ALTER TABLE "MenuItem"
  ADD COLUMN "purchaseCost" INTEGER,
  ADD CONSTRAINT "MenuItem_purchaseCost_range" CHECK ("purchaseCost" BETWEEN 0 AND 100000000);
ALTER TABLE "OrderLine"
  ADD COLUMN "purchaseCost" INTEGER,
  ADD CONSTRAINT "OrderLine_purchaseCost_range" CHECK ("purchaseCost" BETWEEN 0 AND 100000000);
