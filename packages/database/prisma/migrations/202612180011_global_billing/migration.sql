ALTER TABLE "Business" ADD COLUMN "pricing" JSONB NOT NULL DEFAULT '{}',
 ADD COLUMN "pricingVersion" INTEGER NOT NULL DEFAULT 0;
-- Preserve the most widely used table policy. Equal counts sort by JSON text.
UPDATE "Business" b SET "pricing"=chosen."pricing"
FROM (
 SELECT DISTINCT ON ("businessId") "businessId","pricing",count(*) AS uses
 FROM "FloorTable" WHERE NOT "archived"
 GROUP BY "businessId","pricing"
 ORDER BY "businessId",uses DESC,"pricing"::text ASC
) chosen WHERE chosen."businessId"=b.id;
ALTER TABLE "Audit" ALTER COLUMN "branchId" DROP NOT NULL;
