CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE organisations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  abn TEXT,
  slug TEXT UNIQUE NOT NULL,
  stripe_customer_id TEXT UNIQUE,
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'practitioner', 'team', 'enterprise')),
  plan_status TEXT NOT NULL DEFAULT 'inactive',
  seat_limit INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  display_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'auditor', 'contributor', 'viewer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id)
);

CREATE TABLE sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE catalog_snapshots (
  catalog_version TEXT PRIMARY KEY,
  generated_at TIMESTAMPTZ NOT NULL,
  policy_count INTEGER NOT NULL,
  obligation_count INTEGER NOT NULL,
  payload JSONB NOT NULL,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE assessments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  matter_or_system_ref TEXT,
  audiences TEXT[] NOT NULL DEFAULT '{}',
  jurisdictions TEXT[] NOT NULL DEFAULT '{}',
  selected_policy_ids TEXT[] NOT NULL DEFAULT '{}',
  catalog_version TEXT NOT NULL REFERENCES catalog_snapshots(catalog_version),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX assessments_org_idx ON assessments (org_id, updated_at DESC);

CREATE TABLE obligation_responses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id UUID NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  policy_id TEXT NOT NULL,
  obligation_id TEXT NOT NULL,
  readiness_status TEXT NOT NULL DEFAULT 'not_assessed' CHECK (
    readiness_status IN (
      'not_assessed',
      'evidence_recorded',
      'gap_identified',
      'not_applicable_documented',
      'drift_review_required'
    )
  ),
  owner_name TEXT,
  control_notes TEXT NOT NULL DEFAULT '',
  evidence_links JSONB NOT NULL DEFAULT '[]',
  due_date DATE,
  pinned_policy_revision_hash TEXT NOT NULL,
  pinned_source_content_hash TEXT NOT NULL,
  attested_by UUID REFERENCES users(id),
  attested_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (assessment_id, obligation_id)
);

CREATE INDEX obligation_responses_policy_idx ON obligation_responses (policy_id, org_id);

CREATE TABLE attestation_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  response_id UUID NOT NULL REFERENCES obligation_responses(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES users(id),
  previous_status TEXT,
  new_status TEXT NOT NULL,
  note TEXT,
  source_content_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE drift_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  assessment_id UUID NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  policy_id TEXT NOT NULL,
  previous_revision_hash TEXT NOT NULL,
  new_revision_hash TEXT NOT NULL,
  previous_source_hash TEXT NOT NULL,
  new_source_hash TEXT NOT NULL,
  affected_obligation_count INTEGER NOT NULL,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  acknowledged_by UUID REFERENCES users(id),
  acknowledged_at TIMESTAMPTZ
);

CREATE INDEX drift_events_org_idx ON drift_events (org_id, detected_at DESC);

CREATE TABLE paid_audit_packs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID REFERENCES organisations(id) ON DELETE SET NULL,
  purchaser_email TEXT NOT NULL,
  stripe_checkout_session_id TEXT UNIQUE NOT NULL,
  pack_kind TEXT NOT NULL CHECK (pack_kind IN ('court_pack', 'organisation_pack')),
  scope_params JSONB NOT NULL,
  catalog_version TEXT NOT NULL REFERENCES catalog_snapshots(catalog_version),
  download_token_hash TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE stripe_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
