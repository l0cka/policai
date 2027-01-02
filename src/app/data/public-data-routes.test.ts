/* @vitest-environment node */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getDevelopments,
  getPolicies,
  getTimelineEvents,
} = vi.hoisted(() => ({
  getDevelopments: vi.fn(),
  getPolicies: vi.fn(),
  getTimelineEvents: vi.fn(),
}));

vi.mock('@/lib/data-service', () => ({
  getDevelopments,
  getPolicies,
  getTimelineEvents,
}));

import { GET as getDevelopmentsJson } from './developments.json/route';
import {
  dynamic as policiesJsonDynamic,
  GET as getPoliciesJson,
  revalidate as policiesJsonRevalidate,
} from './policies.json/route';
import { GET as getTimelineJson } from './timeline.json/route';

describe('/data editorial JSON routes', () => {
  beforeEach(() => {
    getDevelopments.mockReset();
    getPolicies.mockReset();
    getTimelineEvents.mockReset();
  });

  it('publishes filtered JSON through hourly static revalidation', () => {
    expect(policiesJsonDynamic).toBe('force-static');
    expect(policiesJsonRevalidate).toBe(3600);
  });

  it('serves only the filtered public policy projection', async () => {
    const policies = [{ id: 'verified-public-policy' }];
    getPolicies.mockResolvedValue(policies);

    await expect((await getPoliciesJson()).json()).resolves.toEqual(policies);
    expect(getPolicies).toHaveBeenCalledOnce();
  });

  it('serves only the filtered public developments projection', async () => {
    const developments = [{ id: 'public-development' }];
    getDevelopments.mockResolvedValue(developments);

    await expect((await getDevelopmentsJson()).json()).resolves.toEqual(
      developments,
    );
    expect(getDevelopments).toHaveBeenCalledOnce();
  });

  it('serves only verified manual timeline records', async () => {
    const events = [{ id: 'verified-event' }];
    getTimelineEvents.mockResolvedValue(events);

    await expect((await getTimelineJson()).json()).resolves.toEqual(events);
    expect(getTimelineEvents).toHaveBeenCalledWith(undefined, {
      includeGenerated: false,
      scope: 'policy-register',
    });
  });
});
