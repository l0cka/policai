CREATE TABLE IF NOT EXISTS api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('viewer', 'contributor')),
  scopes TEXT[] NOT NULL DEFAULT '{}',
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS api_keys_org_active_idx
  ON api_keys (org_id, created_at DESC)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS api_keys_org_created_idx
  ON api_keys (org_id, created_at DESC);

CREATE TABLE IF NOT EXISTS api_usage_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  api_key_id UUID REFERENCES api_keys(id) ON DELETE SET NULL,
  route_or_tool TEXT NOT NULL,
  metric TEXT NOT NULL CHECK (metric IN ('mcp_call', 'doc_triage', 'clause_search')),
  units INTEGER NOT NULL DEFAULT 1 CHECK (units > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS api_usage_events_org_created_idx
  ON api_usage_events (org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS api_usage_events_org_metric_created_idx
  ON api_usage_events (org_id, metric, created_at DESC);

CREATE INDEX IF NOT EXISTS api_usage_events_key_created_idx
  ON api_usage_events (api_key_id, created_at DESC)
  WHERE api_key_id IS NOT NULL;
