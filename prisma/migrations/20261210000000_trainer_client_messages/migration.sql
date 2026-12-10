-- CreateTable
CREATE TABLE "trainer_client_threads" (
    "id" UUID NOT NULL,
    "trainer_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "trainer_client_threads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trainer_client_messages" (
    "id" UUID NOT NULL,
    "thread_id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trainer_client_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "trainer_client_threads_trainer_id_client_id_key" ON "trainer_client_threads"("trainer_id", "client_id");

-- CreateIndex
CREATE INDEX "trainer_client_threads_trainer_id_idx" ON "trainer_client_threads"("trainer_id");

-- CreateIndex
CREATE INDEX "trainer_client_threads_client_id_idx" ON "trainer_client_threads"("client_id");

-- CreateIndex
CREATE INDEX "trainer_client_messages_thread_id_created_at_idx" ON "trainer_client_messages"("thread_id", "created_at");

-- CreateIndex
CREATE INDEX "trainer_client_messages_thread_id_read_at_idx" ON "trainer_client_messages"("thread_id", "read_at");

-- AddForeignKey
ALTER TABLE "trainer_client_threads" ADD CONSTRAINT "trainer_client_threads_trainer_id_fkey" FOREIGN KEY ("trainer_id") REFERENCES "trainer_profiles"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trainer_client_threads" ADD CONSTRAINT "trainer_client_threads_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trainer_client_messages" ADD CONSTRAINT "trainer_client_messages_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "trainer_client_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trainer_client_messages" ADD CONSTRAINT "trainer_client_messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS: server-only tables — no client role may read or write rows directly.
--
-- Role summary:
--   postgres / service_role  rolbypassrls = t → bypasses RLS; Prisma connects
--                            via DATABASE_URL as this role and is unaffected.
--   authenticated            subject to policies below (none defined = default-deny)
--   anon                     REVOKE removes the auto-granted table privileges so
--                            PostgREST returns "permission denied", not an empty set
--
-- All access control for these tables is enforced at the API layer:
--   - Trainer reads/writes: assertTrainerClientAccess() (active relationship check)
--   - Client reads/writes: TrainerClientRelationship.status = 'active' AND revokedAt IS NULL
-- Direct reads or writes by any Supabase client role are therefore unconditionally denied.

ALTER TABLE "trainer_client_threads"  ENABLE ROW LEVEL SECURITY;
ALTER TABLE "trainer_client_messages" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "trainer_client_threads"  FROM anon, authenticated;
REVOKE ALL ON TABLE "trainer_client_messages" FROM anon, authenticated;
