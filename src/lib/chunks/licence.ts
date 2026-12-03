import { hostOf } from '@/lib/pipeline/host';
import {
  creativeCommonsTerms,
  reuseForUrl,
  reuseLabel,
  type SiteReuse,
} from '@/lib/watch-coverage/site-reuse';
import type {
  ChunkReuseOverride,
  PolicyChunk,
  PolicyChunkBundle,
  ReproductionTier,
} from './types';

export const MAX_PINPOINT_EXCERPT_CHARS = 300;

export const ALLOWED_VERBATIM_CC_LICENCES = new Set<string>([
  'CC-BY-4.0',
  'CC-BY-3.0-AU',
  'CC-BY-4.0-AU',
  'CC-BY-3.0',
]);

export interface ResolvedReproductionPolicy {
  tier: ReproductionTier;
  licenceLabel: string;
  licenceUrl?: string;
  reason: string;
}

export function resolveChunkReproductionTier(input: {
  policyId: string;
  sourceUrl: string;
  siteReuse: readonly SiteReuse[];
  overrides?: readonly ChunkReuseOverride[];
}): ResolvedReproductionPolicy {
  const overrides = input.overrides ?? [];
  const host = URL.canParse(input.sourceUrl)
    ? hostOf(new URL(input.sourceUrl))
    : undefined;

  const byPolicy = overrides.find(
    (entry) => entry.match.policyId === input.policyId,
  );
  if (byPolicy) {
    return {
      tier: byPolicy.allowVerbatim ? 'verbatim_full' : 'pinpoint_excerpt',
      licenceLabel: byPolicy.licenceLabel,
      licenceUrl: byPolicy.licenceUrl,
      reason: `policy_override:${byPolicy.rationale}`,
    };
  }

  if (host) {
    const byHost = overrides.find(
      (entry) => !entry.match.policyId && entry.match.host === host,
    );
    if (byHost) {
      return {
        tier: byHost.allowVerbatim ? 'verbatim_full' : 'pinpoint_excerpt',
        licenceLabel: byHost.licenceLabel,
        licenceUrl: byHost.licenceUrl,
        reason: `host_override:${byHost.rationale}`,
      };
    }
  }

  const reuse = reuseForUrl(input.siteReuse, input.sourceUrl);
  if (!reuse) {
    return {
      tier: 'pinpoint_excerpt',
      licenceLabel: 'Source reuse terms unmapped',
      reason: 'unmapped_host',
    };
  }

  if (reuse.status !== 'stated') {
    return {
      tier: 'pinpoint_excerpt',
      licenceLabel: reuseLabel(reuse),
      reason: `site_reuse_${reuse.status}`,
    };
  }

  if (
    reuse.terms.kind === 'creative_commons' &&
    ALLOWED_VERBATIM_CC_LICENCES.has(reuse.terms.licence)
  ) {
    const cc = creativeCommonsTerms(reuse.terms.licence);
    return {
      tier: 'verbatim_full',
      licenceLabel: cc?.label ?? reuse.terms.licence,
      licenceUrl: cc?.url ?? reuse.termsUrl,
      reason: `creative_commons:${reuse.terms.licence}`,
    };
  }

  return {
    tier: 'pinpoint_excerpt',
    licenceLabel: reuseLabel(reuse),
    licenceUrl: reuse.termsUrl,
    reason:
      reuse.terms.kind === 'creative_commons'
        ? `restricted_cc:${reuse.terms.licence}`
        : `restricted_${reuse.terms.kind}`,
  };
}

export function boundPinpointExcerpt(
  text: string,
  maxChars: number = MAX_PINPOINT_EXCERPT_CHARS,
): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  const slice = normalized.slice(0, Math.max(1, maxChars - 1));
  const lastSpace = slice.lastIndexOf(' ');
  const cutoff = lastSpace >= Math.floor(maxChars * 0.6) ? lastSpace : slice.length;
  return `${slice.slice(0, cutoff).trimEnd()}…`;
}

export function sanitizeChunkForPublic(
  chunk: PolicyChunk,
  tier: ReproductionTier = chunk.reproductionTier,
): PolicyChunk {
  const excerpt = boundPinpointExcerpt(
    chunk.excerpt || chunk.text || '',
    MAX_PINPOINT_EXCERPT_CHARS,
  );
  if (tier === 'pinpoint_excerpt') {
    const rest = { ...chunk };
    delete rest.text;
    return {
      ...rest,
      reproductionTier: 'pinpoint_excerpt',
      excerpt,
    };
  }
  return {
    ...chunk,
    reproductionTier: 'verbatim_full',
    excerpt,
  };
}

export function sanitizeBundleForPublic(
  bundle: PolicyChunkBundle,
): PolicyChunkBundle {
  return {
    ...bundle,
    chunks: bundle.chunks.map((chunk) =>
      sanitizeChunkForPublic(chunk, bundle.reproductionTier),
    ),
  };
}
