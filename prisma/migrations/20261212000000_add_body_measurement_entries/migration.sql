-- AlterTable: add measurement sharing flags to trainer_client_relationships
ALTER TABLE "trainer_client_relationships"
  ADD COLUMN "measurement_sharing" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "trainer_can_log"     BOOLEAN NOT NULL DEFAULT false;

-- CreateTable: body_measurement_entries
CREATE TABLE "body_measurement_entries" (
    "id"               UUID NOT NULL,
    "user_id"          UUID NOT NULL,
    "logged_by_user_id" UUID NOT NULL,
    "relationship_id"  UUID,
    "date"             DATE NOT NULL,
    "weight_kg"        DECIMAL(6,2),
    "chest_cm"         DECIMAL(6,2),
    "waist_cm"         DECIMAL(6,2),
    "hips_cm"          DECIMAL(6,2),
    "created_at"       TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "body_measurement_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "body_measurement_entries_user_id_date_idx" ON "body_measurement_entries"("user_id", "date");
CREATE INDEX "body_measurement_entries_relationship_id_idx" ON "body_measurement_entries"("relationship_id");

-- AddForeignKey
ALTER TABLE "body_measurement_entries"
  ADD CONSTRAINT "body_measurement_entries_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "body_measurement_entries"
  ADD CONSTRAINT "body_measurement_entries_logged_by_user_id_fkey"
  FOREIGN KEY ("logged_by_user_id") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "body_measurement_entries"
  ADD CONSTRAINT "body_measurement_entries_relationship_id_fkey"
  FOREIGN KEY ("relationship_id") REFERENCES "trainer_client_relationships"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- RLS: revoke direct access; server-side service role bypasses RLS
REVOKE ALL ON TABLE "public"."body_measurement_entries" FROM anon, authenticated;
ALTER TABLE "public"."body_measurement_entries" ENABLE ROW LEVEL SECURITY;
