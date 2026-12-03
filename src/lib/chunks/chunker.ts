import { createHash } from 'node:crypto';
import {
  boundPinpointExcerpt,
  sanitizeBundleForPublic,
  type ResolvedReproductionPolicy,
} from './licence';
import type {
  ChunkManifestEntry,
  ClauseKind,
  PolicyChunk,
  PolicyChunkBundle,
  StructuredBlock,
  StructuredDocument,
} from './types';

export interface ChunkerOptions {
  targetTokens?: number;
  maxTokens?: number;
}

export interface ChunkDocumentInput {
  policyId: string;
  policyTitle: string;
  jurisdiction: string;
  policyType: string;
  legalForce: string | null;
  themes: readonly string[];
  sourceUrl: string;
  sourceContentHash: string;
  reproduction: ResolvedReproductionPolicy;
  document: StructuredDocument;
  generatedAt?: string;
  options?: ChunkerOptions;
}

export interface ChunkEmbeddingInput {
  chunkId: string;
  policyId: string;
  contextualText: string;
}

export interface ChunkedDocumentResult {
  privateBundle: PolicyChunkBundle;
  publicBundle: PolicyChunkBundle;
  embeddingInputs: ChunkEmbeddingInput[];
  manifestEntry: ChunkManifestEntry;
}

const DEFAULT_TARGET_TOKENS = 420;
const DEFAULT_MAX_TOKENS = 620;

export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

export function normalizeChunkText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function computeChunkHash(text: string): string {
  return createHash('sha256').update(normalizeChunkText(text)).digest('hex');
}

export function slugifyAnchor(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'clause';
}

export function inferClauseKind(
  text: string,
  headingPath: readonly string[],
  legalForce?: string | null,
): ClauseKind {
  const headingJoined = headingPath.join(' ').toLowerCase();
  const leafHeading = (headingPath[headingPath.length - 1] ?? '').trim().toLowerCase();
  const sample = text.toLowerCase();
  const isNonBindingGuidance = legalForce === 'guidance' || legalForce === 'voluntary';

  if (/\b(?:definition|definitions|glossary|interpretation|meaning of)\b/.test(headingJoined) || /\bmeans\b/.test(sample.slice(0, 140))) {
    return 'definition';
  }
  if (/\b(?:scope|application|who this applies to|commencement|purpose)\b/.test(headingJoined) || /\bapplies to all\b/.test(sample)) {
    return 'scope';
  }
  if (!isNonBindingGuidance) {
    if (/\b(?:must not|shall not|prohibited|forbidden|may not|is not permitted|do not enter)\b/.test(sample)) {
      return 'prohibition';
    }
    if (/\b(?:except|exception|exemption|does not apply|subject to|unless)\b/.test(sample) && /\b(?:apply|applies|requirement|prohibition|exempt)\b/.test(sample)) {
      return 'exception';
    }
    if (
      leafHeading !== 'overview' &&
      leafHeading !== 'introduction' &&
      leafHeading !== 'background' &&
      leafHeading !== 'summary' &&
      /\b(?:must|shall|required to|mandatory|is required|obliged to)\b/.test(sample)
    ) {
      return 'obligation';
    }
  }
  if (/\b(?:governance|accountability|oversight|risk assessment|assurance|audit|register)\b/.test(headingJoined)) {
    return 'governance';
  }
  if (/\b(?:procedure|process|filing|affidavit|submission|leave of the court|disclosure)\b/.test(headingJoined)) {
    return 'procedural';
  }
  if (leafHeading === 'overview' || leafHeading === 'introduction' || leafHeading === 'background' || leafHeading === 'summary') {
    return 'background';
  }
  if (isNonBindingGuidance || /\b(?:should|recommended|best practice|guidance|consider|encouraged)\b/.test(sample)) {
    return 'guidance';
  }
  return 'background';
}

function extractInlineLocator(text: string): string | null {
  const trimmed = text.trim();
  const appMatch = trimmed.match(/^(APP\s+\d+(?:\.\d+)*)\b/i);
  if (appMatch) return appMatch[1].toUpperCase();

  const partMatch = trimmed.match(
    /^((?:Part|Division|Schedule|Chapter|Section|Clause|Rule|Principle|Standard)\s+[A-Z0-9]+(?:\.[A-Z0-9]+)*)\b/i,
  );
  if (partMatch) return partMatch[1];

  const bracketPara = trimmed.match(/^\[(\d+(?:\.\d+)*)\]\s+/);
  if (bracketPara) return `Paragraph ${bracketPara[1]}`;

  const numbered = trimmed.match(/^(\d+(?:\.\d+){0,2})[.)]?\s+[A-Z]/);
  if (numbered) {
    return numbered[1].includes('.') ? `Clause ${numbered[1]}` : `Paragraph ${numbered[1]}`;
  }
  return null;
}

function buildLocator(
  headingPath: readonly string[],
  firstBlockText: string,
  pageRange: [number, number] | undefined,
  sequence: number,
): string {
  const inline = extractInlineLocator(firstBlockText);
  const leafHeading = headingPath.at(-1);
  const pagePrefix = pageRange
    ? pageRange[0] === pageRange[1]
      ? `Page ${pageRange[0]}`
      : `Pages ${pageRange[0]}–${pageRange[1]}`
    : null;

  if (inline && leafHeading && !leafHeading.toLowerCase().includes(inline.toLowerCase())) {
    return `${leafHeading} — ${inline}`;
  }
  if (inline) return pagePrefix ? `${pagePrefix}, ${inline}` : inline;
  if (leafHeading) return pagePrefix ? `${pagePrefix}, ${leafHeading}` : leafHeading;
  if (pagePrefix) return `${pagePrefix}, Section ${sequence + 1}`;
  return `Section ${sequence + 1}`;
}

function splitLongText(text: string, maxTokens: number): string[] {
  if (estimateTokens(text) <= maxTokens) return [text];
  const sentences = text.match(/[^.!?]+(?:[.!?]+(?:\s+|$)|$)/g) ?? [text];
  const parts: string[] = [];
  let current: string[] = [];
  let currentTokens = 0;

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;
    const sentenceTokens = estimateTokens(sentence);
    if (current.length > 0 && currentTokens + sentenceTokens > maxTokens) {
      parts.push(current.join(' '));
      const overlap = current.at(-1);
      current = overlap && estimateTokens(overlap) < Math.floor(maxTokens / 3) ? [overlap] : [];
      currentTokens = current.reduce((sum, s) => sum + estimateTokens(s), 0);
    }
    if (sentenceTokens > maxTokens) {
      const charLimit = maxTokens * 4;
      for (let i = 0; i < sentence.length; i += charLimit) {
        parts.push(sentence.slice(i, i + charLimit).trim());
      }
      current = [];
      currentTokens = 0;
      continue;
    }
    current.push(sentence);
    currentTokens += sentenceTokens;
  }
  if (current.length > 0) parts.push(current.join(' '));
  return parts;
}

interface PendingGroup {
  headingPath: string[];
  anchorHint?: string;
  blocks: StructuredBlock[];
}

export function chunkStructuredDocument(
  input: ChunkDocumentInput,
): ChunkedDocumentResult {
  const targetTokens = input.options?.targetTokens ?? DEFAULT_TARGET_TOKENS;
  const maxTokens = input.options?.maxTokens ?? DEFAULT_MAX_TOKENS;
  const generatedAt = input.generatedAt ?? new Date().toISOString();

  const headingStack: Array<{ level: number; text: string }> = [];
  let currentAnchorHint: string | undefined;
  const groups: PendingGroup[] = [];
  let activeGroup: PendingGroup | null = null;

  const flushGroup = () => {
    if (activeGroup && activeGroup.blocks.length > 0) {
      groups.push(activeGroup);
    }
    activeGroup = null;
  };

  for (const block of input.document.blocks) {
    if (block.kind === 'heading') {
      flushGroup();
      const level = block.level ?? 2;
      while (
        headingStack.length > 0 &&
        headingStack[headingStack.length - 1].level >= level
      ) {
        headingStack.pop();
      }
      headingStack.push({ level, text: block.text });
      currentAnchorHint = block.anchorId;
      continue;
    }

    const activePath = headingStack.map((item) => item.text);
    const activeTokens = activeGroup
      ? activeGroup.blocks.reduce((sum, b) => sum + estimateTokens(b.text), 0)
      : 0;
    const blockTokens = estimateTokens(block.text);

    if (
      activeGroup &&
      activeTokens + blockTokens > targetTokens &&
      activeTokens >= Math.floor(targetTokens * 0.45)
    ) {
      flushGroup();
    }

    if (!activeGroup) {
      activeGroup = {
        headingPath: activePath,
        anchorHint: currentAnchorHint,
        blocks: [],
      };
      currentAnchorHint = undefined;
    }
    activeGroup.blocks.push(block);
  }
  flushGroup();

  const usedSlugs = new Map<string, number>();
  const privateChunks: PolicyChunk[] = [];
  const embeddingInputs: ChunkEmbeddingInput[] = [];

  for (const group of groups) {
    const pages = group.blocks
      .map((b) => b.page)
      .filter((p): p is number => typeof p === 'number');
    const pageRange: [number, number] | undefined =
      pages.length > 0 ? [Math.min(...pages), Math.max(...pages)] : undefined;

    const joinedText = group.blocks
      .map((b) => (b.kind === 'list_item' ? `- ${b.text}` : b.text))
      .join('\n\n')
      .trim();
    if (!joinedText) continue;

    const segments = splitLongText(joinedText, maxTokens);
    for (let segIdx = 0; segIdx < segments.length; segIdx++) {
      const fullText = segments[segIdx];
      const sequence = privateChunks.length;
      const baseLocator = buildLocator(
        group.headingPath,
        segIdx === 0 ? group.blocks[0].text : fullText,
        pageRange,
        sequence,
      );
      const locator =
        segments.length > 1 ? `${baseLocator} (part ${segIdx + 1})` : baseLocator;

      const rawSlug = slugifyAnchor(group.anchorHint ?? locator);
      const count = (usedSlugs.get(rawSlug) ?? 0) + 1;
      usedSlugs.set(rawSlug, count);
      const anchorSlug = count === 1 ? rawSlug : `${rawSlug}-${count}`;
      const id = `${input.policyId}::${anchorSlug}`;
      const chunkHash = computeChunkHash(fullText);
      const clauseKind = inferClauseKind(fullText, group.headingPath, input.legalForce);
      const excerpt = boundPinpointExcerpt(fullText);

      const chunk: PolicyChunk = {
        id,
        policyId: input.policyId,
        sequence,
        sourceUrl: input.sourceUrl,
        sourceContentHash: input.sourceContentHash,
        chunkHash,
        reproductionTier: input.reproduction.tier,
        licenceLabel: input.reproduction.licenceLabel,
        headingPath: [...group.headingPath],
        locator,
        anchorSlug,
        ...(pageRange ? { pageRange } : {}),
        clauseKind,
        themes: [...input.themes],
        excerpt,
        text: fullText,
        tokenEstimate: estimateTokens(fullText),
      };
      privateChunks.push(chunk);

      const headerParts = [
        input.jurisdiction.toUpperCase(),
        input.policyTitle,
        input.legalForce ?? input.policyType,
        ...(group.headingPath.length > 0 ? [group.headingPath.join(' > ')] : []),
        locator,
      ];
      embeddingInputs.push({
        chunkId: id,
        policyId: input.policyId,
        contextualText: `[${headerParts.join(' | ')}]\n\n${fullText}`,
      });
    }
  }

  const privateBundle: PolicyChunkBundle = {
    schemaVersion: 1,
    policyId: input.policyId,
    policyTitle: input.policyTitle,
    jurisdiction: input.jurisdiction,
    policyType: input.policyType,
    legalForce: input.legalForce,
    sourceUrl: input.sourceUrl,
    sourceContentHash: input.sourceContentHash,
    reproductionTier: input.reproduction.tier,
    origin: 'source_document',
    licenceLabel: input.reproduction.licenceLabel,
    ...(input.reproduction.licenceUrl
      ? { licenceUrl: input.reproduction.licenceUrl }
      : {}),
    generatedAt,
    chunkCount: privateChunks.length,
    chunks: privateChunks,
  };

  const publicBundle = sanitizeBundleForPublic(privateBundle);

  const manifestEntry: ChunkManifestEntry = {
    policyId: input.policyId,
    sourceContentHash: input.sourceContentHash,
    reproductionTier: input.reproduction.tier,
    origin: 'source_document',
    licenceLabel: input.reproduction.licenceLabel,
    chunkCount: publicBundle.chunkCount,
    generatedAt,
    outline: publicBundle.chunks.map((chunk) => ({
      chunkId: chunk.id,
      anchorSlug: chunk.anchorSlug,
      locator: chunk.locator,
      headingPath: chunk.headingPath,
      clauseKind: chunk.clauseKind,
    })),
  };

  return {
    privateBundle,
    publicBundle,
    embeddingInputs,
    manifestEntry,
  };
}
