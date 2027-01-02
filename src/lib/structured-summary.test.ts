import { describe, expect, it } from 'vitest';
import { parseStructuredSummary } from './structured-summary';

describe('parseStructuredSummary', () => {
  it('reads sections, labels and pinpoints', () => {
    expect(
      parseStructuredSummary(
        '## What it requires\n- **Disclose use.** Say where and how. [para 4.11]\n- Check output.\n\n## Limits\n- **Public tools only.** Enterprise tools are separate.',
      ),
    ).toEqual([
      {
        heading: 'What it requires',
        items: [
          { label: 'Disclose use.', text: 'Say where and how.', pinpoint: 'para 4.11' },
          { label: null, text: 'Check output.', pinpoint: null },
        ],
      },
      {
        heading: 'Limits',
        items: [{ label: 'Public tools only.', text: 'Enterprise tools are separate.', pinpoint: null }],
      },
    ]);
  });

  it.each([
    ['prose', 'This policy applies to agencies.'],
    ['empty content', ''],
    ['an item before any heading', '- **Label.** Text.'],
    ['a section with no items', '## What it requires'],
    ['prose inside a section', '## What it requires\nAgencies must act.'],
  ])('leaves %s to the prose view', (_name, content) => {
    expect(parseStructuredSummary(content)).toBeNull();
  });
});
