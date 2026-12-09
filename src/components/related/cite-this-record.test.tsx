import { fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CiteThisRecord } from './cite-this-record';

const citation = 'Privacy and Other Legislation Amendment Act 2024 (Cth)';
const permalink =
  'Privacy and Other Legislation Amendment Act 2024 <https://policai.org/policies/sample> (as recorded by Policai, verified 7 November 2026)';
const markdown =
  '[Privacy and Other Legislation Amendment Act 2024](https://policai.org/policies/sample) (verified 7 November 2026)';
const bibtex = [
  '@misc{policai_sample,',
  '  author = {Office of the Australian Information Commissioner},',
  '  title = {Privacy and Other Legislation Amendment Act 2024},',
  '  year = {2024},',
  '  note = {Policai record: https://policai.org/policies/sample}',
  '}',
].join('\n');

const record = { citation, permalink, markdown, bibtex };

function stubClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  return writeText;
}

describe('CiteThisRecord', () => {
  it('renders every line and the check-the-source label as server HTML', () => {
    const container = document.createElement('div');
    container.innerHTML = renderToStaticMarkup(<CiteThisRecord {...record} />);
    expect(container.querySelector('h2')?.textContent).toBe('Cite this record');
    expect(container.textContent).toContain('Suggested citation. Check it against the source.');
    expect(container.querySelector('#cite-source')?.textContent).toBe(citation);
    expect(container.querySelector('#cite-policai')?.textContent).toBe(permalink);
    expect(container.querySelector('#cite-markdown')?.textContent).toBe(markdown);
    expect(container.querySelector('pre')?.textContent).toBe(bibtex);
  });

  it('keeps the BibTeX entry collapsed behind its own summary', () => {
    const container = document.createElement('div');
    container.innerHTML = renderToStaticMarkup(<CiteThisRecord {...record} />);
    const details = container.querySelector('details');
    expect(details?.hasAttribute('open')).toBe(false);
    expect(details?.querySelector('summary')?.textContent).toBe('BibTeX');
  });

  it('copies each line with its own button', async () => {
    const writeText = stubClipboard();
    render(<CiteThisRecord {...record} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy the suggested citation' }));
    expect(writeText).toHaveBeenLastCalledWith(citation);
    expect(await screen.findByText('Copied')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Copy the Policai record link' }));
    expect(writeText).toHaveBeenLastCalledWith(permalink);
    vi.unstubAllGlobals();
  });

  it('copies the Markdown link', () => {
    const writeText = stubClipboard();
    render(<CiteThisRecord {...record} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy the Markdown link' }));
    expect(writeText).toHaveBeenCalledWith(markdown);
    vi.unstubAllGlobals();
  });

  it('copies the BibTeX entry', () => {
    const writeText = stubClipboard();
    render(<CiteThisRecord {...record} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy the BibTeX entry' }));
    expect(writeText).toHaveBeenCalledWith(bibtex);
    vi.unstubAllGlobals();
  });
});