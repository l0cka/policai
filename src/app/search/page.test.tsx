import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getPolicies } from '@/lib/data-service';
import { getChunksManifest } from '@/lib/chunks/store';
import type { ChunkManifestEntry, ChunksManifest } from '@/lib/chunks/types';
import { SITE_SHARE_IMAGE } from '@/lib/site-seo';
import { buildPolicy } from '@/test/factories';
import ClauseSearchPage, { metadata } from './page';

vi.mock('@/lib/data-service', () => ({ getPolicies: vi.fn() }));
vi.mock('@/lib/chunks/store', () => ({ getChunksManifest: vi.fn() }));

function buildManifestEntry(policyId: string): ChunkManifestEntry {
  return {
    policyId,
    sourceContentHash: 'a'.repeat(64),
    reproductionTier: 'verbatim_full',
    licenceLabel: 'CC BY 4.0',
    chunkCount: 12,
    generatedAt: '2026-12-03T00:00:00.000Z',
    outline: [],
  };
}

function buildManifest(...policyIds: string[]): ChunksManifest {
  return {
    schemaVersion: 1,
    generatedAt: '2026-12-03T00:00:00.000Z',
    embeddingModel: 'fixture-model',
    embeddingDimensions: 1024,
    entries: policyIds.map(buildManifestEntry),
  };
}

describe('clause search page', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/search');
    vi.mocked(getPolicies).mockResolvedValue([]);
    vi.mocked(getChunksManifest).mockResolvedValue(buildManifest());
  });

  it('counts deep chunks only for public register records', async () => {
    vi.mocked(getPolicies).mockResolvedValue([
      buildPolicy({ id: 'policy-1' }),
      buildPolicy({ id: 'policy-2', title: 'Second framework' }),
    ]);
    vi.mocked(getChunksManifest).mockResolvedValue(buildManifest('policy-1', 'superseded-policy'));

    render(await ClauseSearchPage());

    expect(
      screen.getByText('2 public register instruments searchable at clause level (1 with deep full-document chunks).'),
    ).toBeInTheDocument();
  });

  it('omits the deep-chunk note when no public record has chunks', async () => {
    vi.mocked(getPolicies).mockResolvedValue([buildPolicy()]);

    render(await ClauseSearchPage());

    expect(screen.getByText('1 public register instruments searchable at clause level.')).toBeInTheDocument();
  });

  it('describes the page in metadata with a canonical path and share card', () => {
    expect(metadata.title).toBe('Clause search');
    expect(metadata.alternates?.canonical).toBe('/search');
    expect(metadata.openGraph).toMatchObject({
      url: 'https://policai.org/search',
      title: 'Clause search',
      images: [SITE_SHARE_IMAGE],
    });
    expect(metadata.twitter).toMatchObject({
      card: 'summary_large_image',
      title: 'Clause search',
      images: [SITE_SHARE_IMAGE],
    });
  });
});