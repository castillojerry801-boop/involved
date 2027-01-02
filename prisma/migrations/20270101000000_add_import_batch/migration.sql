-- Migration: add_import_batch
-- Adds the import_batches table and import tracking columns to workouts.
-- DO NOT APPLY TO PRODUCTION until the deployment is ready.
-- Run with: npx prisma migrate deploy (after setting DATABASE_URL and DIRECT_URL)

-- 1. Add 'imported' to the WorkoutSource enum
ALTER TYPE "WorkoutSource" ADD VALUE IF NOT EXISTS 'imported';

-- 2. Create the import_batches table
CREATE TABLE IF NOT EXISTS "import_batches" (
  "id"             TEXT         NOT NULL,
  "user_id"        UUID         NOT NULL,
  "source"         VARCHAR(20)  NOT NULL,
  "status"         VARCHAR(20)  NOT NULL DEFAULT 'pending',
  "total_workouts" INTEGER      NOT NULL DEFAULT 0,
  "imported_count" INTEGER      NOT NULL DEFAULT 0,
  "skipped_count"  INTEGER      NOT NULL DEFAULT 0,
  "error_count"    INTEGER      NOT NULL DEFAULT 0,
  "next_chunk"     INTEGER      NOT NULL DEFAULT 0,
  "last_chunk_hash" VARCHAR(64),
  "last_chunk_result" JSONB,
  "errors"         JSONB,
  "created_at"     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  "completed_at"   TIMESTAMPTZ,
  CONSTRAINT "import_batches_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "import_batches_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "profiles"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "import_batches_user_id_created_at_idx"
  ON "import_batches"("user_id", "created_at");

ALTER TABLE "import_batches" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "import_batches: users own data"
  ON "import_batches"
  FOR SELECT
  USING (user_id = auth.uid());

-- Only the server role may mutate lifecycle/receipt state; client REST writes
-- must not bypass the transaction protocol.
REVOKE INSERT, UPDATE, DELETE ON "import_batches" FROM anon, authenticated;

-- 3. Add import columns to workouts (additive only — nullable, no default change)
ALTER TABLE "workouts" ADD COLUMN IF NOT EXISTS "import_batch_id" TEXT;
ALTER TABLE "workouts" ADD COLUMN IF NOT EXISTS "import_source_id" VARCHAR(32);

ALTER TABLE "workouts"
  ADD CONSTRAINT "workouts_import_batch_id_fkey"
  FOREIGN KEY ("import_batch_id") REFERENCES "import_batches"("id") ON DELETE SET NULL
  NOT VALID;

ALTER TABLE "workouts"
  VALIDATE CONSTRAINT "workouts_import_batch_id_fkey";

CREATE INDEX IF NOT EXISTS "workouts_import_batch_id_idx"
  ON "workouts"("import_batch_id");

ALTER TABLE "workouts" ADD COLUMN IF NOT EXISTS "import_content_hash" VARCHAR(32);

-- 4. Partial unique index for idempotent duplicate prevention.
--    A NULL import_source_id means it is a regular (non-imported) workout;
--    PostgreSQL UNIQUE allows multiple NULLs, so this only enforces uniqueness
--    among rows where import_source_id is explicitly set.
CREATE UNIQUE INDEX IF NOT EXISTS "workout_import_dedup_idx"
  ON "workouts"("user_id", "import_source_id")
  WHERE "import_source_id" IS NOT NULL;
