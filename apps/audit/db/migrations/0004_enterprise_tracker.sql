ALTER TABLE obligation_responses
  ADD COLUMN IF NOT EXISTS control_ref TEXT,
  ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'medium'
    CHECK (priority IN ('critical', 'high', 'medium', 'low')),
  ADD COLUMN IF NOT EXISTS remediation_plan TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS obligation_responses_assessment_status_idx
  ON obligation_responses (assessment_id, org_id, readiness_status, due_date);

CREATE INDEX IF NOT EXISTS attestation_events_response_created_idx
  ON attestation_events (response_id, org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS attestation_events_org_created_idx
  ON attestation_events (org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS drift_events_assessment_unack_idx
  ON drift_events (assessment_id, org_id, detected_at DESC)
  WHERE acknowledged_at IS NULL;
