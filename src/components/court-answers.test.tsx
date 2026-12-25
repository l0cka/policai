import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveCourtAnswers, toComparisonRow, type CourtAnswersRecord } from '@/lib/court-answers';
import { getPublicCourtRequirements, toShownRequirement } from '@/lib/court-requirements';
import { getPolicies } from '@/lib/data-service';
import { CourtAnswersComparison } from './court-answers-comparison';
import { CourtAnswersPanel } from './court-answers-panel';

/** The published file as it reads once every entry is reviewed. */
async function getCourtAnswers() {
  const records = JSON.parse(readFileSync('data/court-answers.json', 'utf8')) as CourtAnswersRecord[];
  return resolveCourtAnswers(
    records.map((record) => ({
      ...record,
      review: {
        status: 'reviewed',
        draftedBy: 'Claude (agent)',
        draftedAt: '2026-12-26',
        reviewedBy: 'Editor',
        reviewedAt: '2026-12-26',
      },
    })),
    await getPolicies({ type: 'practice_note' }),
    await getPublicCourtRequirements(),
  );
}

const answersFor = async (policyId: string) =>
  (await getCourtAnswers()).find((answers) => answers.policyId === policyId)!;

beforeEach(() => window.history.replaceState({}, '', '/courts'));
afterEach(() => vi.unstubAllGlobals());

/** jsdom does not fire toggle when a summary is clicked. */
function open(details: HTMLElement) {
  (details as HTMLDetailsElement).open = true;
  fireEvent(details, new Event('toggle'));
}

describe('CourtAnswersPanel', () => {
  it('answers the four questions, each with its wording and pinpoint', async () => {
    render(
      <CourtAnswersPanel
        answers={await answersFor('vic-vcat-pnvcat-11-genai')}
        citation="PNVCAT 11 <https://policai.org/policies/vic-vcat-pnvcat-11-genai>"
      />,
    );
    expect(screen.getByText('Parties should, and expert report authors must')).toBeInTheDocument();
    expect(screen.getByText(/they should disclose this use to other parties/)).toBeInTheDocument();
    expect(screen.getByText(/^paragraph 16 ·/)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Compare courts on this', hidden: true })).toHaveLength(4);
  });

  it('says when a court follows another court', async () => {
    render(
      <CourtAnswersPanel answers={await answersFor('nsw-local-court-practice-note-genai')} citation="c" />,
    );
    expect(screen.getByText(/This court follows the Supreme Court of New South Wales/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /SC Gen 23/ })).toHaveAttribute(
      'href',
      '/policies/nsw-supreme-court-sc-gen-23',
    );
  });

  it('says so when the register settles nothing, and links what does', async () => {
    render(
      <CourtAnswersPanel answers={await answersFor('qld-supreme-court-ai-practice-direction')} citation="c" />,
    );
    expect(screen.getAllByText(/not a statement that no rule applies/)).toHaveLength(3);
    expect(screen.getByRole('link', { name: /Expert Evidence in Criminal Proceedings/ })).toBeInTheDocument();
  });
});

describe('CourtAnswersComparison', () => {
  const renderRows = async () => {
    const [answers, requirements] = await Promise.all([getCourtAnswers(), getPublicCourtRequirements()]);
    const fetchMock = vi.fn(async () =>
      Response.json({ requirements: requirements.map(toShownRequirement) }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const rows = answers.map(toComparisonRow);
    render(<CourtAnswersComparison rows={rows} />);
    return { rows, fetchMock };
  };

  it('lists every court once under each question', async () => {
    const { rows } = await renderRows();
    const panels = screen.getAllByRole('tabpanel', { hidden: true });
    expect(panels).toHaveLength(4);
    for (const panel of panels) {
      expect(within(panel).getAllByText('All four answers for this court')).toHaveLength(rows.length);
    }
  });

  it('keeps the chosen question in the URL', async () => {
    await renderRows();
    fireEvent.click(screen.getByRole('tab', { name: 'Who has to check the output?' }));
    expect(window.location.search).toBe('?ask=check');
    expect(screen.getByRole('tab', { name: 'Who has to check the output?' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('loads the court’s words only when a row opens', async () => {
    const { fetchMock } = await renderRows();
    expect(fetchMock).not.toHaveBeenCalled();
    const panel = screen.getByRole('tabpanel');
    open(within(panel).getByText('VCAT').closest('details')!);
    expect(await within(panel).findByText(/they should disclose this use to other parties/)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('offers a link to the court that is picked, without navigating on change', async () => {
    await renderRows();
    fireEvent.change(screen.getByRole('combobox', { name: 'Go to a court or tribunal' }), {
      target: { value: 'vic-vcat-pnvcat-11-genai' },
    });
    expect(screen.getByRole('link', { name: 'See its answers' })).toHaveAttribute(
      'href',
      '/policies/vic-vcat-pnvcat-11-genai#answers',
    );
  });
});
