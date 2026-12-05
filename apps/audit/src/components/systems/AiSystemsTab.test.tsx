// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AiSystemCard,
  AiSystemsTab,
  canDeleteAiSystems,
  canMutateAiSystems,
  computeAiSystemsKpis,
  createAiSystemAction,
  DEFAULT_AI_SYSTEMS_FILTER_STATE,
  deleteAiSystemAction,
  filterAiSystems,
  updateAiSystemStatusAction,
  type AiSystemDriftImpact,
  type AiSystemRecord,
  type AiSystemsTabProps,
} from './AiSystemsTab';

const ASSESSMENT_ID = '00000000-0000-4000-8000-000000000101';

const AVAILABLE_OBLIGATIONS: AiSystemsTabProps['availableObligations'] = [
  {
    id: 'oaic-privacy-app-1-7-001',
    policyId: 'oaic-privacy-act-adm',
    policyTitle: 'Privacy Act 1988 (Cth) — APP 1.7–1.9 ADM Transparency',
    action: 'Disclose automated decision-making systems in the privacy policy.',
  },
  {
    id: 'nsw-sc-gen-23-002',
    policyId: 'nsw-supreme-court-sc-gen-23',
    policyTitle: 'Supreme Court of NSW Practice Note SC Gen 23',
    action: 'Prohibit entry of suppressed or confidential court material into public LLMs.',
  },
  {
    id: 'apra-cps-230-001',
    policyId: 'apra-cps-230-operational-risk',
    policyTitle: 'APRA Prudential Standard CPS 230',
    action: 'Maintain a material service provider register and fallback controls.',
  },
];

const AVAILABLE_REVIEWS: AiSystemsTabProps['availableReviews'] = [
  {
    id: 'rev-001',
    documentName: 'Enterprise Generative AI Policy v1.2.docx',
  },
  {
    id: 'rev-002',
    documentName: 'Claims Triage Vendor DPIA.md',
  },
];

const SAMPLE_SYSTEMS: AiSystemRecord[] = [
  {
    id: 'sys-claims-adm',
    orgId: 'org-001',
    assessmentId: ASSESSMENT_ID,
    name: 'Claims Eligibility Triage Model',
    vendor: 'Internal Risk Analytics',
    modelOrPlatform: 'XGBoost + Azure ML',
    deploymentStatus: 'production',
    riskTier: 'critical',
    ownerName: 'Priya Nair',
    ownerEmail: 'priya.nair@southerncross.example.com.au',
    dataClassification: 'personal_information',
    usesAdmApp17: true,
    purposeSummary: 'Scores incoming claims to route straight-through vs senior assessor review.',
    linkedObligationIds: ['oaic-privacy-app-1-7-001', 'apra-cps-230-001'],
    linkedReviewIds: ['rev-002'],
    lastReviewedAt: '2026-11-12T00:00:00.000Z',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-11-12T00:00:00.000Z',
  },
  {
    id: 'sys-litigation-copilot',
    orgId: 'org-001',
    assessmentId: ASSESSMENT_ID,
    name: 'Litigation Drafting Copilot',
    vendor: 'Harvey / Azure OpenAI',
    modelOrPlatform: 'GPT-4.1 Enterprise Australia East',
    deploymentStatus: 'production',
    riskTier: 'high',
    ownerName: 'Callum Reid',
    ownerEmail: 'callum.reid@southerncross.example.com.au',
    dataClassification: 'court_restricted',
    usesAdmApp17: false,
    purposeSummary: 'Assists litigation lawyers with chronology drafting under human verification.',
    linkedObligationIds: ['nsw-sc-gen-23-002'],
    linkedReviewIds: ['rev-001'],
    lastReviewedAt: '2026-11-18T00:00:00.000Z',
    createdAt: '2026-10-05T00:00:00.000Z',
    updatedAt: '2026-11-18T00:00:00.000Z',
  },
  {
    id: 'sys-intake-pilot',
    orgId: 'org-001',
    assessmentId: ASSESSMENT_ID,
    name: 'Client Matter Intake Assistant',
    vendor: 'Anthropic',
    modelOrPlatform: 'Claude Enterprise',
    deploymentStatus: 'pilot',
    riskTier: 'medium',
    ownerName: 'Elena Costa',
    ownerEmail: 'elena.costa@southerncross.example.com.au',
    dataClassification: 'confidential_client',
    usesAdmApp17: true,
    purposeSummary: 'Summarises onboarding disclosures and routes conflict checks.',
    linkedObligationIds: ['oaic-privacy-app-1-7-001'],
    linkedReviewIds: [],
    lastReviewedAt: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-20T00:00:00.000Z',
  },
  {
    id: 'sys-precedent-search',
    orgId: 'org-001',
    assessmentId: ASSESSMENT_ID,
    name: 'Internal Precedent Search',
    vendor: 'Elastic',
    modelOrPlatform: 'ELSER Semantic Index',
    deploymentStatus: 'retired',
    riskTier: 'low',
    ownerName: 'Owen Gallagher',
    ownerEmail: 'owen.gallagher@southerncross.example.com.au',
    dataClassification: 'internal',
    usesAdmApp17: false,
    purposeSummary: 'Legacy semantic search over internal clause templates.',
    linkedObligationIds: [],
    linkedReviewIds: [],
    lastReviewedAt: '2026-09-01T00:00:00.000Z',
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-11-02T00:00:00.000Z',
  },
];

const SAMPLE_DRIFT_IMPACTS: Record<string, AiSystemDriftImpact> = {
  'sys-claims-adm': {
    systemId: 'sys-claims-adm',
    openDriftCount: 2,
    impactedPolicyIds: ['oaic-privacy-act-adm', 'apra-cps-230-operational-risk'],
    impactedPolicyTitles: [
      'Privacy Act 1988 (Cth) — APP 1.7–1.9 ADM Transparency',
      'APRA Prudential Standard CPS 230',
    ],
    impactedObligationIds: ['oaic-privacy-app-1-7-001', 'apra-cps-230-001'],
  },
  'sys-litigation-copilot': {
    systemId: 'sys-litigation-copilot',
    openDriftCount: 0,
    impactedPolicyIds: [],
    impactedPolicyTitles: [],
    impactedObligationIds: [],
  },
};

function renderTab(overrides: Partial<AiSystemsTabProps> = {}) {
  return renderToStaticMarkup(
    <AiSystemsTab
      assessmentId={ASSESSMENT_ID}
      isDemo={true}
      isArchived={false}
      actorRole="auditor"
      initialSystems={SAMPLE_SYSTEMS}
      driftImpactsBySystemId={SAMPLE_DRIFT_IMPACTS}
      availableObligations={AVAILABLE_OBLIGATIONS}
      availableReviews={AVAILABLE_REVIEWS}
      {...overrides}
    />,
  );
}

function findElements(
  node: ReactNode,
  predicate: (el: ReactElement<Record<string, unknown>>) => boolean,
): Array<ReactElement<Record<string, unknown>>> {
  const matches: Array<ReactElement<Record<string, unknown>>> = [];
  if (Array.isArray(node)) {
    for (const child of node) {
      matches.push(...findElements(child, predicate));
    }
    return matches;
  }
  if (!isValidElement<Record<string, unknown>>(node)) {
    return matches;
  }
  if (predicate(node)) {
    matches.push(node);
  }
  if (node.props && 'children' in node.props) {
    matches.push(...findElements(node.props.children as ReactNode, predicate));
  }
  return matches;
}

describe('AiSystemsTab', () => {
  it('computes and renders accurate KPI counts, badges, drift strip, and legal-advice boundary', () => {
    const kpis = computeAiSystemsKpis(SAMPLE_SYSTEMS, SAMPLE_DRIFT_IMPACTS);
    expect(kpis).toEqual({
      total: 4,
      inProduction: 2,
      admCount: 2,
      driftImpactedCount: 1,
    });

    const html = renderTab();
    expect(html).toContain('data-kpi="total"');
    expect(html).toMatch(/data-kpi="total"[\s\S]*?<span class="systems-kpi-value">4<\/span>/);
    expect(html).toMatch(
      /data-kpi="production"[\s\S]*?<span class="systems-kpi-value systems-kpi-value--production">2<\/span>/,
    );
    expect(html).toMatch(
      /data-kpi="adm"[\s\S]*?<span class="systems-kpi-value systems-kpi-value--adm">2<\/span>/,
    );
    expect(html).toMatch(
      /data-kpi="drift"[\s\S]*?<span class="systems-kpi-value systems-kpi-value--drift">1<\/span>/,
    );

    expect(html).toContain('APP 1.7 ADM');
    expect(html).toContain('Regulatory drift impact (2 open source changes)');
    expect(html).toContain('Privacy Act 1988 (Cth) — APP 1.7–1.9 ADM Transparency');
    expect(html).toContain('Court-restricted');
    expect(html).toContain('It does not provide legal advice');
    expect(html).not.toMatch(/\bCompliant\b/i);
    expect(html).not.toMatch(/\bNon-Compliant\b/i);
  });

  it('filters accurately by APP 1.7 ADM, regulatory drift impact, risk tier, status, and search query', () => {
    const admOnly = filterAiSystems(
      SAMPLE_SYSTEMS,
      { ...DEFAULT_AI_SYSTEMS_FILTER_STATE, admOnly: true },
      SAMPLE_DRIFT_IMPACTS,
    );
    expect(admOnly.map((s) => s.id)).toEqual(['sys-claims-adm', 'sys-intake-pilot']);

    const driftOnly = filterAiSystems(
      SAMPLE_SYSTEMS,
      { ...DEFAULT_AI_SYSTEMS_FILTER_STATE, driftOnly: true },
      SAMPLE_DRIFT_IMPACTS,
    );
    expect(driftOnly.map((s) => s.id)).toEqual(['sys-claims-adm']);

    const byRisk = filterAiSystems(
      SAMPLE_SYSTEMS,
      { ...DEFAULT_AI_SYSTEMS_FILTER_STATE, riskTier: 'high' },
      SAMPLE_DRIFT_IMPACTS,
    );
    expect(byRisk.map((s) => s.id)).toEqual(['sys-litigation-copilot']);

    const byStatus = filterAiSystems(
      SAMPLE_SYSTEMS,
      { ...DEFAULT_AI_SYSTEMS_FILTER_STATE, deploymentStatus: 'retired' },
      SAMPLE_DRIFT_IMPACTS,
    );
    expect(byStatus.map((s) => s.id)).toEqual(['sys-precedent-search']);

    const bySearch = filterAiSystems(
      SAMPLE_SYSTEMS,
      { ...DEFAULT_AI_SYSTEMS_FILTER_STATE, search: 'anthropic' },
      SAMPLE_DRIFT_IMPACTS,
    );
    expect(bySearch.map((s) => s.id)).toEqual(['sys-intake-pilot']);

    const byOwnerSearch = filterAiSystems(
      SAMPLE_SYSTEMS,
      { ...DEFAULT_AI_SYSTEMS_FILTER_STATE, search: 'callum' },
      SAMPLE_DRIFT_IMPACTS,
    );
    expect(byOwnerSearch.map((s) => s.id)).toEqual(['sys-litigation-copilot']);
  });

  it('creates, updates status, and deletes an AI system locally in demo mode without network calls', async () => {
    const fetchSpy = vi.fn();

    const created = await createAiSystemAction({
      assessmentId: ASSESSMENT_ID,
      isDemo: true,
      canMutate: true,
      orgId: 'org-demo',
      draft: {
        name: 'Credit Decision Scoring Engine',
        vendor: 'Internal ML Platform',
        modelOrPlatform: 'LightGBM v4',
        deploymentStatus: 'pilot',
        riskTier: 'critical',
        ownerName: 'Sora Takahashi',
        ownerEmail: 'sora@southerncross.example.com.au',
        dataClassification: 'personal_information',
        usesAdmApp17: true,
        purposeSummary: 'Assists credit officers with automated risk band classification.',
        linkedObligationIds: ['oaic-privacy-app-1-7-001', 'oaic-privacy-app-1-7-001'],
        linkedReviewIds: ['rev-002'],
      },
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(created.name).toBe('Credit Decision Scoring Engine');
    expect(created.usesAdmApp17).toBe(true);
    expect(created.linkedObligationIds).toEqual(['oaic-privacy-app-1-7-001']);
    expect(created.linkedReviewIds).toEqual(['rev-002']);

    const promoted = await updateAiSystemStatusAction({
      assessmentId: ASSESSMENT_ID,
      isDemo: true,
      canMutate: true,
      system: created,
      deploymentStatus: 'production',
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });
    expect(promoted.deploymentStatus).toBe('production');
    expect(fetchSpy).not.toHaveBeenCalled();

    await deleteAiSystemAction({
      assessmentId: ASSESSMENT_ID,
      isDemo: true,
      canDelete: true,
      systemId: created.id,
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('executes live workspace POST, PATCH, and DELETE API calls with expected paths and payloads', async () => {
    const returnedSystem: AiSystemRecord = {
      ...SAMPLE_SYSTEMS[0],
      id: 'sys-live-new',
      name: 'Board Minutes Summariser',
    };

    const postFetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(JSON.stringify({ system: returnedSystem }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const created = await createAiSystemAction({
      assessmentId: ASSESSMENT_ID,
      isDemo: false,
      canMutate: true,
      draft: {
        name: 'Board Minutes Summariser',
        vendor: 'Anthropic',
        modelOrPlatform: 'Claude Enterprise',
        deploymentStatus: 'pilot',
        riskTier: 'high',
        ownerName: 'Priya Nair',
        ownerEmail: 'priya@example.com.au',
        dataClassification: 'confidential_client',
        usesAdmApp17: false,
        purposeSummary: 'Drafts action trackers from board packs.',
        linkedObligationIds: ['apra-cps-230-001'],
        linkedReviewIds: ['rev-001'],
      },
      fetchImpl: postFetch as unknown as typeof fetch,
    });

    expect(created.id).toBe('sys-live-new');
    expect(postFetch).toHaveBeenCalledTimes(1);
    const [postUrl, postInit] = postFetch.mock.calls[0] as [string, RequestInit];
    expect(postUrl).toBe(`/api/workspaces/assessments/${ASSESSMENT_ID}/systems`);
    expect(postInit.method).toBe('POST');
    expect(JSON.parse(String(postInit.body))).toMatchObject({
      name: 'Board Minutes Summariser',
      vendor: 'Anthropic',
      riskTier: 'high',
      linkedObligationIds: ['apra-cps-230-001'],
      linkedReviewIds: ['rev-001'],
    });

    const patchFetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(
        JSON.stringify({ system: { ...returnedSystem, deploymentStatus: 'retired' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const retired = await updateAiSystemStatusAction({
      assessmentId: ASSESSMENT_ID,
      isDemo: false,
      canMutate: true,
      system: returnedSystem,
      deploymentStatus: 'retired',
      fetchImpl: patchFetch as unknown as typeof fetch,
    });
    expect(retired.deploymentStatus).toBe('retired');
    const [patchUrl, patchInit] = patchFetch.mock.calls[0] as [string, RequestInit];
    expect(patchUrl).toBe(`/api/workspaces/assessments/${ASSESSMENT_ID}/systems/sys-live-new`);
    expect(patchInit.method).toBe('PATCH');
    expect(JSON.parse(String(patchInit.body))).toEqual({ deploymentStatus: 'retired' });

    const deleteFetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(null, { status: 204 }),
    );
    await deleteAiSystemAction({
      assessmentId: ASSESSMENT_ID,
      isDemo: false,
      canDelete: true,
      systemId: 'sys-live-new',
      fetchImpl: deleteFetch as unknown as typeof fetch,
    });
    const [deleteUrl, deleteInit] = deleteFetch.mock.calls[0] as [string, RequestInit];
    expect(deleteUrl).toBe(`/api/workspaces/assessments/${ASSESSMENT_ID}/systems/sys-live-new`);
    expect(deleteInit.method).toBe('DELETE');

    const conflictFetch = vi.fn(async () =>
      new Response(JSON.stringify({ error: 'Assessment is archived.' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    await expect(
      deleteAiSystemAction({
        assessmentId: ASSESSMENT_ID,
        isDemo: false,
        canDelete: true,
        systemId: 'sys-live-new',
        fetchImpl: conflictFetch as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/archived/i);
  });

  it('enforces RBAC and archived read-only restrictions by hiding mutation controls and rejecting mutations', async () => {
    expect(canMutateAiSystems('viewer', false)).toBe(false);
    expect(canDeleteAiSystems('viewer', false)).toBe(false);
    expect(canMutateAiSystems('contributor', false)).toBe(true);
    expect(canDeleteAiSystems('contributor', false)).toBe(false);
    expect(canMutateAiSystems('auditor', false)).toBe(true);
    expect(canDeleteAiSystems('auditor', false)).toBe(true);
    expect(canMutateAiSystems('owner', true)).toBe(false);
    expect(canDeleteAiSystems('owner', true)).toBe(false);

    const viewerHtml = renderTab({ actorRole: 'viewer', isArchived: false });
    expect(viewerHtml).toContain('Contributor role or higher is required');
    expect(viewerHtml).not.toContain('Register AI system');
    expect(viewerHtml).not.toContain('Move to production');
    expect(viewerHtml).not.toContain('>Retire<');
    expect(viewerHtml).not.toContain('>Delete<');

    const archivedHtml = renderTab({ actorRole: 'owner', isArchived: true });
    expect(archivedHtml).toContain('This assessment is archived and read-only.');
    expect(archivedHtml).not.toContain('Register AI system');
    expect(archivedHtml).not.toContain('Move to production');
    expect(archivedHtml).not.toContain('>Retire<');
    expect(archivedHtml).not.toContain('>Delete<');

    const contributorHtml = renderTab({ actorRole: 'contributor', isArchived: false });
    expect(contributorHtml).toContain('Register AI system');
    expect(contributorHtml).toContain('Move to production');
    expect(contributorHtml).toContain('>Retire<');
    expect(contributorHtml).not.toContain('>Delete<');

    const auditorHtml = renderTab({ actorRole: 'auditor', isArchived: false });
    expect(auditorHtml).toContain('Register AI system');
    expect(auditorHtml).toContain('>Delete<');

    await expect(
      createAiSystemAction({
        assessmentId: ASSESSMENT_ID,
        isDemo: true,
        canMutate: false,
        draft: {
          name: 'Blocked System',
          vendor: 'Vendor',
          modelOrPlatform: 'Model',
          deploymentStatus: 'pilot',
          riskTier: 'low',
          ownerName: 'Owner',
          ownerEmail: 'owner@example.com.au',
          dataClassification: 'internal',
          usesAdmApp17: false,
          purposeSummary: '',
          linkedObligationIds: [],
          linkedReviewIds: [],
        },
      }),
    ).rejects.toThrow(/read-only/i);

    await expect(
      deleteAiSystemAction({
        assessmentId: ASSESSMENT_ID,
        isDemo: true,
        canDelete: false,
        systemId: 'sys-claims-adm',
      }),
    ).rejects.toThrow(/auditor or owner/i);
  });

  it('invokes onJumpToObligation and onJumpToReview when drift and linked chips are clicked', () => {
    const onJumpToObligation = vi.fn();
    const onJumpToReview = vi.fn();
    const obligationsById = new Map(AVAILABLE_OBLIGATIONS.map((item) => [item.id, item]));
    const reviewsById = new Map(AVAILABLE_REVIEWS.map((item) => [item.id, item]));

    const cardTree = AiSystemCard({
      system: SAMPLE_SYSTEMS[0],
      driftImpact: SAMPLE_DRIFT_IMPACTS['sys-claims-adm'],
      obligationsById,
      reviewsById,
      canMutate: true,
      canDelete: true,
      isBusy: false,
      onJumpToObligation,
      onJumpToReview,
      onQuickStatusChange: vi.fn(),
      onDelete: vi.fn(),
    });

    const driftJumpButtons = findElements(
      cardTree,
      (el) =>
        el.type === 'button' &&
        el.props['data-drift-jump-obligation'] === 'oaic-privacy-app-1-7-001',
    );
    expect(driftJumpButtons).toHaveLength(1);
    const driftClick = driftJumpButtons[0].props.onClick as () => void;
    driftClick();
    expect(onJumpToObligation).toHaveBeenCalledWith('oaic-privacy-app-1-7-001');

    const chipButtons = findElements(
      cardTree,
      (el) => el.type === 'button' && el.props.className === 'system-link-chip',
    );
    expect(chipButtons.length).toBe(3);

    const secondObligationClick = chipButtons[1].props.onClick as () => void;
    secondObligationClick();
    expect(onJumpToObligation).toHaveBeenCalledWith('apra-cps-230-001');

    const reviewChipClick = chipButtons[2].props.onClick as () => void;
    reviewChipClick();
    expect(onJumpToReview).toHaveBeenCalledWith('rev-002');
  });

  it('renders an empty inventory state when zero AI systems exist', () => {
    const html = renderTab({ initialSystems: [] });
    expect(html).toContain('No AI systems registered yet');
    expect(html).not.toContain('aria-label="Registered AI systems"');
  });

  it('uses only design-tokens.css custom properties with zero hardcoded hex colors in systems.css', () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const cssPath = path.join(currentDir, 'systems.css');
    const tokensPath = path.resolve(currentDir, '../../app/design-tokens.css');

    const css = fs.readFileSync(cssPath, 'utf8');
    const tokensCss = fs.readFileSync(tokensPath, 'utf8');

    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\x2f\x2a/);
    expect(css).not.toMatch(/\x2f\x2f/);

    const definedTokens = new Set(
      [...tokensCss.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((match) => match[1]),
    );
    const usedTokens = [...css.matchAll(/var\((--[a-z0-9-]+)\)/gi)].map((match) => match[1]);
    expect(usedTokens.length).toBeGreaterThan(20);
    for (const token of usedTokens) {
      expect(definedTokens.has(token)).toBe(true);
    }
  });
});

describe('AiSystemsTab search keyboard and clear affordances', () => {
  afterEach(cleanup);

  function renderLiveTab() {
    return render(
      <AiSystemsTab
        assessmentId={ASSESSMENT_ID}
        isDemo={true}
        isArchived={false}
        actorRole="auditor"
        initialSystems={SAMPLE_SYSTEMS}
        driftImpactsBySystemId={SAMPLE_DRIFT_IMPACTS}
        availableObligations={AVAILABLE_OBLIGATIONS}
        availableReviews={AVAILABLE_REVIEWS}
      />,
    );
  }

  it('focuses the search input when / is pressed outside an editable field', () => {
    renderLiveTab();
    const input = screen.getByLabelText<HTMLInputElement>('Search AI systems');
    expect(document.activeElement).not.toBe(input);
    fireEvent.keyDown(document.body, { key: '/' });
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('');
  });

  it('keeps / typing intact while an editable field has focus', () => {
    renderLiveTab();
    const riskTierSelect = screen.getByLabelText<HTMLSelectElement>('Filter by risk tier');
    riskTierSelect.focus();
    fireEvent.keyDown(riskTierSelect, { key: '/' });
    expect(document.activeElement).toBe(riskTierSelect);
    expect(screen.getByLabelText<HTMLInputElement>('Search AI systems')).not.toBe(
      document.activeElement,
    );
  });

  it('shows a clear button while the search has a value and restores focus on clear', () => {
    renderLiveTab();
    const input = screen.getByLabelText<HTMLInputElement>('Search AI systems');
    expect(screen.queryByLabelText('Clear AI systems search')).toBeNull();

    fireEvent.change(input, { target: { value: 'claims' } });
    const clearButton = screen.getByLabelText('Clear AI systems search');
    input.blur();
    fireEvent.click(clearButton);
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
  });

  it('clears the search on Escape and blurs when the search is already empty', () => {
    renderLiveTab();
    const input = screen.getByLabelText<HTMLInputElement>('Search AI systems');
    fireEvent.change(input, { target: { value: 'copilot' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input.value).toBe('');

    input.focus();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(document.activeElement).not.toBe(input);
  });

  it('announces the visible system count through a polite live region', () => {
    renderLiveTab();
    const initialCount = screen.getByText(/Showing 4 of 4 AI systems/);
    expect(initialCount.getAttribute('aria-live')).toBe('polite');

    fireEvent.change(screen.getByLabelText('Search AI systems'), {
      target: { value: 'claims' },
    });
    const filteredCount = screen.getByText(/Showing 1 of 4 AI systems/);
    expect(filteredCount.getAttribute('aria-live')).toBe('polite');
  });
});
