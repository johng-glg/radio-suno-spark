ALTER TABLE public.workout_tracks
  ADD COLUMN credits_used integer,
  ADD COLUMN provider_plan_source text;

ALTER TABLE public.workout_tracks
  ADD CONSTRAINT workout_tracks_plan_source_check CHECK (provider_plan_source IS NULL OR provider_plan_source IN ('api', 'manual')),
  ADD CONSTRAINT workout_tracks_credits_used_check CHECK (credits_used IS NULL OR credits_used >= 0);

CREATE TABLE public.workout_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  credits_per_minute numeric CHECK (credits_per_minute IS NULL OR credits_per_minute > 0),
  monthly_minute_limit numeric NOT NULL DEFAULT 62 CHECK (monthly_minute_limit > 0),
  fallback_plan text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE ON public.workout_settings TO authenticated;
GRANT ALL ON public.workout_settings TO service_role;

ALTER TABLE public.workout_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage workout settings" ON public.workout_settings
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TRIGGER workout_settings_touch BEFORE UPDATE ON public.workout_settings
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.workout_settings (id) VALUES (true);