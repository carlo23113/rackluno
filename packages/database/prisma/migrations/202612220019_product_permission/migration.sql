-- Preserve the catalog access formerly included in register administration.
UPDATE "Membership"
SET "permissions" = array_append("permissions", 'PRODUCTS'),
    "accessVersion" = "accessVersion" + 1
WHERE "customPermissions"
  AND "role" IN ('MANAGER', 'CASHIER', 'STAFF')
  AND "permissions" @> ARRAY['OPERATIONS', 'REGISTER_ADMIN']::text[]
  AND NOT ('PRODUCTS' = ANY("permissions"));
