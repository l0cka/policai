import { ValidationError } from './errors';
import type { DocumentParagraph } from './review-types';

export const MAX_PDF_DOCUMENT_BYTES = 2 * 1024 * 1024;
export const MAX_PDF_SINGLE_STREAM_BYTES = 4 * 1024 * 1024;
export const MAX_PDF_TOTAL_STREAM_BYTES = 16 * 1024 * 1024;
export const MIN_EXTRACTED_PDF_CHARS = 20;

const LATIN1_DECODER = new TextDecoder('latin1');

const WIN_ANSI_HIGH: Readonly<Record<number, string>> = {
  0x80: '\u20AC',
  0x82: '\u201A',
  0x83: '\u0192',
  0x84: '\u201E',
  0x85: '\u2026',
  0x86: '\u2020',
  0x87: '\u2021',
  0x88: '\u02C6',
  0x89: '\u2030',
  0x8a: '\u0160',
  0x8b: '\u2039',
  0x8c: '\u0152',
  0x8e: '\u017D',
  0x91: '\u2018',
  0x92: '\u2019',
  0x93: '\u201C',
  0x94: '\u201D',
  0x95: '\u2022',
  0x96: '\u2013',
  0x97: '\u2014',
  0x98: '\u02DC',
  0x99: '\u2122',
  0x9a: '\u0161',
  0x9b: '\u203A',
  0x9c: '\u0153',
  0x9e: '\u017E',
  0x9f: '\u0178',
};

export interface ExtractedPdfDocument {
  documentName: string;
  sourceFormat: 'pdf';
  documentHash: string;
  text: string;
  paragraphs: DocumentParagraph[];
  paragraphCount: number;
  wordCount: number;
  byteLength: number;
}

interface RawPdfStream {
  objId: number | null;
  dict: string;
  data: Uint8Array;
}

interface ToUnicodeCMap {
  entries: Map<string, string>;
  hexLengths: number[];
}

type PdfToken =
  | { kind: 'string'; bytes: Uint8Array; isHex: boolean; hex?: string }
  | { kind: 'name'; value: string }
  | { kind: 'number'; value: number }
  | { kind: 'array_start' }
  | { kind: 'array_end' }
  | { kind: 'operator'; value: string };

type PdfOperand =
  | { kind: 'string'; bytes: Uint8Array; isHex: boolean; hex?: string }
  | { kind: 'name'; value: string }
  | { kind: 'number'; value: number }
  | { kind: 'array'; items: PdfOperand[] };

async function sha256HexLocal(bytes: Uint8Array): Promise<string> {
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

function splitParagraphsLocal(rawText: string): {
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
    throw new ValidationError(
      'No selectable text could be extracted from this PDF. Run OCR first or upload a text-selectable .pdf, .docx, .md, or .txt file.',
    );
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

function isPdfWhitespace(code: number): boolean {
  return (
    code === 0x00 ||
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0c ||
    code === 0x0d ||
    code === 0x20
  );
}

function isPdfDelimiter(code: number): boolean {
  return (
    code === 0x28 ||
    code === 0x29 ||
    code === 0x3c ||
    code === 0x3e ||
    code === 0x5b ||
    code === 0x5d ||
    code === 0x7b ||
    code === 0x7d ||
    code === 0x2f ||
    code === 0x25
  );
}

function findPrecedingDictionary(raw: string, streamKeywordStart: number): {
  dict: string;
  dictStart: number;
} | null {
  let cursor = streamKeywordStart - 1;
  while (cursor >= 0 && isPdfWhitespace(raw.charCodeAt(cursor))) {
    cursor -= 1;
  }
  if (cursor < 1 || raw.charCodeAt(cursor) !== 0x3e || raw.charCodeAt(cursor - 1) !== 0x3e) {
    return null;
  }

  const dictEnd = cursor + 1;
  let depth = 0;
  let i = cursor - 1;
  while (i >= 0) {
    const ch = raw.charCodeAt(i);
    const prev = i > 0 ? raw.charCodeAt(i - 1) : -1;
    if (ch === 0x3e && prev === 0x3e) {
      depth += 1;
      i -= 2;
      continue;
    }
    if (ch === 0x3c && prev === 0x3c) {
      if (depth === 0) {
        return {
          dict: raw.slice(i - 1, dictEnd),
          dictStart: i - 1,
        };
      }
      depth -= 1;
      i -= 2;
      continue;
    }
    i -= 1;
  }
  return null;
}

function findEnclosingObjId(raw: string, dictStart: number): number | null {
  const windowStart = Math.max(0, dictStart - 64);
  const prefix = raw.slice(windowStart, dictStart);
  const match = prefix.match(/(\d+)\s+\d+\s+obj\s*$/);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function extractStreamsAndStructure(bytes: Uint8Array, raw: string): {
  streams: RawPdfStream[];
  nonStreamText: string;
} {
  const streams: RawPdfStream[] = [];
  const nonStreamParts: string[] = [];
  let nonStreamCursor = 0;
  let searchPos = 0;

  while (searchPos < raw.length) {
    const idx = raw.indexOf('stream', searchPos);
    if (idx < 0) break;

    if (idx >= 3 && raw.slice(idx - 3, idx) === 'end') {
      searchPos = idx + 6;
      continue;
    }

    const prevCode = idx > 0 ? raw.charCodeAt(idx - 1) : 0x20;
    const afterKeyword = idx + 6;
    if (afterKeyword >= raw.length) break;
    const nextCode = raw.charCodeAt(afterKeyword);

    const validBefore =
      isPdfWhitespace(prevCode) || prevCode === 0x3e;
    const validAfter = nextCode === 0x0a || nextCode === 0x0d;

    if (!validBefore || !validAfter) {
      searchPos = afterKeyword;
      continue;
    }

    const foundDict = findPrecedingDictionary(raw, idx);
    if (!foundDict) {
      searchPos = afterKeyword;
      continue;
    }

    let dataStart = afterKeyword;
    if (raw.charCodeAt(dataStart) === 0x0d && raw.charCodeAt(dataStart + 1) === 0x0a) {
      dataStart += 2;
    } else {
      dataStart += 1;
    }

    let dataEnd = -1;
    let nextCursor = -1;

    const directLengthMatch = foundDict.dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
    if (directLengthMatch) {
      const declaredLen = Number.parseInt(directLengthMatch[1], 10);
      if (
        Number.isFinite(declaredLen) &&
        declaredLen >= 0 &&
        dataStart + declaredLen <= bytes.byteLength
      ) {
        const probeEnd = Math.min(raw.length, dataStart + declaredLen + 24);
        const probeSlice = raw.slice(dataStart + declaredLen, probeEnd);
        const endMatch = probeSlice.match(/^\s*endstream\b/);
        if (endMatch) {
          dataEnd = dataStart + declaredLen;
          nextCursor = dataStart + declaredLen + endMatch[0].length;
        }
      }
    }

    if (dataEnd < 0) {
      const endIdx = raw.indexOf('endstream', dataStart);
      if (endIdx < 0) {
        searchPos = afterKeyword;
        continue;
      }
      dataEnd = endIdx;
      if (dataEnd >= 2 && bytes[dataEnd - 2] === 0x0d && bytes[dataEnd - 1] === 0x0a) {
        dataEnd -= 2;
      } else if (
        dataEnd >= 1 &&
        (bytes[dataEnd - 1] === 0x0a || bytes[dataEnd - 1] === 0x0d)
      ) {
        dataEnd -= 1;
      }
      nextCursor = endIdx + 9;
    }

    nonStreamParts.push(raw.slice(nonStreamCursor, idx));
    nonStreamCursor = nextCursor;

    streams.push({
      objId: findEnclosingObjId(raw, foundDict.dictStart),
      dict: foundDict.dict,
      data: bytes.subarray(dataStart, Math.max(dataStart, dataEnd)),
    });

    searchPos = nextCursor;
  }

  nonStreamParts.push(raw.slice(nonStreamCursor));
  return {
    streams,
    nonStreamText: nonStreamParts.join('\n'),
  };
}

function parseStreamFilters(dict: string): string[] {
  const arrayMatch = dict.match(/\/Filter\s*\[([^\]]*)\]/);
  if (arrayMatch) {
    const names = arrayMatch[1].match(/\/([A-Za-z0-9]+)/g) ?? [];
    return names.map((name) => name.slice(1));
  }
  const singleMatch = dict.match(/\/Filter\s*\/([A-Za-z0-9]+)/);
  if (singleMatch) {
    return [singleMatch[1]];
  }
  return [];
}

function decodeAsciiHexStream(bytes: Uint8Array): Uint8Array {
  const text = LATIN1_DECODER.decode(bytes);
  const eod = text.indexOf('>');
  const body = (eod >= 0 ? text.slice(0, eod) : text).replace(/\s+/g, '');
  const padded = body.length % 2 === 1 ? `${body}0` : body;
  const out = new Uint8Array(padded.length / 2);
  for (let i = 0; i < padded.length; i += 2) {
    const value = Number.parseInt(padded.slice(i, i + 2), 16);
    out[i / 2] = Number.isFinite(value) ? value : 0;
  }
  return out;
}

async function inflateWithAlgorithm(
  compressedBytes: Uint8Array,
  algorithm: 'deflate' | 'deflate-raw',
  maxBytes: number,
): Promise<Uint8Array> {
  const stream = new DecompressionStream(algorithm);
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
          'PDF stream expands beyond the allowed uncompressed text limit.',
        );
      }
      chunks.push(value);
    }
    await writePromise;
  } catch (error) {
    await writePromise.catch(() => undefined);
    throw error;
  }

  const output = new Uint8Array(totalLength);
  let cursor = 0;
  for (const chunk of chunks) {
    output.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return output;
}

async function inflatePdfFlateStream(
  compressedBytes: Uint8Array,
  maxBytes: number,
): Promise<Uint8Array | null> {
  try {
    return await inflateWithAlgorithm(compressedBytes, 'deflate', maxBytes);
  } catch (error) {
    if (error instanceof ValidationError) throw error;
  }
  try {
    return await inflateWithAlgorithm(compressedBytes, 'deflate-raw', maxBytes);
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    return null;
  }
}

async function decodeStreamPayload(
  stream: RawPdfStream,
  remainingBudget: number,
): Promise<Uint8Array | null> {
  if (/\/Subtype\s*\/Image\b/.test(stream.dict)) return null;
  if (/\/Type\s*\/(?:XRef|ObjStm)\b/.test(stream.dict)) return null;

  const filters = parseStreamFilters(stream.dict);
  const limit = Math.min(MAX_PDF_SINGLE_STREAM_BYTES, remainingBudget);
  let current: Uint8Array = stream.data;

  for (const filter of filters) {
    if (filter === 'FlateDecode' || filter === 'Fl') {
      const inflated = await inflatePdfFlateStream(current, limit);
      if (!inflated) return null;
      current = inflated;
    } else if (filter === 'ASCIIHexDecode' || filter === 'AHx') {
      current = decodeAsciiHexStream(current);
      if (current.byteLength > limit) {
        throw new ValidationError(
          'PDF stream expands beyond the allowed uncompressed text limit.',
        );
      }
    } else {
      return null;
    }
  }

  if (current.byteLength > limit) {
    throw new ValidationError(
      'PDF stream expands beyond the allowed uncompressed text limit.',
    );
  }
  return current;
}

function decodeHexUtf16Be(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  if (clean.length === 0) return '';
  if (clean.length === 2) {
    const code = Number.parseInt(clean, 16);
    return Number.isFinite(code) ? String.fromCharCode(code) : '';
  }
  const padded = clean.length % 4 === 0 ? clean : clean.padStart(Math.ceil(clean.length / 4) * 4, '0');
  let result = '';
  for (let i = 0; i < padded.length; i += 4) {
    const codeUnit = Number.parseInt(padded.slice(i, i + 4), 16);
    if (Number.isFinite(codeUnit) && codeUnit > 0) {
      result += String.fromCharCode(codeUnit);
    }
  }
  return result;
}

function parseToUnicodeCMap(cmapText: string): ToUnicodeCMap | null {
  if (!cmapText.includes('beginbfchar') && !cmapText.includes('beginbfrange')) {
    return null;
  }

  const entries = new Map<string, string>();
  const lengthSet = new Set<number>();

  const bfcharBlocks = cmapText.matchAll(/beginbfchar([\s\S]*?)endbfchar/g);
  for (const block of bfcharBlocks) {
    const pairs = block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g);
    for (const pair of pairs) {
      const src = pair[1].toUpperCase();
      const dst = decodeHexUtf16Be(pair[2]);
      if (src.length > 0 && dst.length > 0) {
        entries.set(src, dst);
        lengthSet.add(src.length);
      }
    }
  }

  const bfrangeBlocks = cmapText.matchAll(/beginbfrange([\s\S]*?)endbfrange/g);
  for (const block of bfrangeBlocks) {
    const rangeEntries = block[1].matchAll(
      /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:\[([\s\S]*?)\]|<([0-9A-Fa-f]+)>)/g,
    );
    for (const match of rangeEntries) {
      const width = match[1].length;
      const start = Number.parseInt(match[1], 16);
      const end = Number.parseInt(match[2], 16);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;

      if (match[3] !== undefined) {
        const targets = Array.from(match[3].matchAll(/<([0-9A-Fa-f]+)>/g)).map(
          (m) => m[1],
        );
        const count = Math.min(end - start + 1, targets.length, 2048);
        for (let i = 0; i < count; i += 1) {
          const src = (start + i).toString(16).toUpperCase().padStart(width, '0');
          const dst = decodeHexUtf16Be(targets[i]);
          if (dst.length > 0) {
            entries.set(src, dst);
            lengthSet.add(width);
          }
        }
      } else if (match[4] !== undefined) {
        const dstStartHex = match[4];
        const dstLen = dstStartHex.length;
        const dstStartNum = Number.parseInt(dstStartHex, 16);
        if (!Number.isFinite(dstStartNum)) continue;
        const count = Math.min(end - start + 1, 2048);
        for (let i = 0; i < count; i += 1) {
          const src = (start + i).toString(16).toUpperCase().padStart(width, '0');
          const nextDstHex = (dstStartNum + i)
            .toString(16)
            .toUpperCase()
            .padStart(dstLen, '0');
          const dst = decodeHexUtf16Be(nextDstHex);
          if (dst.length > 0) {
            entries.set(src, dst);
            lengthSet.add(width);
          }
        }
      }
    }
  }

  if (entries.size === 0) return null;
  const hexLengths = Array.from(lengthSet).sort((a, b) => b - a);
  return { entries, hexLengths };
}

function mergeCMaps(cmaps: readonly ToUnicodeCMap[]): ToUnicodeCMap | null {
  if (cmaps.length === 0) return null;
  const entries = new Map<string, string>();
  const lengthSet = new Set<number>();
  for (const cmap of cmaps) {
    for (const [key, value] of cmap.entries) {
      if (!entries.has(key)) {
        entries.set(key, value);
      }
    }
    for (const len of cmap.hexLengths) {
      lengthSet.add(len);
    }
  }
  if (entries.size === 0) return null;
  return {
    entries,
    hexLengths: Array.from(lengthSet).sort((a, b) => b - a),
  };
}

function resolveFontToCMapLinks(
  nonStreamText: string,
  cmapByObjId: ReadonlyMap<number, ToUnicodeCMap>,
): Map<string, ToUnicodeCMap> {
  const fontObjToCMap = new Map<number, ToUnicodeCMap>();
  const objMatches = nonStreamText.matchAll(
    /(\d+)\s+\d+\s+obj\b([\s\S]*?)\bendobj\b/g,
  );
  for (const match of objMatches) {
    const objId = Number.parseInt(match[1], 10);
    const body = match[2];
    const toUnicodeMatch = body.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/);
    if (toUnicodeMatch) {
      const cmapId = Number.parseInt(toUnicodeMatch[1], 10);
      const cmap = cmapByObjId.get(cmapId);
      if (cmap) {
        fontObjToCMap.set(objId, cmap);
      }
    }
  }

  const fontNameToCMap = new Map<string, ToUnicodeCMap>();
  const fontDictMatches = nonStreamText.matchAll(/\/Font\s*<<([\s\S]*?)>>/g);
  for (const match of fontDictMatches) {
    const refs = match[1].matchAll(/\/([A-Za-z0-9_+.-]+)\s+(\d+)\s+\d+\s+R/g);
    for (const ref of refs) {
      const fontName = ref[1];
      const fontObjId = Number.parseInt(ref[2], 10);
      const cmap = fontObjToCMap.get(fontObjId);
      if (cmap && !fontNameToCMap.has(fontName)) {
        fontNameToCMap.set(fontName, cmap);
      }
    }
  }

  return fontNameToCMap;
}

function decodeWinAnsiBytes(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (b >= 0x80 && b <= 0x9f && WIN_ANSI_HIGH[b]) {
      out += WIN_ANSI_HIGH[b];
    } else if (b > 0) {
      out += String.fromCharCode(b);
    }
  }
  return out;
}

function decodeUtf16BeBytes(bytes: Uint8Array, offset: number): string {
  let out = '';
  for (let i = offset; i + 1 < bytes.length; i += 2) {
    const codeUnit = (bytes[i] << 8) | bytes[i + 1];
    if (codeUnit > 0) {
      out += String.fromCharCode(codeUnit);
    }
  }
  return out;
}

function bytesToUpperHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).toUpperCase().padStart(2, '0');
  }
  return out;
}

function applyCMapToHex(hex: string, cmap: ToUnicodeCMap): string | null {
  let cursor = 0;
  let mapped = '';
  let hitCount = 0;

  while (cursor < hex.length) {
    let matched = false;
    for (const width of cmap.hexLengths) {
      if (cursor + width <= hex.length) {
        const key = hex.slice(cursor, cursor + width);
        const value = cmap.entries.get(key);
        if (value !== undefined) {
          mapped += value;
          cursor += width;
          hitCount += 1;
          matched = true;
          break;
        }
      }
    }
    if (!matched) {
      const step = cursor + 2 <= hex.length ? 2 : hex.length - cursor;
      const byteVal = Number.parseInt(hex.slice(cursor, cursor + step), 16);
      if (Number.isFinite(byteVal) && byteVal >= 0x20 && byteVal <= 0x7e) {
        mapped += String.fromCharCode(byteVal);
      }
      cursor += step;
    }
  }

  return hitCount > 0 ? mapped : null;
}

function decodePdfStringOperand(
  operand: { bytes: Uint8Array; isHex: boolean; hex?: string },
  cmap: ToUnicodeCMap | null,
): string {
  const { bytes, isHex } = operand;
  if (bytes.length === 0) return '';

  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return decodeUtf16BeBytes(bytes, 2);
  }

  if (cmap) {
    const upperHex = (operand.hex ?? bytesToUpperHex(bytes)).toUpperCase();
    const mapped = applyCMapToHex(upperHex, cmap);
    if (mapped !== null) {
      return mapped;
    }
  }

  if (isHex && bytes.length >= 2 && bytes.length % 2 === 0) {
    let allHighZero = true;
    for (let i = 0; i < bytes.length; i += 2) {
      if (bytes[i] !== 0) {
        allHighZero = false;
        break;
      }
    }
    if (allHighZero) {
      return decodeUtf16BeBytes(bytes, 0);
    }
  }

  return decodeWinAnsiBytes(bytes);
}

function tokenizeContentStream(content: string): PdfToken[] {
  const tokens: PdfToken[] = [];
  const len = content.length;
  let i = 0;

  while (i < len) {
    const ch = content.charCodeAt(i);

    if (isPdfWhitespace(ch)) {
      i += 1;
      continue;
    }

    if (ch === 0x25) {
      while (i < len && content.charCodeAt(i) !== 0x0a && content.charCodeAt(i) !== 0x0d) {
        i += 1;
      }
      continue;
    }

    if (ch === 0x28) {
      i += 1;
      const bytes: number[] = [];
      let depth = 1;
      while (i < len && depth > 0) {
        const c = content.charCodeAt(i);
        if (c === 0x5c && i + 1 < len) {
          i += 1;
          const esc = content.charCodeAt(i);
          if (esc === 0x6e) {
            bytes.push(0x0a);
            i += 1;
          } else if (esc === 0x72) {
            bytes.push(0x0d);
            i += 1;
          } else if (esc === 0x74) {
            bytes.push(0x09);
            i += 1;
          } else if (esc === 0x62) {
            bytes.push(0x08);
            i += 1;
          } else if (esc === 0x66) {
            bytes.push(0x0c);
            i += 1;
          } else if (esc === 0x0d) {
            i += 1;
            if (i < len && content.charCodeAt(i) === 0x0a) i += 1;
          } else if (esc === 0x0a) {
            i += 1;
          } else if (esc >= 0x30 && esc <= 0x37) {
            let octal = String.fromCharCode(esc);
            i += 1;
            for (let k = 0; k < 2 && i < len; k += 1) {
              const nextOct = content.charCodeAt(i);
              if (nextOct >= 0x30 && nextOct <= 0x37) {
                octal += String.fromCharCode(nextOct);
                i += 1;
              } else {
                break;
              }
            }
            bytes.push(Number.parseInt(octal, 8) & 0xff);
          } else {
            bytes.push(esc & 0xff);
            i += 1;
          }
          continue;
        }
        if (c === 0x28) {
          depth += 1;
          bytes.push(c);
          i += 1;
          continue;
        }
        if (c === 0x29) {
          depth -= 1;
          if (depth > 0) bytes.push(c);
          i += 1;
          continue;
        }
        bytes.push(c & 0xff);
        i += 1;
      }
      tokens.push({ kind: 'string', bytes: new Uint8Array(bytes), isHex: false });
      continue;
    }

    if (ch === 0x3c) {
      if (i + 1 < len && content.charCodeAt(i + 1) === 0x3c) {
        i += 2;
        continue;
      }
      i += 1;
      let hex = '';
      while (i < len && content.charCodeAt(i) !== 0x3e) {
        const c = content.charCodeAt(i);
        if (
          (c >= 0x30 && c <= 0x39) ||
          (c >= 0x41 && c <= 0x46) ||
          (c >= 0x61 && c <= 0x66)
        ) {
          hex += String.fromCharCode(c);
        }
        i += 1;
      }
      if (i < len && content.charCodeAt(i) === 0x3e) i += 1;
      const padded = hex.length % 2 === 1 ? `${hex}0` : hex;
      const bytes = new Uint8Array(padded.length / 2);
      for (let k = 0; k < padded.length; k += 2) {
        bytes[k / 2] = Number.parseInt(padded.slice(k, k + 2), 16);
      }
      tokens.push({ kind: 'string', bytes, isHex: true, hex: padded.toUpperCase() });
      continue;
    }

    if (ch === 0x3e) {
      if (i + 1 < len && content.charCodeAt(i + 1) === 0x3e) {
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }

    if (ch === 0x5b) {
      tokens.push({ kind: 'array_start' });
      i += 1;
      continue;
    }

    if (ch === 0x5d) {
      tokens.push({ kind: 'array_end' });
      i += 1;
      continue;
    }

    if (ch === 0x2f) {
      i += 1;
      const start = i;
      while (
        i < len &&
        !isPdfWhitespace(content.charCodeAt(i)) &&
        !isPdfDelimiter(content.charCodeAt(i))
      ) {
        i += 1;
      }
      tokens.push({ kind: 'name', value: content.slice(start, i) });
      continue;
    }

    const start = i;
    while (
      i < len &&
      !isPdfWhitespace(content.charCodeAt(i)) &&
      !isPdfDelimiter(content.charCodeAt(i))
    ) {
      i += 1;
    }
    const word = content.slice(start, i);
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      tokens.push({ kind: 'number', value: Number.parseFloat(word) });
    } else if (word.length > 0) {
      tokens.push({ kind: 'operator', value: word });
    }
  }

  return tokens;
}

function extractTextFromContentStream(
  content: string,
  fontNameToCMap: ReadonlyMap<string, ToUnicodeCMap>,
  fallbackCMap: ToUnicodeCMap | null,
): string {
  if (!content.includes('BT') || !content.includes('ET')) {
    return '';
  }

  const tokens = tokenizeContentStream(content);
  const parts: string[] = [];
  let inText = false;
  let currentFont = '';
  let fontSize = 12;
  let leading = 0;
  let textY: number | null = null;
  let lastBlockY: number | null = null;
  let blockEmittedText = false;
  let pendingBlockBreak = false;

  const operandStack: PdfOperand[] = [];
  const arrayStack: PdfOperand[][] = [];

  const activeCMap = (): ToUnicodeCMap | null =>
    (currentFont ? fontNameToCMap.get(currentFont) : undefined) ?? fallbackCMap;

  const pushOperand = (op: PdfOperand): void => {
    if (arrayStack.length > 0) {
      arrayStack[arrayStack.length - 1].push(op);
    } else {
      operandStack.push(op);
    }
  };

  const appendBreak = (isParagraph: boolean): void => {
    if (parts.length === 0) return;
    const last = parts[parts.length - 1];
    if (isParagraph) {
      if (last === '\n\n') return;
      if (last === '\n') {
        parts[parts.length - 1] = '\n\n';
      } else {
        parts.push('\n\n');
      }
    } else {
      if (last === '\n' || last === '\n\n') return;
      parts.push('\n');
    }
  };

  const appendText = (text: string): void => {
    if (!text) return;
    if (pendingBlockBreak) {
      appendBreak(true);
      pendingBlockBreak = false;
    }
    parts.push(text);
    blockEmittedText = true;
  };

  const paragraphThreshold = (): number => Math.max(18, Math.abs(fontSize) * 1.6);

  for (const token of tokens) {
    if (token.kind === 'array_start') {
      arrayStack.push([]);
      continue;
    }
    if (token.kind === 'array_end') {
      const completed = arrayStack.pop();
      if (completed) {
        pushOperand({ kind: 'array', items: completed });
      }
      continue;
    }
    if (token.kind === 'string' || token.kind === 'name' || token.kind === 'number') {
      pushOperand(token);
      continue;
    }

    const op = token.value;
    if (op === 'BT') {
      inText = true;
      textY = null;
      blockEmittedText = false;
      operandStack.length = 0;
      arrayStack.length = 0;
      continue;
    }

    if (op === 'ET') {
      if (inText && blockEmittedText) {
        lastBlockY = textY;
        pendingBlockBreak = true;
      }
      inText = false;
      operandStack.length = 0;
      arrayStack.length = 0;
      continue;
    }

    if (!inText) {
      operandStack.length = 0;
      arrayStack.length = 0;
      continue;
    }

    if (op === 'Tf') {
      const sizeOp = operandStack[operandStack.length - 1];
      const fontOp = operandStack[operandStack.length - 2];
      if (fontOp?.kind === 'name') {
        currentFont = fontOp.value;
      }
      if (sizeOp?.kind === 'number' && Number.isFinite(sizeOp.value) && sizeOp.value > 0) {
        fontSize = sizeOp.value;
      }
    } else if (op === 'TL') {
      const leadOp = operandStack[operandStack.length - 1];
      if (leadOp?.kind === 'number' && Number.isFinite(leadOp.value)) {
        leading = leadOp.value;
      }
    } else if (op === 'Td' || op === 'TD') {
      const tyOp = operandStack[operandStack.length - 1];
      const ty = tyOp?.kind === 'number' ? tyOp.value : 0;
      if (op === 'TD') {
        leading = -ty;
      }
      if (textY === null) {
        if (pendingBlockBreak && lastBlockY !== null) {
          const dy = Math.abs(ty - lastBlockY);
          if (dy > 0.5) {
            appendBreak(dy >= paragraphThreshold());
            pendingBlockBreak = false;
          }
        }
        textY = ty;
      } else {
        const dy = Math.abs(ty);
        if (dy > 0.5) {
          appendBreak(dy >= paragraphThreshold());
        }
        textY += ty;
      }
    } else if (op === 'Tm') {
      const fOp = operandStack[operandStack.length - 1];
      const nextY = fOp?.kind === 'number' ? fOp.value : null;
      if (nextY !== null) {
        const refY = textY ?? lastBlockY;
        if (refY !== null) {
          const dy = Math.abs(nextY - refY);
          if (dy > 0.5) {
            appendBreak(dy >= paragraphThreshold());
            pendingBlockBreak = false;
          }
        }
        textY = nextY;
      }
    } else if (op === 'T*') {
      const dy = Math.abs(leading);
      appendBreak(dy >= paragraphThreshold());
      if (textY !== null) {
        textY -= leading;
      }
    } else if (op === 'Tj') {
      const strOp = operandStack[operandStack.length - 1];
      if (strOp?.kind === 'string') {
        appendText(decodePdfStringOperand(strOp, activeCMap()));
      }
    } else if (op === "'") {
      appendBreak(Math.abs(leading) >= paragraphThreshold());
      const strOp = operandStack[operandStack.length - 1];
      if (strOp?.kind === 'string') {
        appendText(decodePdfStringOperand(strOp, activeCMap()));
      }
    } else if (op === '"') {
      appendBreak(Math.abs(leading) >= paragraphThreshold());
      const strOp = operandStack[operandStack.length - 1];
      if (strOp?.kind === 'string') {
        appendText(decodePdfStringOperand(strOp, activeCMap()));
      }
    } else if (op === 'TJ') {
      const arrOp = operandStack[operandStack.length - 1];
      if (arrOp?.kind === 'array') {
        const cmap = activeCMap();
        let buffer = '';
        for (const item of arrOp.items) {
          if (item.kind === 'string') {
            buffer += decodePdfStringOperand(item, cmap);
          } else if (item.kind === 'number' && item.value <= -120) {
            if (buffer.length > 0 && !/\s$/.test(buffer)) {
              buffer += ' ';
            }
          }
        }
        appendText(buffer);
      }
    }

    operandStack.length = 0;
    arrayStack.length = 0;
  }

  return parts.join('');
}

function normalizeExtractedPdfText(raw: string): string {
  const cleaned = raw
    .replace(/\u0000/g, '')
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\r\n?/g, '\n');

  const lines = cleaned.split('\n').map((line) => line.replace(/[ \t]+/g, ' ').trim());
  const normalized = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return normalized;
}

export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  if (bytes.byteLength === 0) {
    throw new ValidationError('Document content cannot be empty.');
  }
  if (bytes.byteLength > MAX_PDF_DOCUMENT_BYTES) {
    throw new ValidationError(
      `PDF document exceeds maximum allowed size of ${MAX_PDF_DOCUMENT_BYTES / (1024 * 1024)} MiB.`,
    );
  }

  const headerProbe = LATIN1_DECODER.decode(
    bytes.subarray(0, Math.min(bytes.byteLength, 1024)),
  );
  if (!headerProbe.includes('%PDF-')) {
    throw new ValidationError('Invalid PDF document: missing %PDF- header.');
  }

  const rawLatin1 = LATIN1_DECODER.decode(bytes);
  const { streams, nonStreamText } = extractStreamsAndStructure(bytes, rawLatin1);

  if (/\/Encrypt(?=\s*(?:<<|\d+\s+\d+\s+R|\[|\())/.test(nonStreamText)) {
    throw new ValidationError(
      'Encrypted or password-protected PDF files are not supported. Remove password protection or upload a .docx, .md, or .txt file.',
    );
  }

  let totalDecodedBytes = 0;
  const decodedStreams: Array<{ objId: number | null; text: string }> = [];

  for (const stream of streams) {
    const remaining = MAX_PDF_TOTAL_STREAM_BYTES - totalDecodedBytes;
    if (remaining <= 0) break;
    const payload = await decodeStreamPayload(stream, remaining);
    if (!payload) continue;
    totalDecodedBytes += payload.byteLength;
    decodedStreams.push({
      objId: stream.objId,
      text: LATIN1_DECODER.decode(payload),
    });
  }

  const cmapByObjId = new Map<number, ToUnicodeCMap>();
  const allCMaps: ToUnicodeCMap[] = [];
  const contentStreams: string[] = [];

  for (const decoded of decodedStreams) {
    const cmap = parseToUnicodeCMap(decoded.text);
    if (cmap) {
      allCMaps.push(cmap);
      if (decoded.objId !== null) {
        cmapByObjId.set(decoded.objId, cmap);
      }
    } else if (decoded.text.includes('BT') && decoded.text.includes('ET')) {
      contentStreams.push(decoded.text);
    }
  }

  const fontNameToCMap = resolveFontToCMapLinks(nonStreamText, cmapByObjId);
  const fallbackCMap = mergeCMaps(allCMaps);

  const extractedBlocks: string[] = [];
  for (const content of contentStreams) {
    const block = extractTextFromContentStream(content, fontNameToCMap, fallbackCMap).trim();
    if (block.length > 0) {
      extractedBlocks.push(block);
    }
  }

  const normalized = normalizeExtractedPdfText(extractedBlocks.join('\n\n'));
  const meaningfulLength = normalized.replace(/\s+/g, ' ').trim().length;
  if (meaningfulLength < MIN_EXTRACTED_PDF_CHARS) {
    throw new ValidationError(
      'No selectable text could be extracted from this PDF (it may be a scanned or image-only document). Run OCR first or upload a text-selectable .pdf, .docx, .md, or .txt file.',
    );
  }

  return normalized;
}

export async function extractPdfDocument(input: {
  fileName: string;
  bytes: Uint8Array;
}): Promise<ExtractedPdfDocument> {
  const documentName = input.fileName.trim().slice(0, 200) || 'document.pdf';
  const rawText = await extractPdfText(input.bytes);
  const parsed = splitParagraphsLocal(rawText);
  const documentHash = await sha256HexLocal(input.bytes);

  return {
    documentName,
    sourceFormat: 'pdf',
    documentHash,
    text: parsed.text,
    paragraphs: parsed.paragraphs,
    paragraphCount: parsed.paragraphs.length,
    wordCount: parsed.wordCount,
    byteLength: input.bytes.byteLength,
  };
}
