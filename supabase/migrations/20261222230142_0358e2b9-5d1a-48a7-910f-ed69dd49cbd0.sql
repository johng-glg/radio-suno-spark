ALTER TABLE public.workout_tracks
  ADD COLUMN origin text NOT NULL DEFAULT 'generated',
  ADD COLUMN extra_class_types text[] NOT NULL DEFAULT '{}',
  ADD COLUMN source_url text,
  ADD COLUMN downloaded_on date,
  ADD COLUMN uploaded_by uuid,
  ADD COLUMN uploaded_by_email text,
  ADD COLUMN uploaded_at timestamptz,
  ADD COLUMN original_filename text,
  ADD COLUMN content_hash text,
  ADD COLUMN rights_confirmation text,
  ADD COLUMN rights_confirmed_by uuid,
  ADD COLUMN rights_confirmed_at timestamptz;

-- Uploaded songs have no generation batch, no requested length and an optional target BPM.
ALTER TABLE public.workout_tracks
  ALTER COLUMN batch_id DROP NOT NULL,
  ALTER COLUMN target_bpm DROP NOT NULL,
  ALTER COLUMN requested_length_seconds DROP NOT NULL;

ALTER TABLE public.workout_tracks
  ADD CONSTRAINT workout_tracks_origin_check CHECK (origin IN ('generated', 'uploaded')),
  -- generated tracks keep every rule they had: a batch (so the 20-track cap applies), a target BPM and a length
  ADD CONSTRAINT workout_tracks_generated_shape CHECK (
    origin <> 'generated'
    OR (batch_id IS NOT NULL AND target_bpm IS NOT NULL AND requested_length_seconds IS NOT NULL)
  ),
  -- uploaded songs are always ready (never draft/queued/generating/failed), live under uploads/ and carry a rights log
  ADD CONSTRAINT workout_tracks_uploaded_shape CHECK (
    origin <> 'uploaded'
    OR (
      batch_id IS NULL
      AND status = 'ready'
      AND attempts = 0
      AND storage_path IS NOT NULL AND storage_path LIKE 'uploads/%'
      AND provider_plan IS NOT NULL AND btrim(provider_plan) <> ''
      AND original_filename IS NOT NULL
      AND rights_confirmation IS NOT NULL AND btrim(rights_confirmation) <> ''
      AND rights_confirmed_by IS NOT NULL AND rights_confirmed_at IS NOT NULL
      AND uploaded_by IS NOT NULL AND uploaded_at IS NOT NULL
    )
  );

ALTER TABLE public.workout_tracks DROP CONSTRAINT workout_tracks_bpm_source_check;
ALTER TABLE public.workout_tracks ADD CONSTRAINT workout_tracks_bpm_source_check
  CHECK (bpm_source = ANY (ARRAY['estimated'::text, 'tap'::text, 'manual'::text, 'no_beat'::text, 'low_confidence'::text]));

CREATE INDEX workout_tracks_content_hash_idx ON public.workout_tracks (content_hash) WHERE content_hash IS NOT NULL;

-- Who uploaded and who confirmed the rights statement is stamped by the database, not by the browser,
-- and the origin and the upload record cannot be rewritten afterwards.
CREATE OR REPLACE FUNCTION public.workout_stamp_upload()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.origin = 'uploaded' THEN
      IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Uploaded songs must be saved by a signed-in admin';
      END IF;
      NEW.uploaded_by := auth.uid();
      NEW.uploaded_by_email := auth.jwt() ->> 'email';
      NEW.uploaded_at := now();
      NEW.rights_confirmed_by := auth.uid();
      NEW.rights_confirmed_at := now();
      NEW.created_by := auth.uid();
    END IF;
  ELSE
    NEW.origin := OLD.origin;
    NEW.uploaded_by := OLD.uploaded_by;
    NEW.uploaded_by_email := OLD.uploaded_by_email;
    NEW.uploaded_at := OLD.uploaded_at;
    NEW.original_filename := OLD.original_filename;
    NEW.content_hash := OLD.content_hash;
    NEW.rights_confirmation := OLD.rights_confirmation;
    NEW.rights_confirmed_by := OLD.rights_confirmed_by;
    NEW.rights_confirmed_at := OLD.rights_confirmed_at;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER workout_tracks_stamp_upload
BEFORE INSERT OR UPDATE ON public.workout_tracks
FOR EACH ROW EXECUTE FUNCTION public.workout_stamp_upload();

-- Narrowest write access for uploads: admins only, insert only, this bucket only, under uploads/.
CREATE POLICY "Admins upload workout songs"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'workout-audio'
  AND (storage.foldername(name))[1] = 'uploads'
  AND public.has_role(auth.uid(), 'admin'::app_role)
);