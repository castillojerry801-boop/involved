-- Private launch-promotion storage. Data API clients must not be able to read
-- or write shipping information; Prisma server routes enforce authorization.
CREATE TABLE "shirt_promotions" (
  "id" VARCHAR(32) PRIMARY KEY,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "capacity" INTEGER NOT NULL DEFAULT 15,
  "claimed_count" INTEGER NOT NULL DEFAULT 0,
  "opened_at" TIMESTAMPTZ(3),
  "closed_at" TIMESTAMPTZ(3),
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "shirt_promotion_capacity_check" CHECK ("claimed_count" >= 0 AND "capacity" >= "claimed_count")
);
CREATE TABLE "shirt_claims" (
  "id" UUID PRIMARY KEY,
  "user_id" UUID NOT NULL UNIQUE REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "purchase_key" VARCHAR(255) NOT NULL UNIQUE,
  "email" VARCHAR(254),
  "full_name" VARCHAR(100) NOT NULL,
  "shirt_size" VARCHAR(8) NOT NULL,
  "address_line1" VARCHAR(150) NOT NULL,
  "address_line2" VARCHAR(150),
  "city" VARCHAR(100) NOT NULL,
  "state" VARCHAR(2) NOT NULL,
  "zip" VARCHAR(10) NOT NULL,
  "country" VARCHAR(2) NOT NULL DEFAULT 'US',
  "status" VARCHAR(20) NOT NULL DEFAULT 'claimed',
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "shirt_claim_status_check" CHECK ("status" IN ('claimed', 'preparing', 'shipped')),
  CONSTRAINT "shirt_claim_country_check" CHECK ("country" = 'US')
);
CREATE INDEX "shirt_claims_status_created_at_idx" ON "shirt_claims"("status","created_at");
ALTER TABLE "shirt_promotions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "shirt_claims" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "shirt_promotions", "shirt_claims" FROM PUBLIC, anon, authenticated;
INSERT INTO "shirt_promotions" ("id", "updated_at") VALUES ('launch-shirt', CURRENT_TIMESTAMP);
