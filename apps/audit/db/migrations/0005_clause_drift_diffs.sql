ALTER TABLE drift_events
  ADD COLUMN IF NOT EXISTS diff_summary_json JSONB;
