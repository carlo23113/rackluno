ALTER TABLE "Membership" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true,
  ADD CONSTRAINT "Membership_owner_active" CHECK ("active" OR "role" <> 'OWNER');
