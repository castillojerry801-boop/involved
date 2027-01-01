-- Additive migration: progression_config
-- Stores per-user workout progression settings (global pause, per-exercise overrides).
-- Run via: npx prisma migrate deploy (preview) or npx prisma db push (local dev).
-- Do NOT run against production without coordinating a deploy.

CREATE TABLE progression_config (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID        NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  paused               BOOLEAN     NOT NULL DEFAULT false,
  paused_exercise_ids  TEXT[]      NOT NULL DEFAULT '{}',
  default_increment_kg DECIMAL(5,2),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT progression_config_user_id_key UNIQUE (user_id)
);

-- RLS: users can only read and write their own config row.
ALTER TABLE progression_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY "progression_config: users own data"
  ON progression_config
  FOR ALL
  USING  (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());
