-- CreateEnum
CREATE TYPE "check_in_cadence" AS ENUM ('weekly', 'biweekly', 'monthly', 'one_time');

-- CreateEnum
CREATE TYPE "check_in_status" AS ENUM ('scheduled', 'submitted', 'reviewed', 'paused', 'skipped');

-- CreateTable
CREATE TABLE "check_in_schedules" (
    "id"              UUID                NOT NULL,
    "relationship_id" UUID                NOT NULL,
    "trainer_id"      UUID                NOT NULL,
    "client_id"       UUID                NOT NULL,
    "cadence"         "check_in_cadence"  NOT NULL,
    "next_due_date"   DATE                NOT NULL,
    "paused_at"       TIMESTAMPTZ(3),
    "created_at"      TIMESTAMP(3)        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at"      TIMESTAMP(3)        NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "check_in_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "check_ins" (
    "id"                   UUID               NOT NULL,
    "schedule_id"          UUID               NOT NULL,
    "relationship_id"      UUID               NOT NULL,
    "trainer_id"           UUID               NOT NULL,
    "client_id"            UUID               NOT NULL,
    "due_date"             DATE               NOT NULL,
    "status"               "check_in_status"  NOT NULL DEFAULT 'scheduled',
    "went_well"            TEXT,
    "got_in_the_way"       TEXT,
    "wants_help_with"      TEXT,
    "submitted_at"         TIMESTAMPTZ(3),
    "reviewed_at"          TIMESTAMPTZ(3),
    "reviewed_by_user_id"  UUID,
    "created_at"           TIMESTAMP(3)       NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at"           TIMESTAMP(3)       NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "check_ins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "check_in_schedules_relationship_id_key"  ON "check_in_schedules"("relationship_id");
CREATE INDEX        "check_in_schedules_client_id_idx"        ON "check_in_schedules"("client_id");
CREATE INDEX        "check_in_schedules_trainer_id_idx"       ON "check_in_schedules"("trainer_id");
CREATE INDEX        "check_ins_client_id_due_date_idx"        ON "check_ins"("client_id", "due_date");
CREATE INDEX        "check_ins_trainer_id_idx"                ON "check_ins"("trainer_id");
CREATE UNIQUE INDEX "check_ins_schedule_id_due_date_key"      ON "check_ins"("schedule_id", "due_date");

-- AddForeignKey
ALTER TABLE "check_in_schedules" ADD CONSTRAINT "check_in_schedules_relationship_id_fkey"
  FOREIGN KEY ("relationship_id") REFERENCES "trainer_client_relationships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "check_ins" ADD CONSTRAINT "check_ins_schedule_id_fkey"
  FOREIGN KEY ("schedule_id") REFERENCES "check_in_schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "check_ins" ADD CONSTRAINT "check_ins_relationship_id_fkey"
  FOREIGN KEY ("relationship_id") REFERENCES "trainer_client_relationships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS: server-only access; service role bypasses RLS
REVOKE ALL ON TABLE "public"."check_in_schedules" FROM PUBLIC, anon, authenticated;
ALTER TABLE "public"."check_in_schedules" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."check_ins" FROM PUBLIC, anon, authenticated;
ALTER TABLE "public"."check_ins" ENABLE ROW LEVEL SECURITY;
