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
