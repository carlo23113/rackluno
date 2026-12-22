-- Preserve previously uploaded bytes. New menus use only a built-in illustration.
ALTER TABLE "MenuItem"
  ADD COLUMN "thumbnail" TEXT NOT NULL DEFAULT 'auto',
  ADD CONSTRAINT "MenuItem_thumbnail_check"
    CHECK ("thumbnail" IN ('auto', 'food', 'drink', 'snacks', 'water', 'coffee', 'beer', 'item'));
