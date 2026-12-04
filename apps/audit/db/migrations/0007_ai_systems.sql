CREATE TABLE IF NOT EXISTS ai_systems (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id UUID NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  vendor TEXT NOT NULL DEFAULT '',
  model_or_platform TEXT NOT NULL DEFAULT '',
  deployment_status TEXT NOT NULL DEFAULT 'planned' CHECK (
    deployment_status IN ('planned', 'pilot', 'production', 'retired')
  ),
  risk_tier TEXT NOT NULL DEFAULT 'medium' CHECK (
    risk_tier IN ('low', 'medium', 'high', 'critical')
  ),
  owner_name TEXT NOT NULL DEFAULT '',
  owner_email TEXT NOT NULL DEFAULT '',
  data_classification TEXT NOT NULL DEFAULT 'internal' CHECK (
    data_classification IN (
      'public',
      'internal',
      'confidential_client',
      'personal_information',
      'court_restricted'
    )
  ),
  uses_adm_app17 BOOLEAN NOT NULL DEFAULT false,
  purpose_summary TEXT NOT NULL DEFAULT '',
  last_reviewed_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_systems_assessment_org_idx
  ON ai_systems (assessment_id, org_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS ai_systems_org_risk_idx
  ON ai_systems (org_id, risk_tier, deployment_status);

CREATE TABLE IF NOT EXISTS ai_system_obligations (
  system_id UUID NOT NULL REFERENCES ai_systems(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id UUID NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  obligation_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (system_id, obligation_id)
);

CREATE INDEX IF NOT EXISTS ai_system_obligations_org_obligation_idx
  ON ai_system_obligations (org_id, assessment_id, obligation_id);

CREATE TABLE IF NOT EXISTS ai_system_reviews (
  system_id UUID NOT NULL REFERENCES ai_systems(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id UUID NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  review_id UUID NOT NULL REFERENCES document_reviews(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (system_id, review_id)
);

CREATE INDEX IF NOT EXISTS ai_system_reviews_org_review_idx
  ON ai_system_reviews (org_id, assessment_id, review_id);

ALTER TABLE document_reviews
  DROP CONSTRAINT IF EXISTS document_reviews_source_format_check;

ALTER TABLE document_reviews
  ADD CONSTRAINT document_reviews_source_format_check CHECK (
    source_format IN ('txt', 'md', 'docx', 'pdf')
  );
