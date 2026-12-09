import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildPolicy } from '@/test/factories';
import { getPolicies, getRuleScopes } from '@/lib/data-service';
import { parseRuleScopes } from '@/lib/rule-finder/scope';
import { STATE_JURISDICTIONS } from '@/lib/rule-finder/questions';
import { readFollows } from '@/lib/follows';
import RuleFinderPage from './page';

vi.mock('@/lib/data-service', () => ({ getPolicies: vi.fn(), getRuleScopes: vi.fn() }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const reviewed = {
  status: 'reviewed',
  draftedBy: 'Claude (agent)',
  draftedAt: '2026-10-23',
  reviewedBy: 'Daniel Alkurdi',
  reviewedAt: '2026-10-23',
};

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/rule-finder');
  Element.prototype.scrollIntoView = vi.fn();
  vi.mocked(getPolicies).mockResolvedValue([
    buildPolicy({ id: 'dta-policy', title: 'Policy for the Responsible Use of AI in Government' }),
    buildPolicy({ id: 'sc-gen-23', title: 'SC Gen 23', jurisdiction: 'nsw' }),
  ]);
  vi.mocked(getRuleScopes).mockResolvedValue(
    parseRuleScopes([
      {
        policyId: 'dta-policy',
        kind: 'rule',
        legalForce: 'government_mandatory',
        appliesTo: ['commonwealth_entity'],
        scope: { quote: 'This policy applies to all non-corporate Commonwealth entities.', pinpoint: 'Application', url: 'https://www.digital.gov.au/policy' },
        review: reviewed,
      },
      {
        policyId: 'sc-gen-23',
        kind: 'rule',
        legalForce: 'binding',
        appliesTo: ['court_user'],
        scope: { quote: 'This Practice Note applies to all proceedings.', pinpoint: 'para 1', url: 'https://supremecourt.nsw.gov.au/sc-gen-23' },
        review: reviewed,
      },
    ]),
  );
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function answer(label: string) {
  fireEvent.click(screen.getByRole('button', { name: label }));
}

it('walks a Commonwealth official through the questions to quoted, grouped results', async () => {
  render(await RuleFinderPage());

  expect(screen.getByText('Question 1 of 10')).toBeInTheDocument();
  answer('Commonwealth only');
  answer('Yes');
  for (let index = 0; index < 4; index += 1) answer('No');
  answer('No');
  for (let index = 0; index < 3; index += 1) answer('No');

  expect(screen.getByRole('heading', { name: '1 rule names organisations like yours' })).toBeInTheDocument();
  const group = screen.getByRole('region', { name: 'Mandatory for government · 1' });
  expect(within(group).getByRole('link', { name: 'Policy for the Responsible Use of AI in Government' })).toHaveAttribute(
    'href',
    '/policies/dta-policy',
  );
  expect(within(group).getByText(/applies to all non-corporate Commonwealth entities/)).toBeInTheDocument();
  expect(screen.queryByText('SC Gen 23')).not.toBeInTheDocument();
  expect(screen.getByText(/not legal advice/)).toBeInTheDocument();
  expect(window.location.search).toBe('?who=commonwealth_entity&where=');

  answer('Follow all 1');
  expect(readFollows()).toEqual([{ kind: 'policy', id: 'dta-policy' }]);
  expect(screen.getByRole('button', { name: 'Following all of these' })).toBeDisabled();
});

it('opens a shared link on its results', async () => {
  window.history.replaceState(null, '', '/rule-finder?who=court_user&where=nsw');
  render(await RuleFinderPage());
  expect(await screen.findByRole('region', { name: 'Binding · 1' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'SC Gen 23' })).toBeInTheDocument();
});

it('copies the answers URL from the results view', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  window.history.replaceState(null, '', '/rule-finder?who=court_user&where=nsw');
  render(await RuleFinderPage());

  fireEvent.click(await screen.findByRole('button', { name: 'Copy link to this view' }));
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/rule-finder?who=court_user&where=nsw'));
  expect(await screen.findByText('Copied')).toBeInTheDocument();
});

it('offers ranked recovery chips when no rule matches and recovers on click', async () => {
  window.history.replaceState(null, '', '/rule-finder?who=court_user&where=');
  render(await RuleFinderPage());

  expect(screen.getByRole('heading', { name: '0 rules name organisations like yours' })).toBeInTheDocument();
  expect(screen.getByText('No reviewed rule in the register names your answers yet.')).toBeInTheDocument();
  const recoveries = screen.getByRole('group', { name: 'Recover rules by broadening your answers' });
  expect(within(recoveries).getAllByRole('button')).toHaveLength(3);
  expect(within(recoveries).getByRole('button', { name: 'Broaden both your answers (2 more rules)' })).toBeInTheDocument();
  expect(within(recoveries).getByRole('button', { name: 'Include every state and territory (1 more rule)' })).toBeInTheDocument();

  fireEvent.click(within(recoveries).getByRole('button', { name: 'Include every state and territory (1 more rule)' }));

  const written = new URLSearchParams(window.location.search);
  expect(written.get('who')).toBe('court_user');
  expect(written.get('where')).toBe(STATE_JURISDICTIONS.join(','));
  expect(await screen.findByRole('region', { name: 'Binding · 1' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'SC Gen 23' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '1 rule names organisations like yours' })).toHaveFocus();
  expect(screen.queryByRole('group', { name: 'Recover rules by broadening your answers' })).not.toBeInTheDocument();
});

it('explains when broadening the answers cannot recover a rule', async () => {
  vi.mocked(getPolicies).mockResolvedValue([buildPolicy({ id: 'gone-policy', title: 'Withdrawn policy', status: 'superseded' })]);
  window.history.replaceState(null, '', '/rule-finder?who=court_user&where=');
  render(await RuleFinderPage());

  expect(screen.getByRole('heading', { name: '0 rules name organisations like yours' })).toBeInTheDocument();
  expect(screen.getByText(/Broadening your answers would still find no reviewed rule/)).toBeInTheDocument();
  expect(screen.queryByRole('group', { name: 'Recover rules by broadening your answers' })).not.toBeInTheDocument();
});

it('stays hidden until an editor has reviewed a scope entry', async () => {
  vi.mocked(getRuleScopes).mockResolvedValue([]);
  await expect(RuleFinderPage()).rejects.toThrow('NEXT_NOT_FOUND');
});

it('matches primary-source clauses scoped strictly to the matched rules and syncs ?use=', async () => {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      mode: 'hybrid',
      total: 1,
      data: [
        {
          chunkId: 'sc-gen-23::para-9',
          policyId: 'sc-gen-23',
          policyTitle: 'SC Gen 23',
          jurisdiction: 'nsw',
          policyType: 'practice_note',
          legalForce: 'binding',
          locator: 'Paragraph 9',
          anchorSlug: 'para-9',
          headingPath: ['Affidavits'],
          clauseKind: 'prohibition',
          reproductionTier: 'pinpoint_excerpt',
          licenceLabel: 'NSW Crown copyright',
          excerpt: 'Generative AI must not be used to generate the content of an affidavit.',
          citation: 'SC Gen 23, Paragraph 9',
          sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
          sourceContentHash: 'a'.repeat(64),
          chunkHash: 'b'.repeat(64),
          score: 0.94,
        },
      ],
    }),
  });
  vi.stubGlobal('fetch', fetchMock);
  window.history.replaceState(null, '', '/rule-finder?who=court_user&where=nsw');

  render(await RuleFinderPage());

  const input = screen.getByLabelText('Describe your AI use case');
  fireEvent.change(input, { target: { value: 'drafting affidavits with ChatGPT' } });
  fireEvent.click(screen.getByRole('button', { name: 'Match clauses' }));

  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  const [requestUrl] = fetchMock.mock.calls[0] as [string];
  expect(requestUrl).toContain('/api/search/clauses?');
  expect(requestUrl).toContain('q=drafting+affidavits+with+ChatGPT');
  expect(requestUrl).toContain('policyIds=sc-gen-23');
  expect(window.location.search).toContain('use=drafting+affidavits+with+ChatGPT');

  expect(await screen.findByText('Semantic + keyword')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('1 matching clause across 1 of your 1 rule');
  const group = screen.getByRole('region', { name: 'Binding · 1' });
  expect(within(group).getByText('1 matching clause')).toBeInTheDocument();
  expect(within(group).getByRole('link', { name: 'Paragraph 9' })).toHaveAttribute(
    'href',
    '/policies/sc-gen-23#chunk-para-9',
  );
  expect(screen.getByRole('link', { name: 'Open clause' })).toHaveAttribute(
    'href',
    '/policies/sc-gen-23#chunk-para-9',
  );
  expect(screen.getByRole('link', { name: 'Export Audit Pack →' })).toHaveAttribute(
    'href',
    'https://audit.policai.org/pack?who=court_user&j=nsw',
  );

  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(window.location.search).toBe('?who=court_user&where=nsw');
});

it('runs scoped clause matching automatically when opened with ?use= in the URL', async () => {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      mode: 'lexical',
      total: 1,
      data: [
        {
          chunkId: 'sc-gen-23::para-9',
          policyId: 'sc-gen-23',
          policyTitle: 'SC Gen 23',
          jurisdiction: 'nsw',
          policyType: 'practice_note',
          legalForce: 'binding',
          locator: 'Paragraph 9',
          anchorSlug: 'para-9',
          headingPath: ['Affidavits'],
          clauseKind: 'prohibition',
          reproductionTier: 'pinpoint_excerpt',
          licenceLabel: 'NSW Crown copyright',
          excerpt: 'Generative AI must not be used to generate the content of an affidavit.',
          citation: 'SC Gen 23, Paragraph 9',
          sourceUrl: 'https://supremecourt.nsw.gov.au/sc-gen-23',
          sourceContentHash: 'a'.repeat(64),
          chunkHash: 'b'.repeat(64),
          score: 0.82,
        },
      ],
    }),
  });
  vi.stubGlobal('fetch', fetchMock);
  window.history.replaceState(
    null,
    '',
    '/rule-finder?who=court_user&where=nsw&use=affidavits',
  );

  render(await RuleFinderPage());

  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  expect(await screen.findByText('Keyword search')).toBeInTheDocument();
  expect(screen.getByLabelText('Describe your AI use case')).toHaveValue('affidavits');
});

it('moves focus to the results heading when the last answer completes the wizard', async () => {
  render(await RuleFinderPage());

  answer('Commonwealth only');
  answer('Yes');
  for (let index = 0; index < 4; index += 1) answer('No');
  answer('No');
  for (let index = 0; index < 3; index += 1) answer('No');

  expect(screen.getByRole('heading', { name: '1 rule names organisations like yours' })).toHaveFocus();
});

it('moves focus to the results heading when a practitioner preset jumps to results', async () => {
  render(await RuleFinderPage());

  fireEvent.click(screen.getByRole('button', { name: /Law firm \/ litigation/ }));

  expect(screen.getByRole('heading', { name: '1 rule names organisations like yours' })).toHaveFocus();
});

it('moves focus to the question heading when Start again returns to the wizard', async () => {
  window.history.replaceState(null, '', '/rule-finder?who=court_user&where=nsw');
  render(await RuleFinderPage());
  expect(await screen.findByRole('region', { name: 'Binding · 1' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Start again' }));

  expect(screen.getByRole('heading', { name: 'Where do you work?' })).toHaveFocus();
});

it('does not move focus when a shared results link loads', async () => {
  window.history.replaceState(null, '', '/rule-finder?who=court_user&where=nsw');
  render(await RuleFinderPage());

  expect(await screen.findByRole('region', { name: 'Binding · 1' })).toBeInTheDocument();
  expect(document.activeElement).toBe(document.body);
});

it('preserves Next.js history state when writing the finder query', async () => {
  render(await RuleFinderPage());

  window.history.replaceState({ nextId__: 'k', scroll: true }, '', '/rule-finder');
  fireEvent.click(screen.getByRole('button', { name: /Law firm \/ litigation/ }));

  expect(window.location.search).toContain('who=');
  expect(window.history.state).toEqual({ nextId__: 'k', scroll: true });

  fireEvent.click(screen.getByRole('button', { name: 'Start again' }));
  expect(window.history.state).toEqual({ nextId__: 'k', scroll: true });
  expect(window.location.search).toBe('');
});

it('jumps directly to results from practitioner presets and Skip to results', async () => {
  render(await RuleFinderPage());

  fireEvent.click(screen.getByRole('button', { name: /Law firm \/ litigation/ }));
  expect(await screen.findByRole('region', { name: 'Binding · 1' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'SC Gen 23' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Export Audit Pack →' })).toHaveAttribute(
    'href',
    expect.stringContaining('j=nsw'),
  );

  fireEvent.click(screen.getByRole('button', { name: 'Start again' }));
  fireEvent.click(screen.getByRole('button', { name: 'New South Wales' }));
  fireEvent.click(screen.getByRole('button', { name: 'Skip to results' }));
  expect(screen.getByRole('heading', { name: '0 rules name organisations like yours' })).toBeInTheDocument();
  expect(window.location.search).toBe('?who=&where=nsw');
});
