export const REPRODUCTION_TIERS = ['verbatim_full', 'pinpoint_excerpt'] as const;

export type ReproductionTier = (typeof REPRODUCTION_TIERS)[number];

export const CHUNK_BUNDLE_ORIGINS = ['source_document', 'verified_clauses'] as const;

export type ChunkBundleOrigin = (typeof CHUNK_BUNDLE_ORIGINS)[number];

export const CLAUSE_KINDS = [
  'obligation',
  'prohibition',
  'definition',
  'scope',
  'exception',
  'guidance',
  'governance',
  'procedural',
  'background',
] as const;

export type ClauseKind = (typeof CLAUSE_KINDS)[number];

export interface StructuredBlock {
  kind: 'heading' | 'paragraph' | 'list_item' | 'blockquote' | 'table';
  text: string;
  level?: 1 | 2 | 3 | 4;
  anchorId?: string;
  page?: number;
}

export interface StructuredDocument {
  title: string;
  format: 'html' | 'markdown' | 'pdf' | 'docx' | 'text';
  blocks: StructuredBlock[];
}

export interface ChunkReuseOverride {
  match: { policyId?: string; host?: string };
  allowVerbatim: boolean;
  licenceLabel: string;
  licenceUrl: string;
  rationale: string;
  approvedBy: string;
  approvedAt: string;
}

export interface ChunkSummary {
  text: string;
  method: 'ai';
  model: string;
  generatedAt: string;
}

export interface PolicyChunk {
  id: string;
  policyId: string;
  sequence: number;
  sourceUrl: string;
  sourceContentHash: string;
  chunkHash: string;
  reproductionTier: ReproductionTier;
  origin?: ChunkBundleOrigin;
  licenceLabel: string;
  headingPath: string[];
  locator: string;
  anchorSlug: string;
  pageRange?: [number, number];
  clauseKind: ClauseKind;
  themes: string[];
  excerpt: string;
  text?: string;
  summary?: ChunkSummary;
  tokenEstimate: number;
}

export interface PolicyChunkBundle {
  schemaVersion: 1;
  policyId: string;
  policyTitle: string;
  jurisdiction: string;
  policyType: string;
  legalForce: string | null;
  sourceUrl: string;
  sourceContentHash: string;
  reproductionTier: ReproductionTier;
  origin?: ChunkBundleOrigin;
  licenceLabel: string;
  licenceUrl?: string;
  generatedAt: string;
  chunkCount: number;
  chunks: PolicyChunk[];
}

export interface ChunkOutlineEntry {
  chunkId: string;
  anchorSlug: string;
  locator: string;
  headingPath: string[];
  clauseKind: ClauseKind;
}

export interface ChunkManifestEntry {
  policyId: string;
  sourceContentHash: string;
  reproductionTier: ReproductionTier;
  origin?: ChunkBundleOrigin;
  licenceLabel: string;
  chunkCount: number;
  generatedAt: string;
  outline: ChunkOutlineEntry[];
}

export interface ChunksManifest {
  schemaVersion: 1;
  generatedAt: string;
  embeddingModel: string;
  embeddingDimensions: number;
  entries: ChunkManifestEntry[];
}

export interface ChunkDiffChange {
  locator: string;
  headingPath: string[];
  previousChunkHash?: string;
  newChunkHash?: string;
  previousExcerpt?: string;
  newExcerpt?: string;
}

export interface PolicyChunkDiff {
  policyId: string;
  previousSourceHash: string;
  newSourceHash: string;
  generatedAt: string;
  added: ChunkDiffChange[];
  removed: ChunkDiffChange[];
  modified: ChunkDiffChange[];
}

export interface ChunkDiffsFile {
  schemaVersion: 1;
  generatedAt: string;
  diffs: Record<string, PolicyChunkDiff>;
}
