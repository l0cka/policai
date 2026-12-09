import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FOLLOWS_STORAGE_KEY, type Follow } from '@/lib/follows';
import { FollowingFeeds, FollowingList, type FollowingPolicy } from './follow-control';

const clickedAnchors: HTMLAnchorElement[] = [];
let capturedBlob: Blob | null = null;
const createObjectURL = vi.fn((blob: Blob) => {
  capturedBlob = blob;
  return 'blob:policai-following.opml';
});
const revokeObjectURL = vi.fn();

Object.defineProperty(URL, 'createObjectURL', {
  value: createObjectURL,
  configurable: true,
  writable: true,
});
Object.defineProperty(URL, 'revokeObjectURL', {
  value: revokeObjectURL,
  configurable: true,
  writable: true,
});
vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
  this: HTMLAnchorElement,
) {
  clickedAnchors.push(this);
});

const POLICIES: FollowingPolicy[] = [
  { id: 'vic-record', title: 'Victorian guidance', jurisdiction: 'vic', themes: ['privacy-data'], type: 'guideline' },
];

function renderWithFollows(follows: Follow[]) {
  localStorage.setItem(FOLLOWS_STORAGE_KEY, JSON.stringify(follows));
  render(
    <>
      <FollowingFeeds />
      <FollowingList policies={POLICIES} />
    </>,
  );
}

beforeEach(() => {
  clickedAnchors.length = 0;
  capturedBlob = null;
});

afterEach(() => {
  localStorage.clear();
});

describe('FollowingFeeds', () => {
  it('links an Atom and a JSON feed for each followed jurisdiction and theme', () => {
    renderWithFollows([
      { kind: 'policy', id: 'vic-record' },
      { kind: 'jurisdiction', id: 'vic' },
      { kind: 'theme', id: 'privacy-data' },
    ]);

    const section = screen.getByRole('region', { name: 'Feeds for what you follow' });
    expect(
      within(section)
        .getAllByRole('link')
        .map((link) => [link.getAttribute('aria-label'), link.getAttribute('href')]),
    ).toEqual([
      ['Victoria developments, Atom feed', '/feeds/jurisdiction/vic/feed.xml'],
      ['Victoria developments, JSON feed', '/feeds/jurisdiction/vic/feed.json'],
      ['Privacy and data records, Atom feed', '/feeds/theme/privacy-data/feed.xml'],
      ['Privacy and data records, JSON feed', '/feeds/theme/privacy-data/feed.json'],
    ]);
  });

  it('still offers the feed when a followed jurisdiction has no public record yet', () => {
    renderWithFollows([{ kind: 'jurisdiction', id: 'nt' }]);

    expect(screen.getByRole('status')).toHaveTextContent('No public records match');
    expect(screen.getByRole('link', { name: 'Northern Territory developments, Atom feed' })).toHaveAttribute(
      'href',
      '/feeds/jurisdiction/nt/feed.xml',
    );
  });

  it('offers no feed section when only single records are followed', () => {
    renderWithFollows([{ kind: 'policy', id: 'vic-record' }]);

    expect(screen.getByRole('link', { name: 'Victorian guidance' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Export followed records to Audit Pack' })).toHaveAttribute(
      'href',
      'https://audit.policai.org/pack?policies=vic-record',
    );
    expect(screen.queryByRole('region', { name: 'Feeds for what you follow' })).toBeNull();
  });

  it('offers two ways to start when nothing is followed', () => {
    renderWithFollows([]);

    expect(screen.getByRole('status')).toHaveTextContent('Nothing followed in this browser yet.');
    expect(screen.getByRole('link', { name: 'Browse the register' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Follow a jurisdiction' })).toHaveAttribute(
      'href',
      '/?jurisdiction=federal',
    );
  });

  it('hides the OPML download while fewer than two feeds are followed', () => {
    renderWithFollows([{ kind: 'jurisdiction', id: 'nt' }]);

    expect(screen.queryByRole('button', { name: 'Download OPML' })).toBeNull();
  });

  it('downloads every followed feed as one OPML file when two or more are followed', async () => {
    renderWithFollows([
      { kind: 'jurisdiction', id: 'vic' },
      { kind: 'theme', id: 'privacy-data' },
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Download OPML' }));

    expect(clickedAnchors).toHaveLength(1);
    const [anchor] = clickedAnchors;
    expect(anchor?.download).toBe('policai-following.opml');
    expect(anchor?.href).toContain('blob:');
    expect(capturedBlob?.type).toBe('application/xml;charset=utf-8');
    const xml = await capturedBlob?.text();
    expect(xml).toContain('<opml version="2.0">');
    expect(xml).toContain(`${window.location.origin}/feeds/jurisdiction/vic/feed.xml`);
    expect(xml).toContain(`${window.location.origin}/feeds/theme/privacy-data/feed.xml`);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:policai-following.opml');
  });
});
