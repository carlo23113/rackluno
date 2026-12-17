ALTER TABLE "PlaySession"
  ADD COLUMN "plannedEnd" TIMESTAMPTZ(3),
  ADD COLUMN "transferredAt" TIMESTAMPTZ(3),
  ADD CONSTRAINT "positive_play_window" CHECK ("plannedEnd" > "startedAt"),
  ADD CONSTRAINT "valid_table_arrival" CHECK ("transferredAt" >= "startedAt");
