-- Additive, nullable snapshot metadata. Old clients and existing rows keep working.
ALTER TABLE public.workout_exercises ADD COLUMN IF NOT EXISTS sequencing_group VARCHAR(40);
ALTER TABLE public.template_exercises ADD COLUMN IF NOT EXISTS sequencing_group VARCHAR(40);
