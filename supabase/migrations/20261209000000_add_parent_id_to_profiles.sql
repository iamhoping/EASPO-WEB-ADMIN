ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS parent_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_parent_parent_id_unique
  ON public.profiles (LOWER(BTRIM(parent_id)))
  WHERE role = 'PARENT' AND NULLIF(BTRIM(parent_id), '') IS NOT NULL;
