/**
 * The register's editorial summary format, kept in a policy's `content`:
 *
 *   ## What it requires
 *   - **Short label.** One plain sentence or two. [para 4.10]
 *
 * Returns null for content in any other shape, which still renders as prose.
 * The rules for writing one are under "Summary policy" in docs/trust-model.md.
 */
export interface StructuredSummaryItem {
  label: string | null;
  text: string;
  pinpoint: string | null;
}

export interface StructuredSummarySection {
  heading: string;
  items: StructuredSummaryItem[];
}

const ITEM = /^- (?:\*\*(.+?)\*\* )?(.+?)(?: \[([^\][]+)\])?$/;

export function parseStructuredSummary(content: string | undefined): StructuredSummarySection[] | null {
  const sections: StructuredSummarySection[] = [];
  for (const raw of (content ?? '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('## ')) {
      sections.push({ heading: line.slice(3).trim(), items: [] });
      continue;
    }
    const item = ITEM.exec(line);
    const section = sections.at(-1);
    if (!item || !section) return null;
    section.items.push({ label: item[1] ?? null, text: item[2], pinpoint: item[3] ?? null });
  }
  return sections.length > 0 && sections.every((section) => section.items.length > 0) ? sections : null;
}
