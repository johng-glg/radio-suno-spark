-- ============ workout_batches ============
CREATE TABLE public.workout_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  class_type text NOT NULL,
  segment text NOT NULL DEFAULT 'main' CHECK (segment IN ('warmup','main','cooldown')),
  bpm_min integer NOT NULL CHECK (bpm_min BETWEEN 30 AND 240),
  bpm_max integer NOT NULL CHECK (bpm_max BETWEEN 30 AND 240),
  genres text[] NOT NULL DEFAULT '{}',
  vocal_mode text NOT NULL DEFAULT 'instrumental' CHECK (vocal_mode IN ('instrumental','vocals')),
  length_seconds integer NOT NULL DEFAULT 210 CHECK (length_seconds BETWEEN 10 AND 600),
  quantity integer NOT NULL DEFAULT 3 CHECK (quantity BETWEEN 1 AND 20),
  extra_direction text,
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (bpm_min <= bpm_max)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workout_batches TO authenticated;
GRANT ALL ON public.workout_batches TO service_role;
ALTER TABLE public.workout_batches ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage workout batches" ON public.workout_batches
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

-- ============ workout_tracks ============
CREATE TABLE public.workout_tracks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES public.workout_batches(id) ON DELETE RESTRICT,
  title text NOT NULL,
  class_type text NOT NULL,
  segment text NOT NULL DEFAULT 'main' CHECK (segment IN ('warmup','main','cooldown')),
  genre text NOT NULL,
  target_bpm integer NOT NULL CHECK (target_bpm BETWEEN 30 AND 240),
  measured_bpm numeric,
  bpm_source text CHECK (bpm_source IN ('estimated','tap','manual','no_beat')),
  vocal_mode text NOT NULL DEFAULT 'instrumental' CHECK (vocal_mode IN ('instrumental','vocals')),
  requested_length_seconds integer NOT NULL CHECK (requested_length_seconds BETWEEN 10 AND 600),
  actual_duration_seconds numeric,
  prompt text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','queued','generating','ready','failed')),
  review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','approved','rejected')),
  error text,
  attempts integer NOT NULL DEFAULT 0,
  storage_path text,
  notes text,
  provider text,
  model_id text,
  provider_plan text,
  provider_request_id text,
  generated_at timestamptz,
  started_at timestamptz,
  next_attempt_at timestamptz,
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workout_tracks_batch_id_idx ON public.workout_tracks (batch_id);
CREATE INDEX workout_tracks_status_idx ON public.workout_tracks (status, created_at);
CREATE INDEX workout_tracks_review_idx ON public.workout_tracks (class_type, segment, review_status);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workout_tracks TO authenticated;
GRANT ALL ON public.workout_tracks TO service_role;
ALTER TABLE public.workout_tracks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage workout tracks" ON public.workout_tracks
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE TRIGGER update_workout_tracks_updated_at
  BEFORE UPDATE ON public.workout_tracks
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Hard cap: a batch can never hold more than 20 tracks, whoever inserts them.
CREATE OR REPLACE FUNCTION public.workout_enforce_batch_cap()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  PERFORM 1 FROM public.workout_batches WHERE id = NEW.batch_id FOR UPDATE;
  SELECT count(*) INTO v_count FROM public.workout_tracks WHERE batch_id = NEW.batch_id;
  IF v_count >= 20 THEN
    RAISE EXCEPTION 'A workout batch is limited to 20 tracks';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER workout_tracks_batch_cap
  BEFORE INSERT ON public.workout_tracks
  FOR EACH ROW EXECUTE FUNCTION public.workout_enforce_batch_cap();

-- ============ workout_sets ============
CREATE TABLE public.workout_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  class_type text NOT NULL,
  target_minutes integer NOT NULL CHECK (target_minutes BETWEEN 1 AND 180),
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workout_sets TO authenticated;
GRANT ALL ON public.workout_sets TO service_role;
ALTER TABLE public.workout_sets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage workout sets" ON public.workout_sets
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE TABLE public.workout_set_tracks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  set_id uuid NOT NULL REFERENCES public.workout_sets(id) ON DELETE CASCADE,
  track_id uuid NOT NULL REFERENCES public.workout_tracks(id) ON DELETE CASCADE,
  position integer NOT NULL,
  segment text NOT NULL DEFAULT 'main' CHECK (segment IN ('warmup','main','cooldown')),
  UNIQUE (set_id, track_id),
  UNIQUE (set_id, position)
);
CREATE INDEX workout_set_tracks_track_id_idx ON public.workout_set_tracks (track_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workout_set_tracks TO authenticated;
GRANT ALL ON public.workout_set_tracks TO service_role;
ALTER TABLE public.workout_set_tracks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage workout set tracks" ON public.workout_set_tracks
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

-- ============ queue helpers (backend only) ============
CREATE OR REPLACE FUNCTION public.workout_sweep_stuck()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.workout_tracks
  SET status = 'failed',
      error = 'Stuck in generating for over 10 minutes. The provider may already have billed this call — retry manually if you want another attempt.'
  WHERE status = 'generating'
    AND started_at < now() - interval '10 minutes';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- Atomically hands one queued track to exactly one caller.
CREATE OR REPLACE FUNCTION public.workout_claim_track(p_track uuid DEFAULT NULL, p_max_concurrent integer DEFAULT 2)
RETURNS SETOF public.workout_tracks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_active integer;
BEGIN
  -- one claimer at a time, so the concurrency count cannot be raced
  PERFORM pg_advisory_xact_lock(hashtext('workout_claim_track'));
  PERFORM public.workout_sweep_stuck();

  SELECT count(*) INTO v_active FROM public.workout_tracks WHERE status = 'generating';
  IF v_active >= GREATEST(1, LEAST(p_max_concurrent, 2)) THEN
    RETURN;
  END IF;

  SELECT id INTO v_id
  FROM public.workout_tracks
  WHERE status = 'queued'
    AND (p_track IS NULL OR id = p_track)
    AND (next_attempt_at IS NULL OR next_attempt_at <= now())
  ORDER BY created_at, id
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF v_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  UPDATE public.workout_tracks
  SET status = 'generating',
      started_at = now(),
      attempts = attempts + 1,
      error = NULL,
      next_attempt_at = NULL
  WHERE id = v_id AND status = 'queued'
  RETURNING *;
END;
$$;

REVOKE ALL ON FUNCTION public.workout_sweep_stuck() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.workout_claim_track(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workout_sweep_stuck() TO service_role;
GRANT EXECUTE ON FUNCTION public.workout_claim_track(uuid, integer) TO service_role;

-- ============ storage: private workout-audio bucket ============
CREATE POLICY "Admins read workout audio"
ON storage.objects FOR SELECT
TO authenticated
USING (bucket_id = 'workout-audio' AND public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Admins delete workout audio"
ON storage.objects FOR DELETE
TO authenticated
USING (bucket_id = 'workout-audio' AND public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Service role manages workout audio"
ON storage.objects FOR ALL
TO service_role
USING (bucket_id = 'workout-audio')
WITH CHECK (bucket_id = 'workout-audio');