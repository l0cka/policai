import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  OBLIGATION_DOMAINS,
  OBLIGATION_MODALITIES,
  type InstrumentObligation,
} from '@/lib/obligations';
import { sourceUrlsEqual } from '@/lib/source-url';
import { validateObligations } from '@/lib/validate/obligations';
import { COURT_REQUIREMENT_STATUSES, type Policy } from '@/types';

interface ChunksManifestEntry {
  policyId: string;
  sourceContentHash: string;
}

interface ChunksManifest {
  entries: ChunksManifestEntry[];
}

const DATA_DIR = path.join(process.cwd(), 'data');
const SHA256_RE = /^[a-f0-9]{64}$/;

const obligations = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'obligations.json'), 'utf8'),
) as InstrumentObligation[];

const policies = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'policies.json'), 'utf8'),
) as Policy[];

const manifest = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'chunks-manifest.json'), 'utf8'),
) as ChunksManifest;

const policyById = new Map(policies.map((policy) => [policy.id, policy]));
const manifestByPolicyId = new Map(
  manifest.entries.map((entry) => [entry.policyId, entry]),
);

describe('data/obligations.json corpus integrity', () => {
  it('contains unique obligation IDs across all primary-sourced records', () => {
    expect(obligations.length).toBeGreaterThanOrEqual(34);
    const ids = obligations.map((obligation) => obligation.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('references existing policies and matches manifest SHA-256 content hashes when present', () => {
    for (const obligation of obligations) {
      const policy = policyById.get(obligation.policyId);
      expect(policy, `${obligation.id}: missing policy ${obligation.policyId}`).toBeDefined();

      expect(obligation.source.contentHash, `${obligation.id}: invalid SHA-256`).toMatch(SHA256_RE);

      const manifestEntry = manifestByPolicyId.get(obligation.policyId);
      if (manifestEntry) {
        expect(
          obligation.source.contentHash,
          `${obligation.id}: contentHash does not match chunks-manifest.json`,
        ).toBe(manifestEntry.sourceContentHash);
      }

      if (policy) {
        const knownUrls = [
          policy.sourceUrl,
          policy.verification?.source?.url,
          policy.verification?.source?.finalUrl,
        ].filter((value): value is string => Boolean(value));
        expect(
          knownUrls.some((url) => sourceUrlsEqual(url, obligation.source.url)),
          `${obligation.id}: source.url does not match policy ${obligation.policyId}`,
        ).toBe(true);
      }
    }
  });

  it('requires non-empty verbatim quotes, locators, and valid domain, modality, and status values', () => {
    const validDomains = new Set<string>(OBLIGATION_DOMAINS);
    const validModalities = new Set<string>(OBLIGATION_MODALITIES);
    const validStatuses = new Set<string>(COURT_REQUIREMENT_STATUSES);

    for (const obligation of obligations) {
      expect(validDomains.has(obligation.domain), `${obligation.id}: invalid domain`).toBe(true);
      expect(validModalities.has(obligation.modality), `${obligation.id}: invalid modality`).toBe(true);
      expect(
        validStatuses.has(obligation.verification.status),
        `${obligation.id}: invalid verification status`,
      ).toBe(true);
      expect(obligation.source.locator.trim().length, `${obligation.id}: empty locator`).toBeGreaterThan(0);
      expect(obligation.source.quote.trim().length, `${obligation.id}: empty quote`).toBeGreaterThan(0);
    }
  });

  it('passes validateObligations with zero errors and spans non-court domains', () => {
    const report = validateObligations(obligations, policies);
    expect(report.errors).toEqual([]);

    const domains = new Set(obligations.map((obligation) => obligation.domain));
    expect(domains.has('privacy')).toBe(true);
    expect(domains.has('safety')).toBe(true);
    expect(domains.has('sector')).toBe(true);
    expect(domains.has('government')).toBe(true);
  });
});
