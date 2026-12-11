-- CreateTable
CREATE TABLE "trainer_client_intakes" (
    "id" UUID NOT NULL,
    "relationship_id" UUID NOT NULL,
    "trainer_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "intro" TEXT,
    "goals" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "training_experience" VARCHAR(30),
    "equipment" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "available_days" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "movements_to_avoid" TEXT,
    "starting_weight_kg" DECIMAL(6,2),
    "measurements" JSONB,
    "submitted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "trainer_client_intakes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "trainer_client_intakes_relationship_id_key" ON "trainer_client_intakes"("relationship_id");

-- CreateIndex
CREATE INDEX "trainer_client_intakes_trainer_id_idx" ON "trainer_client_intakes"("trainer_id");

-- CreateIndex
CREATE INDEX "trainer_client_intakes_client_id_idx" ON "trainer_client_intakes"("client_id");

-- AddForeignKey
ALTER TABLE "trainer_client_intakes" ADD CONSTRAINT "trainer_client_intakes_relationship_id_fkey" FOREIGN KEY ("relationship_id") REFERENCES "trainer_client_relationships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Revoke direct table access; server-side service role bypasses RLS
REVOKE ALL ON TABLE "public"."trainer_client_intakes" FROM anon, authenticated;
ALTER TABLE "public"."trainer_client_intakes" ENABLE ROW LEVEL SECURITY;
