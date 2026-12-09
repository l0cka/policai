import { describe, expect, it } from 'vitest';
import { DEMO_PRESET_SLUGS, resolveDemoPreset, resolveDemoScope } from './demo-presets';
import { DEMO_FALLBACK_CATALOG } from './demo-workspace';

describe('demo-presets', () => {
  it('resolves all five canonical guide slugs and short aliases to themes present in the sample catalog', () => {
    const aliasPairs: Array<[string, string]> = [
      ['court', 'court-ai-rules'],
      ['privacy', 'privacy-adm-app-1-7'],
      ['financial', 'financial-services-ai'],
      ['government', 'government-ai-frameworks'],
      ['health', 'health-and-cyber-ai'],
    ];

    for (const slug of DEMO_PRESET_SLUGS) {
      const preset = resolveDemoPreset(slug);
      expect(preset?.slug).toBe(slug);
      const matchingPolicies = DEMO_FALLBACK_CATALOG.policies.filter((policy) =>
        policy.themes.includes(preset!.theme),
      );
      expect(matchingPolicies.length).toBeGreaterThan(0);
    }

    for (const [alias, expectedSlug] of aliasPairs) {
      expect(resolveDemoPreset(alias)?.slug).toBe(expectedSlug);
    }

    expect(resolveDemoPreset('unknown-preset')).toBeNull();
  });

  it('resolves preset and policy query parameters cleanly', () => {
    const presetScope = resolveDemoScope({ preset: 'court' }, DEMO_FALLBACK_CATALOG);
    expect(presetScope.preset?.slug).toBe('court-ai-rules');
    expect(presetScope.initialTheme).toBe('courts-tribunals');
    expect(presetScope.autoSwitchToTracker).toBe(true);

    const matchedPolicyScope = resolveDemoScope(
      { policy: 'federal-court-gpn-ai' },
      DEMO_FALLBACK_CATALOG,
    );
    expect(matchedPolicyScope.requestedPolicyId).toBe('federal-court-gpn-ai');
    expect(matchedPolicyScope.matchedPolicyTitle).toContain('GPN-AI');
    expect(matchedPolicyScope.initialSearch).toContain('GPN-AI');
    expect(matchedPolicyScope.autoSwitchToTracker).toBe(true);

    const externalPolicyScope = resolveDemoScope(
      { policy: 'some-other-policy-id' },
      DEMO_FALLBACK_CATALOG,
    );
    expect(externalPolicyScope.requestedPolicyId).toBe('some-other-policy-id');
    expect(externalPolicyScope.matchedPolicyTitle).toBeNull();
    expect(externalPolicyScope.autoSwitchToTracker).toBe(false);
  });
});
