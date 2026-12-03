import * as cheerio from 'cheerio';
import { inflateRawSync } from 'node:zlib';
import { Worker } from 'node:worker_threads';
import {
  documentKindFromBytes,
  type RetrievedSource,
} from '@/lib/pipeline/fetch';
import type { StructuredBlock, StructuredDocument } from './types';

const MAX_PDF_PAGES = 300;
const MAX_EXTRACTED_CHARACTERS = 400_000;
const MAX_DOCX_XML_BYTES = 4 * 1024 * 1024;
const PDF_EXTRACTION_TIMEOUT_MS = 20_000;
const PDF_WORKER_MAX_OLD_GENERATION_MB = 128;

export interface PdfLineItem {
  text: string;
  fontSize?: number;
}

export interface PdfStructuredPage {
  page: number;
  lines: PdfLineItem[];
}

const PDF_STRUCTURED_WORKER_SOURCE = String.raw`
const { parentPort, workerData } = require('node:worker_threads');

function cleanLine(value) {
  return value.replace(/\u0000/g, '').replace(/[ \t]{2,}/g, ' ').trim();
}

(async () => {
  let loadingTask;
  try {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    loadingTask = getDocument({
      data: new Uint8Array(workerData.bytes),
      isEvalSupported: false,
      useSystemFonts: true,
      stopAtErrors: true,
    });
    const pdf = await loadingTask.promise;
    const metadata = await pdf.getMetadata().catch(() => null);
    const metadataTitle =
      typeof metadata?.info?.Title === 'string'
        ? metadata.info.Title.trim()
        : '';
    const pages = [];
    let totalChars = 0;
    const pageLimit = Math.min(pdf.numPages, workerData.maxPages);
    for (let pageNumber = 1; pageNumber <= pageLimit; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        const lines = [];
        let currentText = '';
        let currentMaxFont = 0;
        for (const item of content.items) {
          if (!('str' in item)) continue;
          const str = item.str;
          const height =
            typeof item.height === 'number' && item.height > 0
              ? item.height
              : Array.isArray(item.transform) && typeof item.transform[0] === 'number'
                ? Math.abs(item.transform[0])
                : 0;
          if (height > currentMaxFont) currentMaxFont = height;
          currentText += str;
          if (item.hasEOL) {
            const cleaned = cleanLine(currentText);
            if (cleaned) {
              lines.push({
                text: cleaned,
                ...(currentMaxFont > 0 ? { fontSize: Math.round(currentMaxFont * 10) / 10 } : {}),
              });
              totalChars += cleaned.length;
            }
            currentText = '';
            currentMaxFont = 0;
          } else {
            currentText += ' ';
          }
          if (totalChars >= workerData.maxCharacters) break;
        }
        const trailing = cleanLine(currentText);
        if (trailing) {
          lines.push({
            text: trailing,
            ...(currentMaxFont > 0 ? { fontSize: Math.round(currentMaxFont * 10) / 10 } : {}),
          });
          totalChars += trailing.length;
        }
        if (lines.length > 0) {
          pages.push({ page: pageNumber, lines });
        }
      } finally {
        page.cleanup();
      }
      if (totalChars >= workerData.maxCharacters) break;
    }
    await loadingTask.destroy();
    loadingTask = undefined;
    parentPort.postMessage({ ok: true, metadataTitle, pages });
  } catch (error) {
    if (loadingTask) await loadingTask.destroy().catch(() => undefined);
    parentPort.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
})().catch((error) => {
  parentPort.postMessage({
    ok: false,
    error: error instanceof Error ? error.message : String(error),
  });
});
`;

function normalizeText(value: string): string {
  return value.replace(/\u0000/g, '').replace(/\s+/g, ' ').trim();
}

function decodeXmlEntities(value: string): string {
  return value.replace(
    /&(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi,
    (entity) => {
      const named: Record<string, string> = {
        '&amp;': '&',
        '&lt;': '<',
        '&gt;': '>',
        '&quot;': '"',
        '&apos;': "'",
      };
      const normalized = entity.toLowerCase();
      if (named[normalized]) return named[normalized];
      const hexadecimal = normalized.startsWith('&#x');
      const numeric = Number.parseInt(
        normalized.slice(hexadecimal ? 3 : 2, -1),
        hexadecimal ? 16 : 10,
      );
      return Number.isFinite(numeric)
        ? String.fromCodePoint(numeric)
        : entity;
    },
  );
}

function clampHeadingLevel(raw: number): 1 | 2 | 3 | 4 {
  if (raw <= 1) return 1;
  if (raw === 2) return 2;
  if (raw === 3) return 3;
  return 4;
}

const LEGAL_HEADING_PATTERN =
  /^(?:(?:PART|DIVISION|SUBDIVISION|CHAPTER|SCHEDULE|APPENDIX|ANNEXURE)\s+[A-Z0-9]+(?:\b|[\s—–:-])|(?:Principle|Section|Rule|Standard|Requirement)\s+\d+(?:\.\d+)*\b|\d+(?:\.\d+){0,2}\s+[A-Z][A-Za-z0-9 ,()'’&/—–-]{2,90})$/;

function looksLikeLegalHeading(text: string): boolean {
  if (text.length < 4 || text.length > 120) return false;
  if (/[.?!;]$/.test(text) && !/^(?:PART|SCHEDULE|APPENDIX|ANNEXURE)\b/i.test(text)) {
    return false;
  }
  return LEGAL_HEADING_PATTERN.test(text);
}

export function extractStructuredHtml(
  html: string,
  fallbackTitle: string,
): StructuredDocument {
  const $ = cheerio.load(html);
  const docTitle =
    normalizeText($('h1').first().text()) ||
    normalizeText($('title').first().text()) ||
    fallbackTitle;

  $(
    'script, style, noscript, iframe, svg, nav, header, footer, aside, form, button, [role="navigation"], [role="banner"], [role="contentinfo"], .breadcrumb, .breadcrumbs, .skip-link',
  ).remove();

  const root =
    $('main').first().length > 0
      ? $('main').first()
      : $('article').first().length > 0
        ? $('article').first()
        : $('[role="main"]').first().length > 0
          ? $('[role="main"]').first()
          : $('body').first();

  const blocks: StructuredBlock[] = [];
  const seen = new Set<string>();

  root
    .find('h1, h2, h3, h4, h5, h6, p, li, blockquote, table, dt, dd')
    .each((_, element) => {
      const tag = element.tagName.toLowerCase();
      if (tag === 'p' && $(element).parents('li, blockquote, td, th').length > 0) {
        return;
      }
      if (tag === 'li' && $(element).find('ul, ol').length > 0) {
        const clone = $(element).clone();
        clone.find('ul, ol').remove();
        const text = normalizeText(clone.text());
        if (text.length >= 2) {
          blocks.push({ kind: 'list_item', text });
        }
        return;
      }
      if (tag === 'table') {
        const rows: string[] = [];
        $(element)
          .find('tr')
          .each((__, tr) => {
            const cells = $(tr)
              .find('th, td')
              .map((___, cell) => normalizeText($(cell).text()))
              .get()
              .filter(Boolean);
            if (cells.length > 0) rows.push(cells.join(' | '));
          });
        const tableText = rows.join('\n').trim();
        if (tableText.length >= 4) {
          blocks.push({ kind: 'table', text: tableText });
        }
        return;
      }

      const text = normalizeText($(element).text());
      if (text.length < 2) return;

      if (/^h[1-6]$/.test(tag)) {
        const level = clampHeadingLevel(Number(tag.slice(1)));
        const anchorId =
          $(element).attr('id')?.trim() ||
          $(element).find('[id]').first().attr('id')?.trim() ||
          undefined;
        const key = `h${level}:${text}`;
        if (!seen.has(key)) {
          seen.add(key);
          blocks.push({
            kind: 'heading',
            level,
            text,
            ...(anchorId ? { anchorId } : {}),
          });
        }
        return;
      }

      if (tag === 'blockquote') {
        blocks.push({ kind: 'blockquote', text });
        return;
      }

      if (tag === 'li') {
        blocks.push({ kind: 'list_item', text });
        return;
      }

      if (tag === 'dt') {
        blocks.push({ kind: 'heading', level: 4, text });
        return;
      }

      blocks.push({ kind: 'paragraph', text });
    });

  return {
    title: docTitle || fallbackTitle,
    format: 'html',
    blocks,
  };
}

export function extractStructuredMarkdown(
  markdown: string,
  fallbackTitle: string,
): StructuredDocument {
  const blocks: StructuredBlock[] = [];
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let paragraphLines: string[] = [];
  let inferredTitle = '';

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    const text = normalizeText(paragraphLines.join(' '));
    if (text.length >= 2) {
      blocks.push({ kind: 'paragraph', text });
    }
    paragraphLines = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushParagraph();
      continue;
    }
    if (/^[-*_]{3,}$/.test(trimmed)) {
      flushParagraph();
      continue;
    }
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      flushParagraph();
      const level = clampHeadingLevel(headingMatch[1].length);
      const text = normalizeText(
        headingMatch[2].replace(/\[([^\]]+)\]\([^)]*\)/g, '$1'),
      );
      if (text) {
        if (!inferredTitle && level === 1) inferredTitle = text;
        blocks.push({ kind: 'heading', level, text });
      }
      continue;
    }
    const quoteMatch = trimmed.match(/^>\s*(.+)$/);
    if (quoteMatch) {
      flushParagraph();
      const text = normalizeText(quoteMatch[1]);
      if (text) blocks.push({ kind: 'blockquote', text });
      continue;
    }
    const listMatch = trimmed.match(/^(?:[-*+]|\d+\.)\s+(.+)$/);
    if (listMatch) {
      flushParagraph();
      const text = normalizeText(
        listMatch[1].replace(/\[([^\]]+)\]\([^)]*\)/g, '$1'),
      );
      if (text) blocks.push({ kind: 'list_item', text });
      continue;
    }
    paragraphLines.push(
      trimmed.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1'),
    );
  }
  flushParagraph();

  return {
    title: inferredTitle || fallbackTitle,
    format: 'markdown',
    blocks,
  };
}

function readDocxDocumentXml(bytes: Uint8Array): string {
  const archive = Buffer.from(bytes);
  if (archive.length < 22) {
    throw new Error('DOCX central directory is missing');
  }
  const minimumEocdOffset = Math.max(0, archive.length - 65_557);
  let eocdOffset = -1;
  for (let offset = archive.length - 22; offset >= minimumEocdOffset; offset--) {
    if (archive.readUInt32LE(offset) === 0x06054b50) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('DOCX central directory is missing');

  const entryCount = archive.readUInt16LE(eocdOffset + 10);
  let offset = archive.readUInt32LE(eocdOffset + 16);
  for (let index = 0; index < entryCount; index++) {
    if (
      offset + 46 > archive.length ||
      archive.readUInt32LE(offset) !== 0x02014b50
    ) {
      throw new Error('DOCX central directory is malformed');
    }
    const flags = archive.readUInt16LE(offset + 8);
    const method = archive.readUInt16LE(offset + 10);
    const compressedSize = archive.readUInt32LE(offset + 20);
    const uncompressedSize = archive.readUInt32LE(offset + 24);
    const filenameLength = archive.readUInt16LE(offset + 28);
    const extraLength = archive.readUInt16LE(offset + 30);
    const commentLength = archive.readUInt16LE(offset + 32);
    const localHeaderOffset = archive.readUInt32LE(offset + 42);
    const nameStart = offset + 46;
    const nameEnd = nameStart + filenameLength;
    if (nameEnd > archive.length) throw new Error('DOCX entry name is truncated');
    const filename = archive.subarray(nameStart, nameEnd).toString('utf8');
    offset = nameEnd + extraLength + commentLength;
    if (filename !== 'word/document.xml') continue;
    if ((flags & 0x1) !== 0) throw new Error('Encrypted DOCX is unsupported');
    if (uncompressedSize > MAX_DOCX_XML_BYTES) {
      throw new Error('DOCX document XML exceeds the extraction limit');
    }
    if (
      localHeaderOffset + 30 > archive.length ||
      archive.readUInt32LE(localHeaderOffset) !== 0x04034b50
    ) {
      throw new Error('DOCX document entry is malformed');
    }
    const localNameLength = archive.readUInt16LE(localHeaderOffset + 26);
    const localExtraLength = archive.readUInt16LE(localHeaderOffset + 28);
    const dataStart =
      localHeaderOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > archive.length) {
      throw new Error('DOCX document entry is truncated');
    }
    const compressed = archive.subarray(dataStart, dataEnd);
    const xml =
      method === 0
        ? compressed
        : method === 8
          ? inflateRawSync(compressed, { maxOutputLength: MAX_DOCX_XML_BYTES })
          : null;
    if (!xml) throw new Error(`Unsupported DOCX compression method ${method}`);
    return xml.toString('utf8');
  }
  throw new Error('DOCX does not contain word/document.xml');
}

export function extractStructuredDocxXml(
  xml: string,
  fallbackTitle: string,
): StructuredDocument {
  const blocks: StructuredBlock[] = [];
  let inferredTitle = '';
  const paragraphMatches = xml.match(/<w:p\b[\s\S]*?<\/w:p>/gi) ?? [];

  for (const paraXml of paragraphMatches) {
    const text = normalizeText(
      decodeXmlEntities(
        paraXml
          .replace(/<w:tab\b[^>]*\/?\s*>/gi, ' ')
          .replace(/<w:(?:br|cr)\b[^>]*\/?\s*>/gi, ' ')
          .replace(/<[^>]+>/g, ''),
      ),
    );
    if (!text) continue;

    const styleMatch = paraXml.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/i);
    const styleVal = styleMatch?.[1] ?? '';
    const headingStyle = styleVal.match(/heading\s*(\d+)/i);
    if (headingStyle) {
      const level = clampHeadingLevel(Number(headingStyle[1]));
      if (!inferredTitle && level === 1) inferredTitle = text;
      blocks.push({ kind: 'heading', level, text });
      continue;
    }
    if (/^title$/i.test(styleVal)) {
      if (!inferredTitle) inferredTitle = text;
      blocks.push({ kind: 'heading', level: 1, text });
      continue;
    }
    if (/<w:numPr\b/i.test(paraXml) || /list/i.test(styleVal)) {
      blocks.push({ kind: 'list_item', text });
      continue;
    }
    if (looksLikeLegalHeading(text)) {
      blocks.push({ kind: 'heading', level: 2, text });
      continue;
    }
    blocks.push({ kind: 'paragraph', text });
  }

  return {
    title: inferredTitle || blocks[0]?.text.slice(0, 200) || fallbackTitle,
    format: 'docx',
    blocks,
  };
}

export function extractStructuredPdfPages(
  pages: readonly PdfStructuredPage[],
  fallbackTitle: string,
): StructuredDocument {
  const fontSizes: number[] = [];
  for (const page of pages) {
    for (const line of page.lines) {
      if (typeof line.fontSize === 'number' && line.fontSize > 0) {
        fontSizes.push(line.fontSize);
      }
    }
  }
  fontSizes.sort((a, b) => a - b);
  const medianFont =
    fontSizes.length > 0 ? fontSizes[Math.floor(fontSizes.length / 2)] : 0;

  const blocks: StructuredBlock[] = [];
  let inferredTitle = '';

  for (const page of pages) {
    let buffer: string[] = [];
    const flushBuffer = () => {
      if (buffer.length === 0) return;
      const text = normalizeText(buffer.join(' '));
      if (text.length >= 2) {
        blocks.push({ kind: 'paragraph', text, page: page.page });
      }
      buffer = [];
    };

    for (const line of page.lines) {
      const text = normalizeText(line.text);
      if (!text) {
        flushBuffer();
        continue;
      }
      if (/^(?:page\s+\d+(?:\s+of\s+\d+)?|\d+)$/i.test(text)) {
        continue;
      }

      const isLargeFont =
        medianFont > 0 &&
        typeof line.fontSize === 'number' &&
        line.fontSize >= medianFont * 1.18 &&
        text.length <= 140;

      if (isLargeFont || looksLikeLegalHeading(text)) {
        flushBuffer();
        const level: 1 | 2 | 3 =
          isLargeFont && (line.fontSize ?? 0) >= medianFont * 1.45
            ? 1
            : /^(?:PART|CHAPTER|SCHEDULE)\b/i.test(text)
              ? 1
              : 2;
        if (!inferredTitle && level === 1) inferredTitle = text;
        blocks.push({ kind: 'heading', level, text, page: page.page });
        continue;
      }

      if (/^(?:\(?[a-z0-9]{1,3}\)|[•–-])\s+/i.test(text)) {
        flushBuffer();
        blocks.push({ kind: 'list_item', text, page: page.page });
        continue;
      }

      if (/^\d+(?:\.\d+)*\.?\s+[A-Z]/.test(text) && buffer.length > 0) {
        flushBuffer();
      }
      buffer.push(text);
    }
    flushBuffer();
  }

  return {
    title: inferredTitle || fallbackTitle,
    format: 'pdf',
    blocks,
  };
}

function extractPdfPagesInWorker(
  bytes: Uint8Array,
): Promise<{ metadataTitle: string; pages: PdfStructuredPage[] }> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(PDF_STRUCTURED_WORKER_SOURCE, {
      eval: true,
      workerData: {
        bytes: Uint8Array.from(bytes),
        maxPages: MAX_PDF_PAGES,
        maxCharacters: MAX_EXTRACTED_CHARACTERS,
      },
      resourceLimits: {
        maxOldGenerationSizeMb: PDF_WORKER_MAX_OLD_GENERATION_MB,
        maxYoungGenerationSizeMb: 24,
        codeRangeSizeMb: 16,
        stackSizeMb: 4,
      },
    });
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      void worker.terminate();
      reject(
        new Error(
          `Structured PDF extraction exceeded ${PDF_EXTRACTION_TIMEOUT_MS}ms`,
        ),
      );
    }, PDF_EXTRACTION_TIMEOUT_MS);
    const finish = (cb: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      cb();
    };
    worker.once('message', (msg: unknown) => {
      finish(() => {
        if (
          msg &&
          typeof msg === 'object' &&
          'ok' in msg &&
          msg.ok === true &&
          'pages' in msg &&
          Array.isArray(msg.pages)
        ) {
          resolve({
            metadataTitle:
              'metadataTitle' in msg && typeof msg.metadataTitle === 'string'
                ? msg.metadataTitle
                : '',
            pages: msg.pages as PdfStructuredPage[],
          });
          return;
        }
        const detail =
          msg &&
          typeof msg === 'object' &&
          'error' in msg &&
          typeof msg.error === 'string'
            ? msg.error
            : 'Structured PDF worker returned an invalid payload';
        reject(new Error(detail));
      });
    });
    worker.once('error', (error) => finish(() => reject(error)));
    worker.once('exit', (code) => {
      if (settled) return;
      finish(() =>
        reject(new Error(`Structured PDF worker exited with code ${code}`)),
      );
    });
  });
}

export async function extractStructuredRetrievedSource(
  retrieved: RetrievedSource,
  url: string,
  fallbackTitle: string,
): Promise<StructuredDocument> {
  const linkedSources = retrieved.linkedSources ?? [];
  const target = linkedSources.length > 0 ? linkedSources[0] : retrieved;
  const targetUrl = target.evidence.finalUrl ?? target.evidence.url ?? url;
  const contentType = target.evidence.contentType?.toLowerCase() ?? '';
  const byteKind = target.bytes ? documentKindFromBytes(target.bytes) : null;

  const isPdf =
    contentType.includes('pdf') ||
    /\.pdf(?:$|[?#])/i.test(targetUrl) ||
    byteKind === 'pdf';
  if (isPdf) {
    if (!target.bytes) {
      throw new Error('PDF retrieval did not retain original document bytes');
    }
    const { metadataTitle, pages } = await extractPdfPagesInWorker(target.bytes);
    return extractStructuredPdfPages(pages, metadataTitle || fallbackTitle);
  }

  const isDocx =
    contentType.includes(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ) ||
    /\.docx(?:$|[?#])/i.test(targetUrl) ||
    byteKind === 'docx';
  if (isDocx) {
    if (!target.bytes) {
      throw new Error('DOCX retrieval did not retain original document bytes');
    }
    return extractStructuredDocxXml(readDocxDocumentXml(target.bytes), fallbackTitle);
  }

  const normalizedBody = target.body.replace(/^\uFEFF/, '').trimStart();
  const hasHtmlMarkup =
    /^(?:<!doctype\s+html\b|<html\b|<head\b|<body\b|<main\b|<article\b)/i.test(
      normalizedBody,
    );
  if (contentType === 'text/plain' && !hasHtmlMarkup) {
    return extractStructuredMarkdown(target.body, fallbackTitle);
  }
  return extractStructuredHtml(target.body, fallbackTitle);
}
