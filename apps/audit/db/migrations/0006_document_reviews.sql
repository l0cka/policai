CREATE TABLE IF NOT EXISTS org_custom_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'internal_policy',
  requirement_text TEXT NOT NULL,
  keywords TEXT[] NOT NULL DEFAULT '{}',
  severity TEXT NOT NULL DEFAULT 'attention_required' CHECK (
    severity IN ('attention_required', 'review_recommended', 'addressed_in_draft')
  ),
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS org_custom_rules_org_enabled_idx
  ON org_custom_rules (org_id, enabled, updated_at DESC);

CREATE TABLE IF NOT EXISTS document_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id UUID NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  document_name TEXT NOT NULL,
  document_type TEXT NOT NULL DEFAULT 'internal_policy' CHECK (
    document_type IN (
      'internal_policy',
      'vendor_dpia',
      'procurement_rfp',
      'marketing_copy',
      'court_submission',
      'other'
    )
  ),
  source_format TEXT NOT NULL DEFAULT 'txt' CHECK (
    source_format IN ('txt', 'md', 'docx')
  ),
  document_hash TEXT NOT NULL,
  word_count INTEGER NOT NULL DEFAULT 0,
  paragraph_count INTEGER NOT NULL DEFAULT 0,
  search_mode TEXT NOT NULL DEFAULT 'lexical' CHECK (
    search_mode IN ('hybrid', 'lexical')
  ),
  summary_counts_json JSONB NOT NULL DEFAULT '{}',
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS document_reviews_assessment_org_created_idx
  ON document_reviews (assessment_id, org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS document_reviews_org_created_idx
  ON document_reviews (org_id, created_at DESC);

CREATE TABLE IF NOT EXISTS document_review_findings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  review_id UUID NOT NULL REFERENCES document_reviews(id) ON DELETE CASCADE,
  assessment_id UUID NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  severity TEXT NOT NULL CHECK (
    severity IN ('attention_required', 'review_recommended', 'addressed_in_draft')
  ),
  disposition TEXT NOT NULL DEFAULT 'open' CHECK (
    disposition IN ('open', 'routed_to_gap', 'dismissed_with_note')
  ),
  disposition_note TEXT NOT NULL DEFAULT '',
  source_kind TEXT NOT NULL CHECK (
    source_kind IN ('obligation', 'custom_rule', 'semantic_clause')
  ),
  title TEXT NOT NULL,
  rationale TEXT NOT NULL,
  matched_excerpt TEXT NOT NULL DEFAULT '',
  paragraph_number INTEGER,
  policy_id TEXT,
  policy_title TEXT,
  obligation_id TEXT,
  custom_rule_id UUID REFERENCES org_custom_rules(id) ON DELETE SET NULL,
  source_quote TEXT NOT NULL DEFAULT '',
  source_locator TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  source_content_hash TEXT NOT NULL DEFAULT '',
  suggested_action TEXT NOT NULL DEFAULT '',
  linked_response_id UUID REFERENCES obligation_responses(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS document_review_findings_review_idx
  ON document_review_findings (review_id, org_id);

CREATE INDEX IF NOT EXISTS document_review_findings_assessment_severity_idx
  ON document_review_findings (assessment_id, org_id, severity, disposition);
