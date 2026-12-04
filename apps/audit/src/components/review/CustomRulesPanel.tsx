'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { IconLock, IconPlus, IconTrash } from '@/components/icons';
import {
  getReviewSeverityLabel,
  REVIEW_SEVERITIES,
  REVIEW_SEVERITY_META,
  type OrgCustomRule,
  type ReviewSeverity,
} from '@/lib/review-types';
import './review.css';

export interface CustomRulesPanelProps {
  mode: 'workspace' | 'demo';
  canEdit: boolean;
  canDelete: boolean;
  initialRules: readonly OrgCustomRule[];
  onRulesChange?: (rules: OrgCustomRule[]) => void;
}

export interface CreateCustomRuleDraft {
  title: string;
  category: string;
  severity: ReviewSeverity;
  keywordsText: string;
  requirementText: string;
}

export interface CreateCustomRuleActionInput {
  mode: 'workspace' | 'demo';
  canEdit: boolean;
  draft: CreateCustomRuleDraft;
  orgId?: string;
  fetchImpl?: typeof fetch;
}

export interface ToggleCustomRuleActionInput {
  mode: 'workspace' | 'demo';
  canEdit: boolean;
  rule: OrgCustomRule;
  fetchImpl?: typeof fetch;
}

export interface DeleteCustomRuleActionInput {
  mode: 'workspace' | 'demo';
  canDelete: boolean;
  ruleId: string;
  fetchImpl?: typeof fetch;
}

function makeRuleId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `rule-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export function parseRuleKeywords(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(',')) {
    const cleaned = part.trim().slice(0, 60);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= 25) break;
  }
  return result;
}

export async function createCustomRuleAction(
  input: CreateCustomRuleActionInput,
): Promise<OrgCustomRule> {
  if (!input.canEdit) {
    throw new Error('Contributor role or higher is required to add internal policy rules.');
  }

  const title = input.draft.title.trim();
  if (title.length < 3 || title.length > 160) {
    throw new Error('Rule title must be between 3 and 160 characters.');
  }

  const requirementText = input.draft.requirementText.trim();
  if (requirementText.length < 10 || requirementText.length > 2000) {
    throw new Error('Guidance note must be between 10 and 2000 characters.');
  }

  const category = input.draft.category.trim().slice(0, 60) || 'Internal policy';
  const keywords = parseRuleKeywords(input.draft.keywordsText);
  const severity = input.draft.severity;

  if (input.mode === 'demo') {
    const nowIso = new Date().toISOString();
    return {
      id: makeRuleId(),
      orgId: input.orgId ?? 'demo-org',
      title,
      category,
      requirementText,
      keywords,
      severity,
      enabled: true,
      createdBy: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  const fetchFn = input.fetchImpl ?? fetch;
  const response = await fetchFn('/api/workspaces/rules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title,
      category,
      severity,
      keywords,
      requirementText,
      enabled: true,
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    rule?: OrgCustomRule;
    error?: string;
  };
  if (!response.ok || !payload.rule) {
    throw new Error(payload.error ?? 'Unable to create internal policy rule.');
  }
  return payload.rule;
}

export async function toggleCustomRuleAction(
  input: ToggleCustomRuleActionInput,
): Promise<OrgCustomRule> {
  if (!input.canEdit) {
    throw new Error('Contributor role or higher is required to update internal policy rules.');
  }

  const nextEnabled = !input.rule.enabled;

  if (input.mode === 'demo') {
    return {
      ...input.rule,
      enabled: nextEnabled,
      updatedAt: new Date().toISOString(),
    };
  }

  const fetchFn = input.fetchImpl ?? fetch;
  const response = await fetchFn(`/api/workspaces/rules/${encodeURIComponent(input.rule.id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: nextEnabled }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    rule?: OrgCustomRule;
    error?: string;
  };
  if (!response.ok || !payload.rule) {
    throw new Error(payload.error ?? 'Unable to update internal policy rule.');
  }
  return payload.rule;
}

export async function deleteCustomRuleAction(
  input: DeleteCustomRuleActionInput,
): Promise<void> {
  if (!input.canDelete) {
    throw new Error('Auditor or owner role is required to delete internal policy rules.');
  }

  if (input.mode === 'demo') {
    return;
  }

  const fetchFn = input.fetchImpl ?? fetch;
  const response = await fetchFn(`/api/workspaces/rules/${encodeURIComponent(input.ruleId)}`, {
    method: 'DELETE',
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error ?? 'Unable to delete internal policy rule.');
  }
}

export function CustomRulesPanel({
  mode,
  canEdit,
  canDelete,
  initialRules,
  onRulesChange,
}: CustomRulesPanelProps) {
  const [rules, setRules] = useState<OrgCustomRule[]>(() => [...initialRules]);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Internal policy');
  const [severity, setSeverity] = useState<ReviewSeverity>('attention_required');
  const [keywordsText, setKeywordsText] = useState('');
  const [requirementText, setRequirementText] = useState('');
  const [creating, setCreating] = useState(false);
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    setRules([...initialRules]);
  }, [initialRules]);

  const activeCount = useMemo(
    () => rules.filter((rule) => rule.enabled).length,
    [rules],
  );

  function commitRules(next: OrgCustomRule[]) {
    setRules(next);
    onRulesChange?.(next);
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (!canEdit || creating) return;

    setCreating(true);
    setErrorText(null);
    try {
      const created = await createCustomRuleAction({
        mode,
        canEdit,
        orgId: rules[0]?.orgId,
        draft: {
          title,
          category,
          severity,
          keywordsText,
          requirementText,
        },
      });
      commitRules([created, ...rules]);
      setTitle('');
      setKeywordsText('');
      setRequirementText('');
      setSeverity('attention_required');
    } catch (error) {
      setErrorText(
        error instanceof Error ? error.message : 'Unable to create internal policy rule.',
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleToggle(rule: OrgCustomRule) {
    if (!canEdit || busyRuleId) return;

    setBusyRuleId(rule.id);
    setErrorText(null);
    try {
      const updated = await toggleCustomRuleAction({ mode, canEdit, rule });
      commitRules(rules.map((item) => (item.id === updated.id ? updated : item)));
    } catch (error) {
      setErrorText(
        error instanceof Error ? error.message : 'Unable to update internal policy rule.',
      );
    } finally {
      setBusyRuleId(null);
    }
  }

  async function handleDelete(ruleId: string) {
    if (!canDelete || busyRuleId) return;

    setBusyRuleId(ruleId);
    setErrorText(null);
    try {
      await deleteCustomRuleAction({ mode, canDelete, ruleId });
      commitRules(rules.filter((item) => item.id !== ruleId));
    } catch (error) {
      setErrorText(
        error instanceof Error ? error.message : 'Unable to delete internal policy rule.',
      );
    } finally {
      setBusyRuleId(null);
    }
  }

  return (
    <section className="rules-panel" aria-label="Custom internal policy rules">
      <div className="rules-panel-head">
        <div className="review-composer-copy">
          <p className="page-eyebrow">Organisation guardrails</p>
          <h2 className="section-title">Custom internal policy rules</h2>
          <p className="review-meta-note">
            Internal guardrails are evaluated alongside scoped Australian regulatory obligations
            during every document review.
          </p>
        </div>
        <span className="audit-badge tabular">
          {activeCount} active / {rules.length} total
        </span>
      </div>

      {!canEdit ? (
        <div className="audit-banner wb-archived-banner" role="status">
          <IconLock size={16} />
          <div className="wb-archived-banner-body">
            <p>
              Read-only view. Contributor role or higher is required to add or toggle internal
              policy rules.
            </p>
          </div>
        </div>
      ) : (
        <form className="rules-form" onSubmit={handleCreate} aria-label="Add custom policy rule">
          <div className="rules-form-grid">
            <label className="field">
              <span className="label">Rule title</span>
              <input
                className="input"
                type="text"
                name="ruleTitle"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="No customer biometric data in third-party LLM prompts"
                maxLength={160}
                disabled={creating}
              />
            </label>

            <label className="field">
              <span className="label">Category</span>
              <input
                className="input"
                type="text"
                name="ruleCategory"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                placeholder="Data & Privilege"
                maxLength={60}
                disabled={creating}
              />
            </label>

            <label className="field">
              <span className="label">Default severity</span>
              <select
                className="select"
                name="ruleSeverity"
                value={severity}
                onChange={(event) => setSeverity(event.target.value as ReviewSeverity)}
                disabled={creating}
              >
                {REVIEW_SEVERITIES.map((sev) => (
                  <option key={sev} value={sev}>
                    {REVIEW_SEVERITY_META[sev].label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="field">
            <span className="label">Match keywords (comma-separated)</span>
            <input
              className="input"
              type="text"
              name="ruleKeywords"
              value={keywordsText}
              onChange={(event) => setKeywordsText(event.target.value)}
              placeholder="biometric, facial recognition, public chatbot, customer data"
              disabled={creating}
            />
          </label>

          <label className="field">
            <span className="label">Guidance note</span>
            <textarea
              className="textarea"
              name="ruleRequirementText"
              value={requirementText}
              onChange={(event) => setRequirementText(event.target.value)}
              placeholder="State the internal guardrail wording that document drafts should reflect..."
              maxLength={2000}
              disabled={creating}
            />
          </label>

          <div className="review-composer-foot">
            <span className="review-meta-note">
              {canDelete
                ? 'Active rules run immediately on future document reviews.'
                : 'Contributors can add or pause rules. Auditor or owner role is required to delete rules.'}
            </span>
            <button type="submit" className="btn btn-sm" disabled={creating}>
              <IconPlus size={14} />
              <span>{creating ? 'Saving rule…' : 'Add custom rule'}</span>
            </button>
          </div>
        </form>
      )}

      {errorText ? (
        <p className="review-error" role="alert">
          {errorText}
        </p>
      ) : null}

      {rules.length === 0 ? (
        <div className="ws-empty-state">
          No custom internal policy rules defined yet. Add an organisation guardrail above to check
          drafts against internal red lines.
        </div>
      ) : (
        <ul className="rules-list" aria-label="Configured internal policy rules">
          {rules.map((rule) => {
            const isBusy = busyRuleId === rule.id;
            return (
              <li
                key={rule.id}
                className={`rules-item ${rule.enabled ? '' : 'rules-item--disabled'}`}
              >
                <div className="rules-item-head">
                  <div className="rules-item-title-group">
                    <div className="rules-item-badges">
                      <span
                        className={`review-severity-pill review-severity-pill--${rule.severity}`}
                      >
                        {getReviewSeverityLabel(rule.severity)}
                      </span>
                      <span className="review-source-badge">{rule.category}</span>
                      <span className="audit-badge">
                        {rule.enabled ? 'Enabled' : 'Disabled'}
                      </span>
                    </div>
                    <h3 className="rules-item-title">{rule.title}</h3>
                  </div>

                  <div className="rules-item-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      aria-pressed={rule.enabled}
                      disabled={!canEdit || isBusy}
                      onClick={() => handleToggle(rule)}
                    >
                      <span>{rule.enabled ? 'Disable' : 'Enable'}</span>
                    </button>
                    {canDelete ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={isBusy}
                        onClick={() => handleDelete(rule.id)}
                        aria-label={`Delete ${rule.title}`}
                      >
                        <IconTrash size={14} />
                        <span>Delete</span>
                      </button>
                    ) : null}
                  </div>
                </div>

                <p className="rules-item-text">{rule.requirementText}</p>

                {rule.keywords.length > 0 ? (
                  <div className="rules-keywords" aria-label="Rule match keywords">
                    {rule.keywords.map((keyword) => (
                      <span key={keyword} className="rules-keyword-pill">
                        {keyword}
                      </span>
                    ))}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
