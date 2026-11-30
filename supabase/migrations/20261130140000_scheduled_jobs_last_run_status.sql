/*
  # Night-job run status for the Overzicht dashboard

  Adds last outcome fields on scheduled_jobs so the staff app can show
  whether the last automation run succeeded or failed (FAC-57 / M4).

  - last_run_status: 'ok' | 'error' (null = never recorded)
  - last_error: short failure message when status is error
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'scheduled_jobs'
      AND column_name = 'last_run_status'
  ) THEN
    ALTER TABLE scheduled_jobs
      ADD COLUMN last_run_status text
      CHECK (last_run_status IS NULL OR last_run_status IN ('ok', 'error'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'scheduled_jobs'
      AND column_name = 'last_error'
  ) THEN
    ALTER TABLE scheduled_jobs
      ADD COLUMN last_error text;
  END IF;
END $$;
