import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Policy } from '@/types';
import type { PolicyChunkBundle } from '@/lib/chunks/types';
import { parseSiteReuse } from '@/lib/watch-coverage/site-reuse';
import { PolicyDetailTabs } from './policy-detail-tabs';

const policy: Policy = {
  id: 'record-1',
  title: 'Guidance note',
  description: 'A description',
  jurisdiction: 'federal',
  type: 'guideline',
  status: 'active',
  effectiveDate: '2026-01-01',
  dates: [{ type: 'issued', date: '2026-01-01', precision: 'day', primary: true }],
  agencies: ['Test department'],
  tags: [],
  themes: ['generative-ai'],
  sourceUrl: 'https://example.gov.au/policy',
  content:
    'Three requirements apply to every filing made here. Requirement 1: state that AI was used. Requirement 2: check the document by hand.',
  aiSummary: '',
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
  verification: { status: 'verified', source: { url: 'https://example.gov.au/policy' }, checkedAt: '2026-01-01' },
};

const clauseDeepLinkBundle: PolicyChunkBundle = {
  schemaVersion: 1,
  policyId: policy.id,
  policyTitle: policy.title,
  jurisdiction: policy.jurisdiction,
  policyType: policy.type,
  legalForce: null,
  sourceUrl: policy.sourceUrl,
  sourceContentHash: 'abc123',
  reproductionTier: 'pinpoint_excerpt',
  origin: 'source_document',
  licenceLabel: 'CC BY 4.0',
  generatedAt: '2026-12-04T00:00:00Z',
  chunkCount: 1,
  chunks: [
    {
      id: 'chunk-1',
      policyId: policy.id,
      sequence: 1,
      sourceUrl: policy.sourceUrl,
      sourceContentHash: 'abc123',
      chunkHash: 'deadbeef01',
      reproductionTier: 'pinpoint_excerpt',
      licenceLabel: 'CC BY 4.0',
      headingPath: [],
      locator: 'Section 1',
      anchorSlug: 'section-1',
      clauseKind: 'obligation',
      themes: [],
      excerpt: 'Bounded excerpt of Section 1.',
      tokenEstimate: 8,
    },
  ],
};

afterEach(() => {
  window.history.replaceState({}, '', '/');
});

describe('PolicyDetailTabs', () => {
  it('renders each Requirement marker as its own labelled block', () => {
    render(<PolicyDetailTabs policy={policy} />);
    expect(screen.getByText('Requirement 1:').tagName).toBe('STRONG');
    expect(screen.getByText('Requirement 2:').tagName).toBe('STRONG');
  });

  it('leads with the official source and keeps the other actions under More', () => {
    render(<PolicyDetailTabs policy={policy} />);
    expect(screen.getByRole('link', { name: 'View official source' })).toHaveAttribute('href', policy.sourceUrl);
    expect(screen.getByRole('button', { name: 'Follow Guidance note' })).toHaveTextContent(/^Follow$/);
    const more = screen.getByText('More').closest('details')!;
    expect(more.open).toBe(false);
    for (const name of ['Copy link', 'Download data']) {
      expect(within(more).getByRole('button', { name, hidden: true })).toBeInTheDocument();
    }
    expect(within(more).getByRole('link', { name: 'Markdown with sources', hidden: true })).toHaveAttribute(
      'href',
      '/api/policies/record-1/markdown',
    );
    more.open = true;
    fireEvent.keyDown(within(more).getByRole('button', { name: 'Copy link' }), { key: 'Escape' });
    expect(more.open).toBe(false);
  });

  it('shows the status and each recorded date once', () => {
    render(<PolicyDetailTabs policy={policy} />);
    expect(screen.getAllByText('Active')).toHaveLength(1);
    expect(screen.getAllByText('Issued')).toHaveLength(1);
    expect(screen.queryByRole('heading', { name: 'Policy changes' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Source verification' })).toBeNull();
    expect(screen.getByText('Verified against the official source')).toBeInTheDocument();
  });
});

describe('PolicyDetailTabs structured summary', () => {
  const structured = {
    ...policy,
    aiSummary: 'Filers must say when AI was used.',
    content: '## What it requires\n- **Disclose use.** Say where and how. [para 4.11]\n## Limits\n- Public tools only.',
  };

  it('leads with the meaning, then lists headed points with their pinpoints', () => {
    render(<PolicyDetailTabs policy={structured} />);
    const summary = screen.getByRole('region', { name: 'Editorial summary' });
    expect(within(summary).getByText('Filers must say when AI was used.')).toBeInTheDocument();
    expect(within(summary).getByRole('heading', { name: 'What it requires' })).toBeInTheDocument();
    expect(within(summary).getByText('Disclose use.').tagName).toBe('STRONG');
    expect(within(summary).getAllByRole('listitem')[0]).toHaveTextContent('Disclose use. Say where and how. para 4.11');
    expect(screen.queryByRole('heading', { name: 'What this means' })).toBeNull();
  });

  it.each(['Key requirements', 'Full text'])('never shows the raw markers on the %s tab', (tab) => {
    render(<PolicyDetailTabs policy={structured} />);
    fireEvent.click(screen.getByRole('tab', { name: tab }));
    expect(screen.getByRole('heading', { name: 'Limits' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/##|\*\*|\[para/);
  });
});

describe('PolicyDetailTabs "What this means" box', () => {
  it('shows a summary that differs from the description', () => {
    render(<PolicyDetailTabs policy={{ ...policy, aiSummary: 'Filers must say when AI was used.' }} />);
    expect(screen.getByRole('heading', { name: 'What this means' })).toBeInTheDocument();
    expect(screen.getByText('Filers must say when AI was used.')).toBeInTheDocument();
  });

  it('hides a summary that only repeats the description', () => {
    render(<PolicyDetailTabs policy={{ ...policy, aiSummary: '  a  DESCRIPTION\n' }} />);
    expect(screen.queryByRole('heading', { name: 'What this means' })).toBeNull();
    expect(screen.queryByText('Machine-assisted editorial summary')).toBeNull();
    expect(screen.getAllByText('A description')).toHaveLength(1);
  });
});

describe('PolicyDetailTabs verification dates', () => {
  it('shows the checked and retrieved stamps as Sydney calendar days', () => {
    render(
      <PolicyDetailTabs
        policy={{
          ...policy,
          verification: {
            status: 'verified',
            source: { url: 'https://example.gov.au/policy', retrievedAt: '2026-09-30T13:59:59Z' },
            checkedAt: '2026-09-30T14:00:00Z',
          },
        }}
      />,
    );
    expect(screen.getByText('Checked').nextElementSibling).toHaveTextContent(/^1 Oct 2026$/);
    expect(screen.getByText('Retrieved').nextElementSibling).toHaveTextContent(/^30 Sep 2026$/);
  });
});

describe('PolicyDetailTabs site reuse terms', () => {
  it('links the source site’s licence to the copyright page it came from', () => {
    const [sourceReuse] = parseSiteReuse([
      {
        host: 'example.gov.au',
        status: 'stated',
        terms: { kind: 'creative_commons', licence: 'CC-BY-4.0' },
        termsUrl: 'https://example.gov.au/copyright',
        checkedAt: '2026-10-22',
      },
    ]);
    if (sourceReuse.status !== 'stated') throw new Error('fixture must be stated');
    render(<PolicyDetailTabs policy={policy} sourceReuse={sourceReuse} />);
    expect(screen.getByText('Site reuse terms').nextElementSibling).toHaveTextContent('CC BY 4.0');
    expect(screen.getByRole('link', { name: 'CC BY 4.0' })).toHaveAttribute('href', 'https://example.gov.au/copyright');
  });

  it('says nothing about reuse when the site has not been checked', () => {
    render(<PolicyDetailTabs policy={policy} />);
    expect(screen.queryByText('Site reuse terms')).toBeNull();
  });
});

describe('PolicyDetailTabs tab keyboard pattern', () => {
  it('moves across the four section tabs with arrows, Home and End and keeps one tab stop', () => {
    render(<PolicyDetailTabs policy={policy} />);
    const [overview, requirements, clauses, content] = screen.getAllByRole('tab');
    expect(
      [overview, requirements, clauses, content].map((tab) => tab.getAttribute('tabindex')),
    ).toEqual(['0', '-1', '-1', '-1']);

    fireEvent.keyDown(overview, { key: 'ArrowRight' });
    expect(requirements).toHaveAttribute('aria-selected', 'true');
    expect(requirements).toHaveFocus();

    fireEvent.keyDown(requirements, { key: 'End' });
    expect(content).toHaveAttribute('aria-selected', 'true');
    expect(content).toHaveFocus();

    fireEvent.keyDown(content, { key: 'Home' });
    expect(overview).toHaveAttribute('aria-selected', 'true');
    expect(overview).toHaveFocus();

    fireEvent.keyDown(overview, { key: 'ArrowLeft' });
    expect(content).toHaveAttribute('aria-selected', 'true');
  });

  it('labels the visible panel from the selected tab', () => {
    render(<PolicyDetailTabs policy={policy} />);
    const overview = screen.getByRole('tab', { name: 'Overview' });
    const panel = screen.getByRole('tabpanel');
    expect(overview).toHaveAttribute('aria-controls', panel.id);
    expect(panel).toHaveAttribute('aria-labelledby', overview.id);

    fireEvent.click(screen.getByRole('tab', { name: 'Key requirements' }));
    const requirements = screen.getByRole('tab', { name: 'Key requirements' });
    const requirementsPanel = screen.getByRole('tabpanel');
    expect(requirements).toHaveAttribute('aria-controls', requirementsPanel.id);
    expect(requirementsPanel).toHaveAttribute('aria-labelledby', requirements.id);
  });
});

describe('PolicyDetailTabs related slot', () => {
  it('renders the related node in the summary column', () => {
    render(<PolicyDetailTabs policy={policy} related={<p>related slot</p>} />);
    expect(screen.getByText('related slot')).toBeInTheDocument();
  });
});

describe('PolicyDetailTabs verbatim official text and Audit link', () => {
  it('renders verbatim official source text inline on Overview and Full text for CC BY instruments', () => {
    render(
      <PolicyDetailTabs
        policy={policy}
        chunkBundle={{
          schemaVersion: 1,
          policyId: policy.id,
          policyTitle: policy.title,
          jurisdiction: policy.jurisdiction,
          policyType: policy.type,
          legalForce: null,
          sourceUrl: policy.sourceUrl,
          sourceContentHash: 'abc123',
          reproductionTier: 'verbatim_full',
          origin: 'source_document',
          licenceLabel: 'CC BY 4.0',
          generatedAt: '2026-12-04T00:00:00Z',
          chunkCount: 1,
          chunks: [
            {
              id: 'chunk-1',
              policyId: policy.id,
              sequence: 1,
              anchorSlug: 'section-1',
              locator: 'Section 1',
              headingPath: ['Joint statement'],
              clauseKind: 'obligation',
              themes: ['generative-ai'],
              reproductionTier: 'verbatim_full',
              licenceLabel: 'CC BY 4.0',
              text: 'Verbatim official first paragraph.\n\nVerbatim official second paragraph.',
              excerpt: 'Verbatim official first paragraph.',
              tokenEstimate: 12,
              chunkHash: 'deadbeef01',
              sourceContentHash: 'abc123',
              sourceUrl: policy.sourceUrl,
            },
          ],
        }}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Official source text' })).toBeInTheDocument();
    expect(screen.getByText('Verbatim official first paragraph.')).toBeInTheDocument();
    expect(screen.getByText('Verbatim official second paragraph.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Full text' }));
    expect(screen.getByText('Verbatim official first paragraph.')).toBeInTheDocument();
  });

  it('promotes Track in Policai Audit out of More and folds developer/RAG links into a disclosure', () => {
    const { rerender } = render(<PolicyDetailTabs policy={policy} />);
    const auditLink = screen.getByRole('link', { name: 'Track in Policai Audit' });
    expect(auditLink).toHaveAttribute('href', 'https://audit.policai.org/pack?policies=record-1');
    const more = screen.getByText('More').closest('details')!;
    expect(more.contains(auditLink)).toBe(false);
    expect(within(more).getByRole('link', { name: 'JSONL', hidden: true })).toHaveAttribute(
      'href',
      '/api/policies/record-1/chunks?format=jsonl',
    );
    expect(within(more).getByRole('link', { name: 'Chunk manifest', hidden: true })).toHaveAttribute(
      'href',
      '/api/chunks/manifest',
    );
    expect(within(more).getByRole('link', { name: '/llms.txt', hidden: true })).toHaveAttribute(
      'href',
      '/llms.txt',
    );

    rerender(<PolicyDetailTabs policy={{ ...policy, id: 'sc-gen-23', type: 'practice_note' }} />);
    expect(screen.getByRole('link', { name: 'Track in Policai Audit' })).toHaveAttribute(
      'href',
      'https://audit.policai.org/pack?pack=court&policies=sc-gen-23',
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('hydrates R2 chunks on mount when static build lacked a source_document bundle', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            schemaVersion: 1,
            policyId: policy.id,
            policyTitle: policy.title,
            jurisdiction: policy.jurisdiction,
            policyType: policy.type,
            legalForce: null,
            sourceUrl: policy.sourceUrl,
            sourceContentHash: 'abc123',
            reproductionTier: 'verbatim_full',
            origin: 'source_document',
            licenceLabel: 'CC BY 4.0',
            generatedAt: '2026-12-04T00:00:00Z',
            chunkCount: 1,
            chunks: [
              {
                id: 'hydrated-1',
                policyId: policy.id,
                sequence: 1,
                anchorSlug: 'section-1',
                locator: 'Section 1',
                headingPath: [],
                clauseKind: 'obligation',
                themes: ['generative-ai'],
                reproductionTier: 'verbatim_full',
                licenceLabel: 'CC BY 4.0',
                text: 'Hydrated verbatim paragraph from live R2.',
                excerpt: 'Hydrated verbatim paragraph from live R2.',
                tokenEstimate: 8,
                chunkHash: 'deadbeef02',
                sourceContentHash: 'abc123',
                sourceUrl: policy.sourceUrl,
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(<PolicyDetailTabs policy={policy} hasIndexedChunks />);

    await waitFor(() => {
      expect(screen.getByText('Hydrated verbatim paragraph from live R2.')).toBeInTheDocument();
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/policies/record-1/chunks?format=json',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });
});

describe('PolicyDetailTabs clause deep links', () => {
  const firstClause = clauseDeepLinkBundle.chunks[0];
  const secondClause = {
    ...firstClause,
    id: 'chunk-2',
    sequence: 2,
    locator: 'Section 2',
    anchorSlug: 'section-2',
    excerpt: 'Bounded excerpt of Section 2.',
  };
  const twoClauseDeepLinkBundle: PolicyChunkBundle = {
    ...clauseDeepLinkBundle,
    chunkCount: 2,
    chunks: [firstClause, secondClause],
  };

  function stubMatchMedia(matches: boolean) {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: () => ({ matches }),
    });
  }

  beforeEach(() => {
    window.history.replaceState({}, '', '/');
    stubMatchMedia(false);
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    window.history.replaceState({}, '', '/');
  });

  it('switches to the Clauses tab and focuses the targeted clause for a #chunk- deep link', async () => {
    window.history.replaceState({}, '', '/policies/record-1#chunk-section-1');
    render(<PolicyDetailTabs policy={policy} chunkBundle={clauseDeepLinkBundle} />);
    const chunk = document.getElementById('chunk-section-1');
    expect(chunk).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tab', { name: /Clauses/ })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => {
      expect(document.activeElement).toBe(chunk);
    });
  });

  it('scrolls the targeted clause into view smoothly by default', async () => {
    window.history.replaceState({}, '', '/policies/record-1#chunk-section-1');
    render(<PolicyDetailTabs policy={policy} chunkBundle={clauseDeepLinkBundle} />);
    await waitFor(() => {
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({
        behavior: 'smooth',
        block: 'start',
      });
    });
  });

  it('scrolls the targeted clause instantly when reduced motion is requested', async () => {
    window.history.replaceState({}, '', '/policies/record-1#chunk-section-1');
    stubMatchMedia(true);
    render(<PolicyDetailTabs policy={policy} chunkBundle={clauseDeepLinkBundle} />);
    await waitFor(() => {
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({
        behavior: 'auto',
        block: 'start',
      });
    });
  });

  it('focuses and scrolls the deep-linked clause once async chunk hydration delivers it', async () => {
    window.history.replaceState({}, '', '/policies/record-1#chunk-section-1');
    let releaseChunks: () => void = () => {};
    const chunksReady = new Promise<void>((resolve) => {
      releaseChunks = resolve;
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise((resolve) => {
          chunksReady.then(() =>
            resolve(
              new Response(
                JSON.stringify({ success: true, data: { ...clauseDeepLinkBundle, policyId: policy.id } }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
              ),
            ),
          );
        }),
    );

    render(<PolicyDetailTabs policy={policy} hasIndexedChunks />);
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Clauses/ })).toHaveAttribute('aria-selected', 'true');
    });
    expect(document.getElementById('chunk-section-1')).toBeNull();
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();

    releaseChunks();

    const chunk = await waitFor(() => {
      const target = document.getElementById('chunk-section-1');
      expect(target).not.toBeNull();
      return target!;
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(chunk);
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({
        behavior: 'smooth',
        block: 'start',
      });
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('focuses the deep-linked clause exactly once when SSR chunks are already present', async () => {
    window.history.replaceState({}, '', '/policies/record-1#chunk-section-1');
    render(<PolicyDetailTabs policy={policy} chunkBundle={clauseDeepLinkBundle} />);
    await waitFor(() => {
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('re-activates focus and scroll when hashchange navigates to another #chunk- anchor', async () => {
    window.history.replaceState({}, '', '/policies/record-1');
    render(<PolicyDetailTabs policy={policy} chunkBundle={twoClauseDeepLinkBundle} />);
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();

    window.location.hash = '#chunk-section-1';
    const first = await waitFor(() => {
      const target = document.getElementById('chunk-section-1');
      expect(target).not.toBeNull();
      return target!;
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(first);
    });
    expect(screen.getByRole('tab', { name: /Clauses/ })).toHaveAttribute('aria-selected', 'true');

    window.location.hash = '#chunk-section-2';
    const second = await waitFor(() => {
      const target = document.getElementById('chunk-section-2');
      expect(target).not.toBeNull();
      return target!;
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(second);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('ignores a malformed percent-encoded #chunk- anchor on arrival without breaking the page', () => {
    window.history.replaceState({}, '', '/policies/record-1#chunk-100%');
    render(<PolicyDetailTabs policy={policy} chunkBundle={clauseDeepLinkBundle} />);
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Guidance note' })).toBeInTheDocument();
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it('keeps deep links working after a malformed #chunk- anchor arrives via hashchange', async () => {
    window.history.replaceState({}, '', '/policies/record-1');
    render(<PolicyDetailTabs policy={policy} chunkBundle={twoClauseDeepLinkBundle} />);
    window.location.hash = '#chunk-%zz';
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');

    window.location.hash = '#chunk-section-1';
    const first = await waitFor(() => {
      const target = document.getElementById('chunk-section-1');
      expect(target).not.toBeNull();
      return target!;
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(first);
    });
  });

  it('accents the deep-linked clause and reserves a transparent accent track on the others', async () => {
    window.history.replaceState({}, '', '/policies/record-1#chunk-section-1');
    render(<PolicyDetailTabs policy={policy} chunkBundle={twoClauseDeepLinkBundle} />);
    await waitFor(() => {
      expect(document.getElementById('chunk-section-1')).toHaveClass('border-l-primary');
    });
    expect(document.getElementById('chunk-section-1')).toHaveClass('rounded-md');
    expect(document.getElementById('chunk-section-2')).toHaveClass('border-l-transparent');
    expect(document.getElementById('chunk-section-2')).not.toHaveClass('border-l-primary');
  });

  it('moves the accent from the previous clause when hashchange targets another anchor', async () => {
    window.history.replaceState({}, '', '/policies/record-1#chunk-section-1');
    render(<PolicyDetailTabs policy={policy} chunkBundle={twoClauseDeepLinkBundle} />);
    await waitFor(() => {
      expect(document.getElementById('chunk-section-1')).toHaveClass('border-l-primary');
    });

    window.location.hash = '#chunk-section-2';
    await waitFor(() => {
      expect(document.getElementById('chunk-section-2')).toHaveClass('border-l-primary');
    });
    expect(document.getElementById('chunk-section-1')).toHaveClass('border-l-transparent');
  });

  it('flashes the arrived clause and moves the flash when hashchange retargets', async () => {
    window.history.replaceState({}, '', '/policies/record-1#chunk-section-1');
    render(<PolicyDetailTabs policy={policy} chunkBundle={twoClauseDeepLinkBundle} />);
    await waitFor(() => {
      expect(document.getElementById('chunk-section-1')).toHaveClass('clause-arrival-flash');
    });
    expect(document.getElementById('chunk-section-2')).not.toHaveClass('clause-arrival-flash');

    window.location.hash = '#chunk-section-2';
    await waitFor(() => {
      expect(document.getElementById('chunk-section-2')).toHaveClass('clause-arrival-flash');
    });
    expect(document.getElementById('chunk-section-1')).not.toHaveClass('clause-arrival-flash');
  });

  it('settles the arrival flash back into the persistent accent after its duration', async () => {
    vi.useFakeTimers();
    try {
      window.history.replaceState({}, '', '/policies/record-1#chunk-section-1');
      render(<PolicyDetailTabs policy={policy} chunkBundle={twoClauseDeepLinkBundle} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      const chunk = document.getElementById('chunk-section-1');
      expect(chunk).toHaveClass('clause-arrival-flash');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1700);
      });
      expect(chunk).not.toHaveClass('clause-arrival-flash');
      expect(chunk).toHaveClass('border-l-primary');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('PolicyDetailTabs clause deep-link copy', () => {
  const twoClauseCopyBundle: PolicyChunkBundle = {
    ...clauseDeepLinkBundle,
    chunkCount: 2,
    chunks: [
      clauseDeepLinkBundle.chunks[0],
      {
        ...clauseDeepLinkBundle.chunks[0],
        id: 'chunk-2',
        sequence: 2,
        locator: 'Section 2',
        anchorSlug: 'section 2',
        excerpt: 'Bounded excerpt of Section 2.',
      },
    ],
  };

  beforeEach(() => {
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState({}, '', '/');
  });

  it('copies the canonical deep-link URL for each clause under a distinct accessible label', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(<PolicyDetailTabs policy={policy} chunkBundle={twoClauseCopyBundle} />);
    fireEvent.click(screen.getByRole('tab', { name: /Clauses/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Copy link to Section 1' }));
    expect(writeText).toHaveBeenCalledWith(
      'https://policai.org/policies/record-1#chunk-section-1',
    );
    expect(await screen.findByText('Copied')).toBeInTheDocument();

    writeText.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Copy link to Section 2' }));
    expect(writeText).toHaveBeenCalledWith(
      'https://policai.org/policies/record-1#chunk-section%202',
    );
  });
});

describe('PolicyDetailTabs superseded banner', () => {
  it('links the superseded banner to the published replacement', () => {
    render(
      <PolicyDetailTabs
        policy={{ ...policy, status: 'superseded', supersededBy: 'policy-2' }}
        supersededByPolicy={{ id: 'policy-2', title: 'Guidance for AI Adoption' }}
      />,
    );
    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent(
      'This instrument has been superseded by Guidance for AI Adoption and is retained for the historical record.',
    );
    expect(within(banner).getByRole('link', { name: 'Guidance for AI Adoption' })).toHaveAttribute(
      'href',
      '/policies/policy-2',
    );
  });

  it('keeps the superseded banner plain when no public replacement is given', () => {
    render(<PolicyDetailTabs policy={{ ...policy, status: 'superseded', supersededBy: 'policy-2' }} />);
    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent(
      'This instrument has been superseded and is retained for the historical record.',
    );
    expect(within(banner).queryByRole('link')).toBeNull();
  });

  it('announces the closed banner as a status without a link', () => {
    render(<PolicyDetailTabs policy={{ ...policy, status: 'closed' }} />);
    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent('This consultation or proposal is closed and no longer active.');
    expect(within(banner).queryByRole('link')).toBeNull();
  });

  it('shows no banner for an active record', () => {
    render(<PolicyDetailTabs policy={policy} />);
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('PolicyDetailTabs tab URL state', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/');
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: () => ({ matches: false }),
    });
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    window.history.replaceState({}, '', '/');
  });

  it('activates the tab named by ?tab= on arrival', () => {
    window.history.replaceState({}, '', '/policies/record-1?tab=requirements');
    render(<PolicyDetailTabs policy={policy} />);
    expect(screen.getByRole('tab', { name: 'Key requirements' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Key requirements');
  });

  it('falls back to Overview for an unknown ?tab= value', () => {
    window.history.replaceState({}, '', '/policies/record-1?tab=somewhere-else');
    render(<PolicyDetailTabs policy={policy} />);
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  });

  it('writes the selected tab to the URL, omits the default and preserves unrelated parameters', () => {
    window.history.replaceState({}, '', '/policies/record-1?utm_source=share');
    render(<PolicyDetailTabs policy={policy} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Full text' }));
    expect(window.location.search).toBe('?utm_source=share&tab=content');
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(window.location.search).toBe('?utm_source=share');
  });

  it('re-syncs the active tab when Back/Forward changes the URL', () => {
    window.history.replaceState({}, '', '/policies/record-1?tab=clauses');
    render(<PolicyDetailTabs policy={policy} />);
    expect(screen.getByRole('tab', { name: 'Clauses & sections' })).toHaveAttribute('aria-selected', 'true');
    act(() => {
      window.history.pushState({}, '', '/policies/record-1?tab=content');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.getByRole('tab', { name: 'Full text' })).toHaveAttribute('aria-selected', 'true');
  });

  it('lets a #chunk- deep link override ?tab= and releases the hash when a tab is clicked', () => {
    window.history.replaceState({}, '', '/policies/record-1?tab=overview#chunk-section-1');
    render(<PolicyDetailTabs policy={policy} chunkBundle={clauseDeepLinkBundle} />);
    expect(screen.getByRole('tab', { name: /Clauses/ })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(window.location.search).toBe('');
    expect(window.location.hash).toBe('');
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('PolicyDetailTabs popover menus', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/');
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: () => ({ matches: false }),
    });
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    window.history.replaceState({}, '', '/');
  });

  it('closes the More menu when the click lands outside it', () => {
    render(<PolicyDetailTabs policy={policy} />);
    const more = screen.getByText('More').closest('details')!;
    more.open = true;
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(more.open).toBe(false);
  });

  it('keeps the More menu open when the click lands inside it', () => {
    render(<PolicyDetailTabs policy={policy} />);
    const more = screen.getByText('More').closest('details')!;
    more.open = true;
    fireEvent.click(within(more).getByText('Developer & RAG exports'));
    expect(more.open).toBe(true);
  });

  it('closes the Developer / RAG menu when the click lands outside it', () => {
    window.history.replaceState({}, '', '/policies/record-1?tab=clauses');
    render(<PolicyDetailTabs policy={policy} chunkBundle={clauseDeepLinkBundle} />);
    const developer = screen.getByText('Developer / RAG').closest('details')!;
    developer.open = true;
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(developer.open).toBe(false);
  });
});
