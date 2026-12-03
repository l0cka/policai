import { describe, expect, it } from 'vitest';
import {
  extractStructuredDocxXml,
  extractStructuredHtml,
  extractStructuredMarkdown,
  extractStructuredPdfPages,
} from './structured-extract';

describe('structured extraction', () => {
  it('extracts heading hierarchy, anchors, lists, and tables while stripping chrome from HTML', () => {
    const html = `<!doctype html>
      <html>
        <head><title>NSW AI Assessment Framework</title></head>
        <body>
          <header><nav><a href="/">Home</a></nav></header>
          <main>
            <h1>NSW AI Assessment Framework</h1>
            <h2 id="scope">1. Scope and Application</h2>
            <p>All NSW Government agencies must apply the framework before deployment.</p>
            <ul>
              <li>Identify high-risk automated decisions.</li>
              <li>Document human oversight controls.</li>
            </ul>
            <table>
              <tr><th>Tier</th><th>Requirement</th></tr>
              <tr><td>High</td><td>Independent assurance review</td></tr>
            </table>
          </main>
          <footer>Copyright NSW</footer>
        </body>
      </html>`;

    const doc = extractStructuredHtml(html, 'Fallback');
    expect(doc.format).toBe('html');
    expect(doc.title).toBe('NSW AI Assessment Framework');
    expect(doc.blocks.some((b) => b.text.includes('Copyright NSW'))).toBe(false);
    expect(doc.blocks[1]).toMatchObject({
      kind: 'heading',
      level: 2,
      text: '1. Scope and Application',
      anchorId: 'scope',
    });
    expect(doc.blocks.filter((b) => b.kind === 'list_item')).toHaveLength(2);
    expect(doc.blocks.find((b) => b.kind === 'table')?.text).toContain(
      'High | Independent assurance review',
    );
  });

  it('extracts Markdown headings, blockquotes, lists, and paragraphs', () => {
    const md = `# Privacy Act APP 1.7\n\n## Automated decisions\n\n> An APP entity must include automated decision information.\n\n- Disclose kinds of personal information used.\n- Disclose kinds of decisions made.\n`;
    const doc = extractStructuredMarkdown(md, 'Fallback');
    expect(doc.title).toBe('Privacy Act APP 1.7');
    expect(doc.blocks.map((b) => b.kind)).toEqual([
      'heading',
      'heading',
      'blockquote',
      'list_item',
      'list_item',
    ]);
  });

  it('extracts DOCX Heading styles and numbered lists from word/document.xml', () => {
    const xml = `<w:document><w:body>
      <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Practice Note SC Gen 23</w:t></w:r></w:p>
      <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Affidavits</w:t></w:r></w:p>
      <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>Generative AI must not be used to generate affidavit content.</w:t></w:r></w:p>
    </w:body></w:document>`;
    const doc = extractStructuredDocxXml(xml, 'Fallback');
    expect(doc.title).toBe('Practice Note SC Gen 23');
    expect(doc.blocks).toEqual([
      { kind: 'heading', level: 1, text: 'Practice Note SC Gen 23' },
      { kind: 'heading', level: 2, text: 'Affidavits' },
      {
        kind: 'list_item',
        text: 'Generative AI must not be used to generate affidavit content.',
      },
    ]);
  });

  it('detects PDF headings by font size and legal heading pattern while retaining page numbers', () => {
    const doc = extractStructuredPdfPages(
      [
        {
          page: 1,
          lines: [
            { text: 'PART 1 — COMMENCEMENT', fontSize: 16 },
            { text: '1. This Practice Note commences on 3 February 2025.', fontSize: 11 },
            { text: 'Page 1 of 4', fontSize: 9 },
          ],
        },
        {
          page: 2,
          lines: [
            { text: '2. Confidentiality', fontSize: 13.5 },
            { text: 'Practitioners must not enter suppression order material into public tools.', fontSize: 11 },
          ],
        },
      ],
      'Fallback',
    );
    expect(doc.blocks.some((b) => b.text === 'Page 1 of 4')).toBe(false);
    expect(doc.blocks[0]).toMatchObject({
      kind: 'heading',
      level: 1,
      page: 1,
      text: 'PART 1 — COMMENCEMENT',
    });
    expect(doc.blocks[2]).toMatchObject({
      kind: 'heading',
      level: 2,
      page: 2,
      text: '2. Confidentiality',
    });
  });
});
