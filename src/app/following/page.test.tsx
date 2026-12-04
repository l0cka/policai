import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FollowingList } from '@/components/follow-control';
import { getPolicies } from '@/lib/data-service';
import { FOLLOWS_STORAGE_KEY } from '@/lib/follows';
import { SITE_ATOM_FEEDS, SITE_SHARE_IMAGE } from '@/lib/site-seo';
import { buildPolicy } from '@/test/factories';
import FollowingPage, { metadata, revalidate } from './page';

vi.mock('@/lib/data-service', () => ({
  getPolicies: vi.fn(),
}));

type ElementWithProps = { type: unknown; props: Record<string, unknown> };

function followingRows(tree: Awaited<ReturnType<typeof FollowingPage>>): readonly Record<string, unknown>[] {
  const children = (tree as unknown as { props: { children: ElementWithProps[] } }).props.children;
  const list = children.find((child) => child.type === FollowingList) as ElementWithProps | undefined;
  return (list?.props.policies ?? []) as readonly Record<string, unknown>[];
}

describe('following page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getPolicies).mockResolvedValue([]);
    localStorage.clear();
  });

  it('describes the browser-only following page in metadata and keeps it unindexed', () => {
    expect(revalidate).toBe(3600);
    expect(metadata.title).toBe('Following');
    expect(metadata.description).toBe(
      'Australian AI policy records followed in this browser. Follows stay on this device and are not an account.',
    );
    expect(metadata.robots).toEqual({ index: false, follow: true });
    expect(metadata.alternates?.canonical).toBe('/following');
    expect(metadata.alternates?.types?.['application/atom+xml']).toEqual(SITE_ATOM_FEEDS);
    expect(metadata.openGraph).toMatchObject({
      type: 'website',
      locale: 'en_AU',
      url: 'https://policai.org/following',
      title: 'Following',
      description:
        'Australian AI policy records followed in this browser. Follows stay on this device and are not an account.',
      images: [SITE_SHARE_IMAGE],
    });
    expect(metadata.twitter).toMatchObject({
      card: 'summary_large_image',
      title: 'Following',
      description:
        'Australian AI policy records followed in this browser. Follows stay on this device and are not an account.',
      images: [SITE_SHARE_IMAGE],
    });
  });

  it('requests the register policies without arguments', async () => {
    await FollowingPage();

    expect(getPolicies).toHaveBeenCalledWith();
  });

  it('hands the browser slim follow rows without full text, summaries or verification evidence', async () => {
    vi.mocked(getPolicies).mockResolvedValue([
      buildPolicy({ id: 'policy-1', title: 'National AI Ethics Framework', themes: ['responsible-ai'] }),
      buildPolicy({
        id: 'policy-2',
        title: 'Victorian guidance',
        jurisdiction: 'vic',
        type: 'guideline',
        themes: ['privacy-data'],
      }),
    ]);

    const rows = followingRows(await FollowingPage());

    expect(rows).toEqual([
      {
        id: 'policy-1',
        title: 'National AI Ethics Framework',
        jurisdiction: 'federal',
        themes: ['responsible-ai'],
        type: 'framework',
      },
      {
        id: 'policy-2',
        title: 'Victorian guidance',
        jurisdiction: 'vic',
        themes: ['privacy-data'],
        type: 'guideline',
      },
    ]);
  });

  it('renders the empty following state when this browser follows nothing', async () => {
    render(await FollowingPage());

    expect(screen.getByRole('status')).toHaveTextContent('Nothing followed in this browser yet.');
  });

  it('renders a followed record from the projected row fields', async () => {
    localStorage.setItem(FOLLOWS_STORAGE_KEY, JSON.stringify([{ kind: 'policy', id: 'policy-1' }]));
    vi.mocked(getPolicies).mockResolvedValue([
      buildPolicy({ id: 'policy-1', title: 'National AI Ethics Framework' }),
    ]);

    render(await FollowingPage());

    expect(screen.getByRole('link', { name: 'National AI Ethics Framework' })).toHaveAttribute(
      'href',
      '/policies/policy-1',
    );
    expect(screen.getByRole('heading', { name: /followed records/i })).toHaveTextContent('1');
    expect(screen.getByRole('listitem')).toHaveTextContent('Federal · Framework');
    expect(screen.getByRole('listitem')).toHaveTextContent('This record');
  });
});