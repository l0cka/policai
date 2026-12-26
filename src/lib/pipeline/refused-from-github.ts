import type { ManualDecision } from './sources';

/**
 * The 25 sources that answered Argus but refused the collector when it ran
 * from GitHub under the declared identity. A refusal is respected, not read
 * from another address, so a person checks them. A source goes back to
 * `automatic` when its publisher agrees, or if collection returns to Argus.
 */
export const REFUSED_FROM_GITHUB: ManualDecision = {
  mode: 'manual',
  because: 'identity_refused',
  decision: 'manual',
  since: '2026-12-26',
  decidedBy: 'Daniel',
  evidence:
    'HTTP 403 to the declared Policai identity from a GitHub-hosted runner (test read of all 207 automatic sources, 2026-12-25, Actions runs 51825754441 and 51826594281). The last check from Argus, on 2026-12-19 or 2026-12-24, succeeded. Decided 2026-12-26, when collection moved to GitHub: tracked by hand.',
};
