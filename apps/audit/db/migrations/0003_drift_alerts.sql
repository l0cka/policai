ALTER TABLE organisations
  ADD COLUMN IF NOT EXISTS drift_alert_email TEXT,
  ADD COLUMN IF NOT EXISTS drift_webhook_url TEXT;

ALTER TABLE drift_events
  ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS drift_events_dedup_idx
  ON drift_events (assessment_id, policy_id, new_revision_hash, new_source_hash);
