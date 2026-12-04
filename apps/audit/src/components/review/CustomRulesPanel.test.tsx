import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { buildDemoReviewData } from '@/lib/demo-review-fixture';
import { DEMO_FALLBACK_CATALOG } from '@/lib/demo-workspace';
import { REVIEW_SEVERITY_META, type OrgCustomRule } from '@/lib/review-types';
import {
  createCustomRuleAction,
  CustomRulesPanel,
  deleteCustomRuleAction,
  parseRuleKeywords,
  toggleCustomRuleAction,
} from './CustomRulesPanel';

const DEMO_RULES = buildDemoReviewData(DEMO_FALLBACK_CATALOG).customRules;

function renderPanel(overrides: Partial<React.ComponentProps<typeof CustomRulesPanel>> = {}) {
  return renderToStaticMarkup(
    <CustomRulesPanel
      mode="demo"
      canEdit={true}
      canDelete={true}
      initialRules={DEMO_RULES}
      {...overrides}
    />,
  );
}

describe('CustomRulesPanel', () => {
  it('renders configured rules with exact severity labels, keywords, and delete controls for auditors', () => {
    const html = renderPanel();

    expect(html).toContain('Custom internal policy rules');
    expect(html).toContain('3 active / 3 total');
    expect(html).toContain(DEMO_RULES[0].title);
    expect(html).toContain(REVIEW_SEVERITY_META.attention_required.label);
    expect(html).toContain(REVIEW_SEVERITY_META.review_recommended.label);
    expect(html).toContain('name="ruleTitle"');
    expect(html).toContain('name="ruleKeywords"');
    expect(html).toContain('name="ruleRequirementText"');
    expect(html).toContain('Add custom rule');
    expect(html).toContain('Disable');
    expect(html).toContain('Delete');
    expect(html).not.toMatch(/\bCompliant\b/);
    expect(html).not.toMatch(/\bNon-Compliant\b/);
  });

  it('hides delete controls for contributors and hides create form for read-only viewers', () => {
    const contributorHtml = renderPanel({ canEdit: true, canDelete: false });
    expect(contributorHtml).toContain('Add custom rule');
    expect(contributorHtml).toContain('Disable');
    expect(contributorHtml).not.toContain('>Delete<');

    const viewerHtml = renderPanel({ canEdit: false, canDelete: false });
    expect(viewerHtml).toContain('Contributor role or higher is required');
    expect(viewerHtml).not.toContain('Add custom rule');
    expect(viewerHtml).toMatch(/<button[^>]*disabled=""[^>]*><span>Disable<\/span>/);
  });

  it('renders an empty state when no rules exist', () => {
    const html = renderPanel({ initialRules: [] });
    expect(html).toContain('0 active / 0 total');
    expect(html).toContain('No custom internal policy rules defined yet.');
  });

  it('parses and deduplicates comma-separated keywords', () => {
    expect(
      parseRuleKeywords('biometric, Facial Recognition, biometric, , public chatbot'),
    ).toEqual(['biometric', 'Facial Recognition', 'public chatbot']);
  });

  it('creates, toggles, and deletes custom rules locally in demo mode', async () => {
    const fetchSpy = vi.fn();

    const created = await createCustomRuleAction({
      mode: 'demo',
      canEdit: true,
      orgId: DEMO_RULES[0].orgId,
      draft: {
        title: 'No biometric templates in third-party prompts',
        category: 'Biometrics',
        severity: 'attention_required',
        keywordsText: 'biometric, facial recognition, third-party LLM',
        requirementText:
          'Staff must not upload biometric identifiers or facial recognition templates into external AI tools.',
      },
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(created.enabled).toBe(true);
    expect(created.keywords).toEqual(['biometric', 'facial recognition', 'third-party LLM']);

    const toggled = await toggleCustomRuleAction({
      mode: 'demo',
      canEdit: true,
      rule: created,
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });
    expect(toggled.enabled).toBe(false);

    await deleteCustomRuleAction({
      mode: 'demo',
      canDelete: true,
      ruleId: created.id,
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('calls workspace rules API endpoints on create, toggle, and delete and enforces permissions', async () => {
    const sampleRule: OrgCustomRule = DEMO_RULES[0];
    const postFetch = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
      new Response(JSON.stringify({ rule: sampleRule }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const created = await createCustomRuleAction({
      mode: 'workspace',
      canEdit: true,
      draft: {
        title: sampleRule.title,
        category: sampleRule.category,
        severity: sampleRule.severity,
        keywordsText: sampleRule.keywords.join(', '),
        requirementText: sampleRule.requirementText,
      },
      fetchImpl: postFetch as unknown as typeof fetch,
    });
    expect(created.id).toBe(sampleRule.id);
    expect(postFetch.mock.calls[0]?.[0]).toBe('/api/workspaces/rules');

    const patchFetch = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
      new Response(JSON.stringify({ rule: { ...sampleRule, enabled: false } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const updated = await toggleCustomRuleAction({
      mode: 'workspace',
      canEdit: true,
      rule: sampleRule,
      fetchImpl: patchFetch as unknown as typeof fetch,
    });
    expect(updated.enabled).toBe(false);
    expect(patchFetch.mock.calls[0]?.[0]).toBe(`/api/workspaces/rules/${sampleRule.id}`);

    const deleteFetch = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit) =>
        new Response(null, { status: 204 }),
    );
    await deleteCustomRuleAction({
      mode: 'workspace',
      canDelete: true,
      ruleId: sampleRule.id,
      fetchImpl: deleteFetch as unknown as typeof fetch,
    });
    expect(deleteFetch.mock.calls[0]?.[0]).toBe(`/api/workspaces/rules/${sampleRule.id}`);

    await expect(
      deleteCustomRuleAction({
        mode: 'workspace',
        canDelete: false,
        ruleId: sampleRule.id,
      }),
    ).rejects.toThrow(/auditor or owner/i);
  });
});
