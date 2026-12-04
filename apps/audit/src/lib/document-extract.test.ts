import { deflateRawSync, deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  MAX_PDF_DOCUMENT_BYTES,
  MAX_REVIEW_DOCUMENT_BYTES,
  detectDocumentFormat,
  detectUploadedDocumentFormat,
  extractDocumentFromBytes,
  extractDocumentFromText,
  extractDocxBytes,
  extractDocxXmlText,
  extractUploadedDocument,
  sha256Hex,
  splitIntoParagraphs,
} from './document-extract';
import { ValidationError } from './errors';

interface ZipEntryInput {
  name: string;
  data: Uint8Array;
  method: 0 | 8;
  declaredUncompressedSize?: number;
}

function buildZipArchive(
  entries: ZipEntryInput[],
  options?: { omitCentralDirectory?: boolean },
): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const compressed =
      entry.method === 8 ? new Uint8Array(deflateRawSync(entry.data)) : entry.data;
    const uncompressedSize = entry.declaredUncompressedSize ?? entry.data.byteLength;

    const localHeader = new Uint8Array(30 + nameBytes.byteLength);
    const localView = new DataView(localHeader.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0, true);
    localView.setUint16(8, entry.method, true);
    localView.setUint32(18, compressed.byteLength, true);
    localView.setUint32(22, uncompressedSize, true);
    localView.setUint16(26, nameBytes.byteLength, true);
    localView.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.byteLength);
    const centralView = new DataView(centralHeader.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0, true);
    centralView.setUint16(10, entry.method, true);
    centralView.setUint32(20, compressed.byteLength, true);
    centralView.setUint32(24, uncompressedSize, true);
    centralView.setUint16(28, nameBytes.byteLength, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, compressed);
    centralParts.push(centralHeader);
    offset += localHeader.byteLength + compressed.byteLength;
  }

  const parts: Uint8Array[] = [...localParts];
  if (!options?.omitCentralDirectory) {
    const centralSize = centralParts.reduce((sum, part) => sum + part.byteLength, 0);
    const eocd = new Uint8Array(22);
    const eocdView = new DataView(eocd.buffer);
    eocdView.setUint32(0, 0x06054b50, true);
    eocdView.setUint16(8, entries.length, true);
    eocdView.setUint16(10, entries.length, true);
    eocdView.setUint32(12, centralSize, true);
    eocdView.setUint32(16, offset, true);
    eocdView.setUint16(20, 0, true);
    parts.push(...centralParts, eocd);
  }

  const totalLength = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const archive = new Uint8Array(totalLength);
  let cursor = 0;
  for (const part of parts) {
    archive.set(part, cursor);
    cursor += part.byteLength;
  }
  return archive;
}

describe('document-extract', () => {
  it('detects supported formats and rejects unsupported file types', () => {
    expect(detectDocumentFormat('ai-policy.txt')).toBe('txt');
    expect(detectDocumentFormat('AI-POLICY.MD')).toBe('md');
    expect(detectDocumentFormat('draft.markdown')).toBe('md');
    expect(detectDocumentFormat('Vendor-DPIA.docx')).toBe('docx');
    expect(
      detectDocumentFormat(
        'upload',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ),
    ).toBe('docx');
    expect(() => detectDocumentFormat('brief.pdf', 'application/pdf')).toThrow(
      ValidationError,
    );
  });

  it('extracts text and markdown with numbered paragraphs, exact offsets, and deterministic SHA-256 hash', async () => {
    const raw =
      '# Internal AI Policy\r\n\r\nStaff must not upload confidential client data to public AI tools.\r\n\r\nAll court filings require human review.\r\n';
    const doc = await extractDocumentFromText({
      documentName: 'internal-ai-policy.md',
      text: raw,
      sourceFormat: 'md',
    });

    expect(doc.documentName).toBe('internal-ai-policy.md');
    expect(doc.sourceFormat).toBe('md');
    expect(doc.documentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(doc.paragraphs).toHaveLength(3);
    expect(doc.paragraphs[0].paragraphNumber).toBe(1);
    expect(doc.paragraphs[1].paragraphNumber).toBe(2);
    expect(doc.paragraphs[2].paragraphNumber).toBe(3);

    for (const para of doc.paragraphs) {
      expect(doc.text.slice(para.startOffset, para.endOffset)).toBe(para.text);
    }

    const bytes = new TextEncoder().encode(raw);
    const fromBytes = await extractDocumentFromBytes({
      fileName: 'internal-ai-policy.md',
      bytes,
    });
    expect(fromBytes.documentHash).toBe(doc.documentHash);
    expect(fromBytes.documentHash).toBe(await sha256Hex(bytes));
    expect(fromBytes.paragraphs).toEqual(doc.paragraphs);
  });

  it('extracts OOXML paragraphs, decodes entities, handles breaks and skips deleted text', () => {
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>',
      '<w:p><w:r><w:t>Section 1 &amp; Scope</w:t><w:tab/><w:t>R&amp;D&#8212;Draft</w:t></w:r></w:p>',
      '<w:p><w:r><w:t>Keep this &lt;control&gt;</w:t><w:br/><w:t>Second line</w:t></w:r><w:del><w:r><w:delText>Deleted text</w:delText></w:r></w:del></w:p>',
      '</w:body></w:document>',
    ].join('');

    const extracted = extractDocxXmlText(xml);
    expect(extracted).toBe('Section 1 & Scope\tR&D—Draft\n\nKeep this <control>\nSecond line');
    const split = splitIntoParagraphs(extracted);
    expect(split.paragraphs).toHaveLength(2);
    expect(split.paragraphs[0].text).toBe('Section 1 & Scope\tR&D—Draft');
    expect(split.paragraphs[1].text).toBe('Keep this <control>\nSecond line');
  });

  it('extracts stored (method 0) and deflated (method 8) DOCX archives', async () => {
    const xml =
      '<w:document><w:body><w:p><w:r><w:t>AI Governance Standard</w:t></w:r></w:p><w:p><w:r><w:t>Human oversight is mandatory before relying on generated advice.</w:t></w:r></w:p></w:body></w:document>';
    const xmlBytes = new TextEncoder().encode(xml);
    const relsBytes = new TextEncoder().encode('<Relationships/>');

    const storedDocx = buildZipArchive([
      { name: '_rels/.rels', data: relsBytes, method: 0 },
      { name: 'word/document.xml', data: xmlBytes, method: 0 },
    ]);
    const storedResult = await extractDocumentFromBytes({
      fileName: 'governance-stored.docx',
      bytes: storedDocx,
    });
    expect(storedResult.sourceFormat).toBe('docx');
    expect(storedResult.paragraphs.map((p) => p.text)).toEqual([
      'AI Governance Standard',
      'Human oversight is mandatory before relying on generated advice.',
    ]);

    const deflatedDocx = buildZipArchive([
      { name: '_rels/.rels', data: relsBytes, method: 8 },
      { name: 'word/document.xml', data: xmlBytes, method: 8 },
    ]);
    const deflatedResult = await extractDocumentFromBytes({
      fileName: 'governance-deflated.docx',
      bytes: deflatedDocx,
    });
    expect(deflatedResult.paragraphs.map((p) => p.text)).toEqual([
      'AI Governance Standard',
      'Human oversight is mandatory before relying on generated advice.',
    ]);
    expect(deflatedResult.documentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('falls back to local headers when EOCD is absent', async () => {
    const xml =
      '<w:document><w:body><w:p><w:r><w:t>Fallback header paragraph</w:t></w:r></w:p></w:body></w:document>';
    const zipNoCd = buildZipArchive(
      [{ name: 'word/document.xml', data: new TextEncoder().encode(xml), method: 0 }],
      { omitCentralDirectory: true },
    );

    const text = await extractDocxBytes(zipNoCd);
    expect(text).toBe('Fallback header paragraph');
  });

  it('enforces the 512 KiB size cap and rejects empty or malformed documents', async () => {
    const oversizedBytes = new Uint8Array(MAX_REVIEW_DOCUMENT_BYTES + 1);
    oversizedBytes.fill(65);
    await expect(
      extractDocumentFromBytes({ fileName: 'huge.txt', bytes: oversizedBytes }),
    ).rejects.toThrow(ValidationError);

    await expect(
      extractDocumentFromText({ text: '   \n\n  ' }),
    ).rejects.toThrow(ValidationError);

    const missingXmlZip = buildZipArchive([
      { name: 'word/styles.xml', data: new TextEncoder().encode('<w:styles/>'), method: 0 },
    ]);
    await expect(
      extractDocumentFromBytes({ fileName: 'broken.docx', bytes: missingXmlZip }),
    ).rejects.toThrow(ValidationError);

    const zipBombHeader = buildZipArchive([
      {
        name: 'word/document.xml',
        data: new TextEncoder().encode('<w:p><w:t>ok</w:t></w:p>'),
        method: 8,
        declaredUncompressedSize: 10 * 1024 * 1024,
      },
    ]);
    await expect(
      extractDocumentFromBytes({ fileName: 'bomb.docx', bytes: zipBombHeader }),
    ).rejects.toThrow(ValidationError);
  });

  it('detects and extracts uploaded PDF documents alongside txt, md, and docx', async () => {
    expect(detectUploadedDocumentFormat('board-policy.pdf')).toBe('pdf');
    expect(detectUploadedDocumentFormat('upload', 'application/pdf')).toBe('pdf');
    expect(detectUploadedDocumentFormat('draft.docx')).toBe('docx');
    expect(detectUploadedDocumentFormat('notes.md')).toBe('md');
    expect(detectUploadedDocumentFormat('plain.txt')).toBe('txt');
    expect(() => detectUploadedDocumentFormat('archive.zip', 'application/zip')).toThrow(
      ValidationError,
    );

    const streamBody = new Uint8Array(
      deflateSync(
        Buffer.from(
          'BT\n/F1 12 Tf\n72 720 Td\n(Board AI Governance Policy) Tj\n0 -28 Td\n(Human review is mandatory before publishing AI outputs.) Tj\nET\n',
          'latin1',
        ),
      ),
    );
    const header = Buffer.from(
      `%PDF-1.7\n1 0 obj\n<< /Length ${streamBody.byteLength} /Filter /FlateDecode >>\nstream\n`,
      'latin1',
    );
    const footer = Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1');
    const pdfBytes = new Uint8Array(
      header.byteLength + streamBody.byteLength + footer.byteLength,
    );
    pdfBytes.set(header, 0);
    pdfBytes.set(streamBody, header.byteLength);
    pdfBytes.set(footer, header.byteLength + streamBody.byteLength);

    const extractedPdf = await extractUploadedDocument({
      fileName: 'board-policy.pdf',
      bytes: pdfBytes,
      mimeType: 'application/pdf',
    });

    expect(extractedPdf.sourceFormat).toBe('pdf');
    expect(extractedPdf.paragraphCount).toBe(2);
    expect(extractedPdf.paragraphs.map((p) => p.text)).toEqual([
      'Board AI Governance Policy',
      'Human review is mandatory before publishing AI outputs.',
    ]);
    expect(extractedPdf.documentHash).toBe(await sha256Hex(pdfBytes));
    expect(MAX_PDF_DOCUMENT_BYTES).toBe(2 * 1024 * 1024);

    const txtBytes = new TextEncoder().encode('Line one\n\nLine two');
    const extractedTxt = await extractUploadedDocument({
      fileName: 'draft.txt',
      bytes: txtBytes,
    });
    expect(extractedTxt.sourceFormat).toBe('txt');
    expect(extractedTxt.paragraphCount).toBe(2);
  });
});
