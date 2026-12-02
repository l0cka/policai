ALTER TABLE organisations
  ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS billing_interval TEXT CHECK (billing_interval IN ('month', 'year'));

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS active_org_id UUID REFERENCES organisations(id) ON DELETE SET NULL;

ALTER TABLE paid_audit_packs
  ADD COLUMN IF NOT EXISTS credit_promo_code TEXT;

CREATE TABLE IF NOT EXISTS magic_link_tokens (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  org_name TEXT,
  redirect_to TEXT NOT NULL DEFAULT '/workspaces',
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS magic_link_tokens_email_idx
  ON magic_link_tokens (email, created_at DESC);

CREATE TABLE IF NOT EXISTS org_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'auditor', 'contributor', 'viewer')),
  token_hash TEXT UNIQUE NOT NULL,
  invited_by UUID REFERENCES users(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS org_invitations_org_email_idx
  ON org_invitations (org_id, email);
