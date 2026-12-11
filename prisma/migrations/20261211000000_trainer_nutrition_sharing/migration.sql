CREATE TABLE IF NOT EXISTS public.trainer_nutrition_sharing (
  relationship_id uuid PRIMARY KEY REFERENCES public.trainer_client_relationships(id) ON DELETE CASCADE
);
ALTER TABLE public.trainer_nutrition_sharing ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trainer_nutrition_sharing FROM PUBLIC, anon, authenticated;
