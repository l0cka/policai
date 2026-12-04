import { createHash } from 'node:crypto';
import { deflateRawSync, deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ValidationError } from './errors';
import {
  MAX_PDF_DOCUMENT_BYTES,
  extractPdfDocument,
  extractPdfText,
} from './pdf-extract';

interface PdfStreamSpec {
  objId: number;
  dictExtras?: string;
  body: Uint8Array | string;
  compression?: 'none' | 'zlib' | 'raw-deflate';
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const part of parts) {
    out.set(part, cursor);
    cursor += part.byteLength;
  }
  return out;
}

function asciiBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    out[i] = text.charCodeAt(i) & 0xff;
  }
  return out;
}

function buildPdfFixture(options: {
  streams: readonly PdfStreamSpec[];
  extraObjects?: readonly string[];
  trailerExtras?: string;
}): Uint8Array {
  const parts: Uint8Array[] = [asciiBytes('%PDF-1.7\n')];

  parts.push(asciiBytes('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'));
  parts.push(asciiBytes('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'));

  if (options.extraObjects) {
    for (const obj of options.extraObjects) {
      parts.push(asciiBytes(`${obj}\n`));
    }
  }

  for (const spec of options.streams) {
    const rawBody =
      typeof spec.body === 'string' ? asciiBytes(spec.body) : spec.body;
    const mode = spec.compression ?? 'none';
    const payload =
      mode === 'zlib'
        ? new Uint8Array(deflateSync(rawBody))
        : mode === 'raw-deflate'
          ? new Uint8Array(deflateRawSync(rawBody))
          : rawBody;
    const filterPart = mode === 'none' ? '' : ' /Filter /FlateDecode';
    const extras = spec.dictExtras ? ` ${spec.dictExtras}` : '';
    parts.push(
      asciiBytes(
        `${spec.objId} 0 obj\n<< /Length ${payload.byteLength}${filterPart}${extras} >>\nstream\n`,
      ),
    );
    parts.push(payload);
    parts.push(asciiBytes('\nendstream\nendobj\n'));
  }

  const trailerExtras = options.trailerExtras ? ` ${options.trailerExtras}` : '';
  parts.push(
    asciiBytes(
      `trailer\n<< /Root 1 0 R${trailerExtras} >>\n%%EOF\n`,
    ),
  );

  return concatBytes(parts);
}

describe('pdf-extract', () => {
  it('extracts paragraphs, escapes, and exact SHA-256 from uncompressed PDF streams', async () => {
    const content = [
      'BT',
      '/F1 12 Tf',
      '72 720 Td',
      '(AI Governance \\(Draft\\) \\055 Internal Policy) Tj',
      '0 -28 Td',
      '(Staff must not upload confidential client records to public AI tools.) Tj',
      '0 -14 Td',
      '(All court filings require human review\\\\sign-off.) Tj',
      'ET',
      'BT',
      '/F1 12 Tf',
      '72 640 Td',
      '(Audit records are retained for seven years.) Tj',
      'ET',
    ].join('\n');

    const pdfBytes = buildPdfFixture({
      streams: [{ objId: 4, body: content, compression: 'none' }],
    });

    const doc = await extractPdfDocument({
      fileName: 'governance-policy.pdf',
      bytes: pdfBytes,
    });

    const expectedSha = createHash('sha256').update(pdfBytes).digest('hex');
    expect(doc.documentName).toBe('governance-policy.pdf');
    expect(doc.sourceFormat).toBe('pdf');
    expect(doc.documentHash).toBe(expectedSha);
    expect(doc.byteLength).toBe(pdfBytes.byteLength);
    expect(doc.paragraphCount).toBe(3);
    expect(doc.paragraphs.map((p) => p.text)).toEqual([
      'AI Governance (Draft) - Internal Policy',
      'Staff must not upload confidential client records to public AI tools.\nAll court filings require human review\\sign-off.',
      'Audit records are retained for seven years.',
    ]);
    expect(doc.wordCount).toBeGreaterThan(20);

    for (const para of doc.paragraphs) {
      expect(doc.text.slice(para.startOffset, para.endOffset)).toBe(para.text);
    }
  });

  it('decompresses real zlib /FlateDecode streams and handles TJ arrays and quote operators', async () => {
    const content = [
      'BT',
      '/F1 12 Tf',
      '14 TL',
      '1 0 0 1 72 700 Tm',
      '[(Human) -180 (oversight) -150 (is) -160 (mandatory) -10 (.)] TJ',
      "(Disclose automated decisions in the organisation's privacy notice.) '",
      '0 0 (Verify every citation before filing with the Supreme Court.) "',
      'ET',
    ].join('\n');

    const pdfBytes = buildPdfFixture({
      streams: [{ objId: 4, body: content, compression: 'zlib' }],
    });

    const doc = await extractPdfDocument({
      fileName: 'compressed-policy.pdf',
      bytes: pdfBytes,
    });

    expect(doc.paragraphCount).toBe(1);
    expect(doc.paragraphs[0].text).toBe(
      [
        'Human oversight is mandatory.',
        "Disclose automated decisions in the organisation's privacy notice.",
        'Verify every citation before filing with the Supreme Court.',
      ].join('\n'),
    );
    expect(doc.documentHash).toBe(
      createHash('sha256').update(pdfBytes).digest('hex'),
    );
  });

  it('falls back to raw deflate when zlib header is stripped on /FlateDecode streams', async () => {
    const content = [
      'BT',
      '/F1 12 Tf',
      '(Raw deflate stream extraction verified for Workers runtime compatibility.) Tj',
      'ET',
    ].join('\n');

    const pdfBytes = buildPdfFixture({
      streams: [{ objId: 4, body: content, compression: 'raw-deflate' }],
    });

    const text = await extractPdfText(pdfBytes);
    expect(text).toBe(
      'Raw deflate stream extraction verified for Workers runtime compatibility.',
    );
  });

  it('decodes UTF-16BE hex strings and ToUnicode CMap bfchar and bfrange mappings', async () => {
    const utf16Text = 'Privacy Notice — Section 1.7';
    let utf16Hex = 'FEFF';
    for (let i = 0; i < utf16Text.length; i += 1) {
      utf16Hex += utf16Text.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
    }

    const cmapStream = [
      '/CIDInit /ProcSet findresource begin',
      '12 dict begin',
      'begincmap',
      '2 beginbfchar',
      '<0001> <0041>',
      '<0002> <0049>',
      'endbfchar',
      '2 beginbfrange',
      '<0010> <0013> <0061>',
      '<0020> <0022> [<0020> <0050> <004F>]',
      'endbfrange',
      'endcmap',
    ].join('\n');

    const contentStream = [
      'BT',
      '/F1 12 Tf',
      '72 720 Td',
      `<${utf16Hex}> Tj`,
      '0 -26 Td',
      '<000100020020002100220010001100120013> Tj',
      'ET',
    ].join('\n');

    const pdfBytes = buildPdfFixture({
      extraObjects: [
        '3 0 obj\n<< /Type /Page /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>\nendobj',
        '5 0 obj\n<< /Type /Font /Subtype /Type0 /ToUnicode 7 0 R >>\nendobj',
      ],
      streams: [
        { objId: 6, body: contentStream, compression: 'zlib' },
        { objId: 7, body: cmapStream, compression: 'zlib' },
      ],
    });

    const doc = await extractPdfDocument({
      fileName: 'unicode-cmap.pdf',
      bytes: pdfBytes,
    });

    expect(doc.paragraphs.map((p) => p.text)).toEqual([
      'Privacy Notice — Section 1.7',
      'AI POabcd',
    ]);
  });

  it('rejects encrypted PDFs cleanly with ValidationError', async () => {
    const encryptedPdf = buildPdfFixture({
      streams: [
        {
          objId: 4,
          body: 'BT (This text is behind an encryption trailer entry.) Tj ET',
        },
      ],
      trailerExtras: '/Encrypt 9 0 R',
    });

    await expect(
      extractPdfDocument({ fileName: 'locked.pdf', bytes: encryptedPdf }),
    ).rejects.toThrow(ValidationError);

    await expect(
      extractPdfDocument({ fileName: 'locked.pdf', bytes: encryptedPdf }),
    ).rejects.toThrow(/encrypted|password-protected/i);
  });

  it('rejects scanned or image-only PDFs with empty or too-short text', async () => {
    const scannedPdf = buildPdfFixture({
      streams: [
        {
          objId: 4,
          dictExtras: '/Subtype /Image /Width 800 /Height 600',
          body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
        },
        {
          objId: 5,
          body: 'BT (Page 1) Tj ET',
        },
      ],
    });

    await expect(
      extractPdfDocument({ fileName: 'scanned.pdf', bytes: scannedPdf }),
    ).rejects.toThrow(ValidationError);

    await expect(
      extractPdfDocument({ fileName: 'scanned.pdf', bytes: scannedPdf }),
    ).rejects.toThrow(/OCR|text-selectable/i);
  });

  it('rejects invalid headers, empty buffers, and files over 2 MiB', async () => {
    await expect(
      extractPdfDocument({ fileName: 'empty.pdf', bytes: new Uint8Array(0) }),
    ).rejects.toThrow(ValidationError);

    await expect(
      extractPdfDocument({
        fileName: 'not-a-pdf.pdf',
        bytes: new TextEncoder().encode('Plain text pretending to be PDF'),
      }),
    ).rejects.toThrow(/%PDF-/);

    const oversized = new Uint8Array(MAX_PDF_DOCUMENT_BYTES + 1);
    oversized.set(asciiBytes('%PDF-1.7\n'), 0);
    await expect(
      extractPdfDocument({ fileName: 'oversized.pdf', bytes: oversized }),
    ).rejects.toThrow(/2 MiB/i);
  });
});
