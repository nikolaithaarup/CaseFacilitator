-- Provision once on the isolated preview database with the rehearsal role.
BEGIN;
DO $$ BEGIN
  IF current_database() <> 'cf_rehearsal' THEN
    RAISE EXCEPTION 'Synthetic rehearsal database only';
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS public.cf_rehearsal_documents (
  path text PRIMARY KEY CHECK (path ~ '^(simulationSessions|simulationHistory)/'),
  parent text GENERATED ALWAYS AS (regexp_replace(path, '/[^/]+$', '')) STORED,
  body jsonb NOT NULL CHECK (jsonb_typeof(body) = 'object')
);
CREATE INDEX IF NOT EXISTS cf_rehearsal_parent ON public.cf_rehearsal_documents(parent);
REVOKE ALL ON public.cf_rehearsal_documents FROM PUBLIC;
COMMIT;
