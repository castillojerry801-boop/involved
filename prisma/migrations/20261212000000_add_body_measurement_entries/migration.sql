-- CreateTable: trainer_measurement_consents (server-only consent table)
CREATE TABLE "trainer_measurement_consents" (
    "relationship_id"    UUID    NOT NULL,
    "measurement_sharing" BOOLEAN NOT NULL DEFAULT false,
    "trainer_can_log"    BOOLEAN NOT NULL DEFAULT false,
    "granted_at"         TIMESTAMPTZ(3),
    "revoked_at"         TIMESTAMPTZ(3),

    CONSTRAINT "trainer_measurement_consents_pkey" PRIMARY KEY ("relationship_id")
);

-- AddForeignKey
ALTER TABLE "trainer_measurement_consents"
  ADD CONSTRAINT "trainer_measurement_consents_relationship_id_fkey"
  FOREIGN KEY ("relationship_id") REFERENCES "trainer_client_relationships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS: revoke direct access; server-side service role bypasses RLS
REVOKE ALL ON TABLE "public"."trainer_measurement_consents" FROM PUBLIC, anon, authenticated;
ALTER TABLE "public"."trainer_measurement_consents" ENABLE ROW LEVEL SECURITY;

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
REVOKE ALL ON TABLE "public"."body_measurement_entries" FROM PUBLIC, anon, authenticated;
ALTER TABLE "public"."body_measurement_entries" ENABLE ROW LEVEL SECURITY;
