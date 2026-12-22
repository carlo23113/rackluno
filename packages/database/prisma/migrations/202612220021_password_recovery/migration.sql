ALTER TABLE "User"
  ADD COLUMN "resetDigest" TEXT,
  ADD COLUMN "resetExpiresAt" TIMESTAMPTZ(3);

CREATE UNIQUE INDEX "User_resetDigest_key" ON "User"("resetDigest");

CREATE TABLE "PasswordEvent" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "action" TEXT NOT NULL,
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "PasswordEvent_userId_at_idx" ON "PasswordEvent"("userId", "at");
