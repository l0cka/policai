import { ValidationError } from './errors';
import {
  extractPdfDocument,
  MAX_PDF_DOCUMENT_BYTES,
} from './pdf-extract';
import type {
  DocumentParagraph,
  DocumentSourceFormat,
  ExtractedDocument,
} from './review-types';

export { MAX_PDF_DOCUMENT_BYTES };
export const MAX_REVIEW_DOCUMENT_BYTES = 512 * 1024;
export const MAX_EXTRACTED_DOCX_XML_BYTES = 4 * 1024 * 1024;

export const EXTRACTED_SOURCE_FORMATS = ['txt', 'md', 'docx', 'pdf'] as const;
export type ExtractedSourceFormat = (typeof EXTRACTED_SOURCE_FORMATS)[number];

export interface ExtractedUploadedDocument
  extends Omit<ExtractedDocument, 'sourceFormat'> {
  sourceFormat: ExtractedSourceFormat;
  paragraphCount: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;
const LOCAL_FILE_SIGNATURE = 0x04034b50;
const ZIP_METHOD_STORED = 0;
const ZIP_METHOD_DEFLATE = 8;
const DOCX_DOCUMENT_PATH = 'word/document.xml';

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: false });
const UTF8_ENCODER = new TextEncoder();

export function detectDocumentFormat(
  fileName: string,
  mimeType?: string | null,
): DocumentSourceFormat {
  const normalizedName = fileName.trim().toLowerCase();
  if (normalizedName.endsWith('.docx')) return 'docx';
  if (normalizedName.endsWith('.md') || normalizedName.endsWith('.markdown')) return 'md';
  if (normalizedName.endsWith('.txt')) return 'txt';

  const normalizedMime = (mimeType ?? '').split(';')[0].trim().toLowerCase();
  if (
    normalizedMime ===
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (normalizedMime === 'text/markdown' || normalizedMime === 'text/x-markdown') {
    return 'md';
  }
  if (normalizedMime === 'text/plain') {
    return 'txt';
  }

  throw new ValidationError(
    'Unsupported document format. Upload a .txt, .md, or .docx file.',
  );
}

export function detectUploadedDocumentFormat(
  fileName: string,
  mimeType?: string | null,
): ExtractedSourceFormat {
  const normalizedName = fileName.trim().toLowerCase();
  if (normalizedName.endsWith('.pdf')) return 'pdf';
  if (normalizedName.endsWith('.docx')) return 'docx';
  if (normalizedName.endsWith('.md') || normalizedName.endsWith('.markdown')) return 'md';
  if (normalizedName.endsWith('.txt')) return 'txt';

  const normalizedMime = (mimeType ?? '').split(';')[0].trim().toLowerCase();
  if (normalizedMime === 'application/pdf' || normalizedMime === 'application/x-pdf') {
    return 'pdf';
  }
  if (
    normalizedMime ===
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (normalizedMime === 'text/markdown' || normalizedMime === 'text/x-markdown') {
    return 'md';
  }
  if (normalizedMime === 'text/plain') {
    return 'txt';
  }

  throw new ValidationError(
    'Unsupported document format. Upload a .pdf, .docx, .md, or .txt file.',
  );
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  const view = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < view.length; i += 1) {
    hex += view[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function splitIntoParagraphs(rawText: string): {
  text: string;
  paragraphs: DocumentParagraph[];
  wordCount: number;
} {
  const normalized = rawText.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
  const rawBlocks = normalized
    .split(/\n[ \t]*\n+/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);

  if (rawBlocks.length === 0) {
    throw new ValidationError('Document content cannot be empty.');
  }

  const paragraphs: DocumentParagraph[] = [];
  let cursor = 0;
  for (let i = 0; i < rawBlocks.length; i += 1) {
    const block = rawBlocks[i];
    const startOffset = cursor;
    const endOffset = startOffset + block.length;
    paragraphs.push({
      paragraphNumber: i + 1,
      text: block,
      startOffset,
      endOffset,
    });
    cursor = endOffset + 2;
  }

  const text = rawBlocks.join('\n\n');
  const words = text.match(/\S+/g);
  return {
    text,
    paragraphs,
    wordCount: words ? words.length : 0,
  };
}

function decodeXmlEntities(value: string): string {
  return value.replace(
    /&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g,
    (match, entity: string) => {
      if (entity === 'amp') return '&';
      if (entity === 'lt') return '<';
      if (entity === 'gt') return '>';
      if (entity === 'quot') return '"';
      if (entity === 'apos') return "'";
      if (entity.startsWith('#x') || entity.startsWith('#X')) {
        const codePoint = Number.parseInt(entity.slice(2), 16);
        return Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
          ? String.fromCodePoint(codePoint)
          : match;
      }
      if (entity.startsWith('#')) {
        const codePoint = Number.parseInt(entity.slice(1), 10);
        return Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
          ? String.fromCodePoint(codePoint)
          : match;
      }
      return match;
    },
  );
}

export function extractDocxXmlText(xml: string): string {
  const tokenPattern =
    /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)(?:\s[^>]*)?\/>|<\/w:p>/g;
  const paragraphs: string[] = [];
  let current: string[] = [];

  for (const match of xml.matchAll(tokenPattern)) {
    if (match[1] !== undefined) {
      current.push(decodeXmlEntities(match[1]));
    } else if (match[2] === 'tab') {
      current.push('\t');
    } else if (match[2] === 'br' || match[2] === 'cr') {
      current.push('\n');
    } else {
      const joined = current.join('').trim();
      if (joined.length > 0) {
        paragraphs.push(joined);
      }
      current = [];
    }
  }

  const trailing = current.join('').trim();
  if (trailing.length > 0) {
    paragraphs.push(trailing);
  }

  return paragraphs.join('\n\n');
}

interface ZipEntrySlice {
  compressionMethod: number;
  compressedBytes: Uint8Array;
  uncompressedSize: number;
}

function findEocdOffset(view: DataView, byteLength: number): number {
  const minOffset = Math.max(0, byteLength - 65557);
  for (let offset = byteLength - 22; offset >= minOffset; offset -= 1) {
    if (view.getUint32(offset, true) === EOCD_SIGNATURE) {
      const commentLength = view.getUint16(offset + 20, true);
      if (offset + 22 + commentLength === byteLength) {
        return offset;
      }
    }
  }
  return -1;
}

function locateDocxEntryFromCentralDirectory(
  bytes: Uint8Array,
  view: DataView,
): ZipEntrySlice | null {
  const eocdOffset = findEocdOffset(view, bytes.byteLength);
  if (eocdOffset < 0) return null;

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const centralDirSize = view.getUint32(eocdOffset + 12, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);
  const centralDirEnd = centralDirOffset + centralDirSize;

  if (centralDirOffset > bytes.byteLength || centralDirEnd > bytes.byteLength) {
    throw new ValidationError('Invalid DOCX archive central directory.');
  }

  let offset = centralDirOffset;
  let fallbackMatch: ZipEntrySlice | null = null;

  for (let i = 0; i < entryCount && offset + 46 <= centralDirEnd; i += 1) {
    if (view.getUint32(offset, true) !== CENTRAL_DIR_SIGNATURE) {
      throw new ValidationError('Corrupted DOCX central directory entry.');
    }

    const compressionMethod = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);

    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > bytes.byteLength) {
      throw new ValidationError('Truncated DOCX filename in central directory.');
    }

    const entryName = UTF8_DECODER.decode(bytes.subarray(nameStart, nameEnd));
    offset = nameEnd + extraLength + commentLength;

    const normalizedName = entryName.replace(/\\/g, '/');
    const isExact = normalizedName === DOCX_DOCUMENT_PATH;
    const isCaseInsensitive = normalizedName.toLowerCase() === DOCX_DOCUMENT_PATH;
    if (!isExact && !isCaseInsensitive) continue;

    if (localHeaderOffset + 30 > bytes.byteLength) {
      throw new ValidationError('Invalid DOCX local file header offset.');
    }
    if (view.getUint32(localHeaderOffset, true) !== LOCAL_FILE_SIGNATURE) {
      throw new ValidationError('Corrupted DOCX local file header.');
    }

    const localNameLength = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLength = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataStart > bytes.byteLength || dataEnd > bytes.byteLength) {
      throw new ValidationError('Truncated DOCX entry payload.');
    }

    const slice: ZipEntrySlice = {
      compressionMethod,
      compressedBytes: bytes.subarray(dataStart, dataEnd),
      uncompressedSize,
    };

    if (isExact) return slice;
    fallbackMatch ??= slice;
  }

  return fallbackMatch;
}

function locateDocxEntryFromLocalHeaders(
  bytes: Uint8Array,
  view: DataView,
): ZipEntrySlice | null {
  let offset = 0;
  let fallbackMatch: ZipEntrySlice | null = null;

  while (offset + 30 <= bytes.byteLength) {
    if (view.getUint32(offset, true) !== LOCAL_FILE_SIGNATURE) {
      break;
    }

    const flags = view.getUint16(offset + 6, true);
    const compressionMethod = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const uncompressedSize = view.getUint32(offset + 22, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);

    const nameStart = offset + 30;
    const nameEnd = nameStart + nameLength;
    const dataStart = nameEnd + extraLength;
    if (dataStart > bytes.byteLength) {
      throw new ValidationError('Truncated DOCX local file header.');
    }

    if ((flags & 0x08) !== 0 && compressedSize === 0) {
      break;
    }

    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.byteLength) {
      throw new ValidationError('Truncated DOCX local file payload.');
    }

    const entryName = UTF8_DECODER.decode(bytes.subarray(nameStart, nameEnd));
    const normalizedName = entryName.replace(/\\/g, '/');

    if (normalizedName === DOCX_DOCUMENT_PATH) {
      return {
        compressionMethod,
        compressedBytes: bytes.subarray(dataStart, dataEnd),
        uncompressedSize,
      };
    }
    if (normalizedName.toLowerCase() === DOCX_DOCUMENT_PATH) {
      fallbackMatch ??= {
        compressionMethod,
        compressedBytes: bytes.subarray(dataStart, dataEnd),
        uncompressedSize,
      };
    }

    offset = dataEnd;
  }

  return fallbackMatch;
}

async function inflateRawBounded(
  compressedBytes: Uint8Array,
  maxBytes: number,
): Promise<Uint8Array> {
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();

  const payloadCopy = new Uint8Array(compressedBytes.byteLength);
  payloadCopy.set(compressedBytes);

  const writePromise = (async () => {
    await writer.write(payloadCopy);
    await writer.close();
  })();

  const chunks: Uint8Array[] = [];
  let totalLength = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalLength += value.byteLength;
      if (totalLength > maxBytes) {
        await reader.cancel();
        throw new ValidationError(
          'DOCX archive expands beyond the allowed uncompressed text limit.',
        );
      }
      chunks.push(value);
    }
    await writePromise;
  } catch (error) {
    await writePromise.catch(() => undefined);
    if (error instanceof ValidationError) throw error;
    throw new ValidationError('Unable to decompress DOCX archive content.');
  }

  const output = new Uint8Array(totalLength);
  let cursor = 0;
  for (const chunk of chunks) {
    output.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return output;
}

export async function extractDocxBytes(bytes: Uint8Array): Promise<string> {
  if (bytes.byteLength < 22) {
    throw new ValidationError('Invalid DOCX archive: file is too small.');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entry =
    locateDocxEntryFromCentralDirectory(bytes, view) ??
    locateDocxEntryFromLocalHeaders(bytes, view);

  if (!entry) {
    throw new ValidationError(
      'Invalid DOCX archive: missing word/document.xml entry.',
    );
  }

  if (entry.uncompressedSize > MAX_EXTRACTED_DOCX_XML_BYTES) {
    throw new ValidationError(
      'DOCX archive expands beyond the allowed uncompressed text limit.',
    );
  }

  let xmlBytes: Uint8Array;
  if (entry.compressionMethod === ZIP_METHOD_STORED) {
    if (entry.compressedBytes.byteLength > MAX_EXTRACTED_DOCX_XML_BYTES) {
      throw new ValidationError(
        'DOCX archive expands beyond the allowed uncompressed text limit.',
      );
    }
    xmlBytes = entry.compressedBytes;
  } else if (entry.compressionMethod === ZIP_METHOD_DEFLATE) {
    xmlBytes = await inflateRawBounded(
      entry.compressedBytes,
      MAX_EXTRACTED_DOCX_XML_BYTES,
    );
  } else {
    throw new ValidationError(
      `Unsupported DOCX ZIP compression method (${entry.compressionMethod}).`,
    );
  }

  const xml = UTF8_DECODER.decode(xmlBytes);
  return extractDocxXmlText(xml);
}

function assertByteLimit(byteLength: number): void {
  if (byteLength === 0) {
    throw new ValidationError('Document content cannot be empty.');
  }
  if (byteLength > MAX_REVIEW_DOCUMENT_BYTES) {
    throw new ValidationError(
      `Document exceeds maximum allowed size of ${MAX_REVIEW_DOCUMENT_BYTES / 1024} KiB.`,
    );
  }
}

export async function extractDocumentFromBytes(input: {
  fileName: string;
  bytes: Uint8Array;
  mimeType?: string | null;
}): Promise<ExtractedDocument> {
  const documentName = input.fileName.trim().slice(0, 200) || 'document.txt';
  assertByteLimit(input.bytes.byteLength);

  const sourceFormat = detectDocumentFormat(documentName, input.mimeType);
  const rawText =
    sourceFormat === 'docx'
      ? await extractDocxBytes(input.bytes)
      : UTF8_DECODER.decode(input.bytes);

  const parsed = splitIntoParagraphs(rawText);
  const documentHash = await sha256Hex(input.bytes);

  return {
    documentName,
    sourceFormat,
    documentHash,
    text: parsed.text,
    paragraphs: parsed.paragraphs,
    wordCount: parsed.wordCount,
    byteLength: input.bytes.byteLength,
  };
}

export async function extractUploadedDocument(input: {
  fileName: string;
  bytes: Uint8Array;
  mimeType?: string | null;
}): Promise<ExtractedUploadedDocument> {
  const documentName = input.fileName.trim().slice(0, 200) || 'document.txt';
  const sourceFormat = detectUploadedDocumentFormat(documentName, input.mimeType);

  if (sourceFormat === 'pdf') {
    return extractPdfDocument({
      fileName: documentName,
      bytes: input.bytes,
    });
  }

  assertByteLimit(input.bytes.byteLength);
  const rawText =
    sourceFormat === 'docx'
      ? await extractDocxBytes(input.bytes)
      : UTF8_DECODER.decode(input.bytes);

  const parsed = splitIntoParagraphs(rawText);
  const documentHash = await sha256Hex(input.bytes);

  return {
    documentName,
    sourceFormat,
    documentHash,
    text: parsed.text,
    paragraphs: parsed.paragraphs,
    paragraphCount: parsed.paragraphs.length,
    wordCount: parsed.wordCount,
    byteLength: input.bytes.byteLength,
  };
}

export async function extractDocumentFromText(input: {
  documentName?: string;
  text: string;
  sourceFormat?: 'txt' | 'md';
}): Promise<ExtractedDocument> {
  const bytes = UTF8_ENCODER.encode(input.text);
  assertByteLimit(bytes.byteLength);

  const sourceFormat: DocumentSourceFormat = input.sourceFormat === 'md' ? 'md' : 'txt';
  const fallbackName = sourceFormat === 'md' ? 'pasted-draft.md' : 'pasted-draft.txt';
  const documentName = (input.documentName ?? '').trim().slice(0, 200) || fallbackName;
  const parsed = splitIntoParagraphs(input.text);
  const documentHash = await sha256Hex(bytes);

  return {
    documentName,
    sourceFormat,
    documentHash,
    text: parsed.text,
    paragraphs: parsed.paragraphs,
    wordCount: parsed.wordCount,
    byteLength: bytes.byteLength,
  };
}
