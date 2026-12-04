import { getCloudflareContext } from '@opennextjs/cloudflare';
import { NextResponse } from 'next/server';
import {
  assertSameOrigin,
  errorResponse,
  isJsonRequest,
  readFormBody,
  readJsonBody,
} from '@/lib/api';
import { assertOrgRole } from '@/lib/auth';
import { selectPackScope } from '@/lib/catalog';
import { withDb, withDbTransaction } from '@/lib/db';
import {
  extractDocumentFromBytes,
  extractDocumentFromText,
} from '@/lib/document-extract';
import { ValidationError } from '@/lib/errors';
import type { RateLimitBinding } from '@/lib/rate-limit';
import { buildClauseSearchQueries, reviewDocument } from '@/lib/review-engine';
import {
  createDocumentReview,
  listAssessmentReviews,
  listOrgCustomRules,
} from '@/lib/review-store';
import {
  isReviewDocumentType,
  type ClauseSearchHit,
  type ExtractedDocument,
  type ReviewDocumentType,
  type ReviewSearchMode,
} from '@/lib/review-types';
import { getCurrentSession } from '@/lib/session';
import {
  assertAssessmentWritable,
  getOrgAssessmentDetail,
  isUuid,
} from '@/lib/workspace';

interface AuditRateLimitEnv {
  RATE_LIMIT_AUDIT_API?: RateLimitBinding;
}

const DEFAULT_CLAUSE_SEARCH_URL = 'https://policai.org/api/search/clauses';
const CLAUSE_SEARCH_TIMEOUT_MS = 4000;

function clientRateKey(ip: string): string {
  if (!ip.includes(':')) return `ip4:${ip}`;
  const [head, tail = ''] = ip.toLowerCase().split('::');
  const headGroups = head ? head.split(':') : [];
  const tailGroups = tail ? tail.split(':') : [];
  const missing = ip.includes('::') ? 8 - headGroups.length - tailGroups.length : 0;
  const groups = [
    ...headGroups,
    ...Array<string>(Math.max(missing, 0)).fill('0'),
    ...tailGroups,
  ];
  return `ip6:${groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ''))
    .join(':')}`;
}

async function checkAuditApiRateLimit(
  request: Request,
  orgId: string,
): Promise<NextResponse | null> {
  const onWorkers =
    typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';
  if (!onWorkers) return null;
  const limiter = (getCloudflareContext().env as AuditRateLimitEnv).RATE_LIMIT_AUDIT_API;
  if (!limiter) return null;
  const keys = [`audit-api:org:${orgId}`];
  const ip = request.headers.get('cf-connecting-ip')?.trim();
  if (ip) keys.push(`audit-api:${clientRateKey(ip)}`);
  const results = await Promise.all(keys.map((key) => limiter.limit({ key })));
  if (results.every((result) => result.success)) return null;
  return NextResponse.json(
    { error: 'Too many requests. Wait a moment, then try again.' },
    { status: 429, headers: { 'Retry-After': '60' } },
  );
}

function parseDocumentType(raw: unknown): ReviewDocumentType {
  if (raw === undefined || raw === null || raw === '') {
    return 'internal_policy';
  }
  if (isReviewDocumentType(raw)) {
    return raw;
  }
  throw new ValidationError('Invalid documentType.');
}

function inferTextFormat(filename: string | null | undefined): 'txt' | 'md' {
  const normalized = (filename ?? '').trim().toLowerCase();
  if (normalized.endsWith('.md') || normalized.endsWith('.markdown')) {
    return 'md';
  }
  return 'txt';
}

function isFileLike(value: unknown): value is File {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as File).arrayBuffer === 'function' &&
    typeof (value as File).name === 'string'
  );
}

function normalizeClauseHit(raw: unknown): ClauseSearchHit | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const chunkId = typeof record.chunkId === 'string' ? record.chunkId.trim() : '';
  const policyId = typeof record.policyId === 'string' ? record.policyId.trim() : '';
  const locator = typeof record.locator === 'string' ? record.locator.trim() : '';
  const excerpt = typeof record.excerpt === 'string' ? record.excerpt.trim() : '';
  const text = typeof record.text === 'string' ? record.text.trim() : undefined;
  if (!chunkId || !policyId || !locator || (!excerpt && !text)) {
    return null;
  }

  return {
    chunkId,
    policyId,
    policyTitle:
      typeof record.policyTitle === 'string' && record.policyTitle.trim()
        ? record.policyTitle.trim()
        : policyId,
    jurisdiction: typeof record.jurisdiction === 'string' ? record.jurisdiction : undefined,
    policyType: typeof record.policyType === 'string' ? record.policyType : undefined,
    legalForce:
      typeof record.legalForce === 'string' || record.legalForce === null
        ? record.legalForce
        : undefined,
    locator,
    anchorSlug: typeof record.anchorSlug === 'string' ? record.anchorSlug : undefined,
    headingPath: Array.isArray(record.headingPath)
      ? record.headingPath.filter((item): item is string => typeof item === 'string')
      : undefined,
    clauseKind: typeof record.clauseKind === 'string' ? record.clauseKind : undefined,
    excerpt: excerpt || text || '',
    text,
    citation: typeof record.citation === 'string' ? record.citation : undefined,
    sourceUrl: typeof record.sourceUrl === 'string' ? record.sourceUrl : '',
    sourceContentHash:
      typeof record.sourceContentHash === 'string' ? record.sourceContentHash : '',
    chunkHash: typeof record.chunkHash === 'string' ? record.chunkHash : undefined,
    score: typeof record.score === 'number' && Number.isFinite(record.score) ? record.score : 0,
  };
}

async function fetchSemanticClauseHits(
  queries: readonly string[],
  policyIds: readonly string[],
): Promise<{ hits: ClauseSearchHit[]; searchMode: ReviewSearchMode }> {
  if (queries.length === 0) {
    return { hits: [], searchMode: 'lexical' };
  }

  const baseUrl = process.env.POLICAI_CLAUSE_SEARCH_URL?.trim() || DEFAULT_CLAUSE_SEARCH_URL;
  const scopedPolicyIds = policyIds.slice(0, 120);

  const outcomes = await Promise.allSettled(
    queries.map(async (queryText) => {
      const response = await fetch(baseUrl, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          q: queryText,
          ...(scopedPolicyIds.length > 0 ? { policyIds: scopedPolicyIds } : {}),
          limit: 8,
        }),
        signal: AbortSignal.timeout(CLAUSE_SEARCH_TIMEOUT_MS),
      });
      if (!response.ok) {
        return { mode: null as string | null, hits: [] as ClauseSearchHit[] };
      }

      const payload = (await response.json()) as {
        mode?: unknown;
        data?: unknown;
        results?: unknown;
      };
      const rawItems = Array.isArray(payload.data)
        ? payload.data
        : Array.isArray(payload.results)
          ? payload.results
          : [];
      const hits: ClauseSearchHit[] = [];
      for (const item of rawItems) {
        const normalized = normalizeClauseHit(item);
        if (normalized) hits.push(normalized);
      }
      return {
        mode: typeof payload.mode === 'string' ? payload.mode : null,
        hits,
      };
    }),
  );

  const hitsByChunkId = new Map<string, ClauseSearchHit>();
  let sawHybrid = false;
  let sawAnyMode = false;

  for (const outcome of outcomes) {
    if (outcome.status !== 'fulfilled') continue;
    if (outcome.value.mode) {
      sawAnyMode = true;
      if (outcome.value.mode === 'hybrid') sawHybrid = true;
    }
    for (const hit of outcome.value.hits) {
      const existing = hitsByChunkId.get(hit.chunkId);
      if (!existing || hit.score > existing.score) {
        hitsByChunkId.set(hit.chunkId, hit);
      }
    }
  }

  const hits = Array.from(hitsByChunkId.values()).sort((a, b) => b.score - a.score);
  const searchMode: ReviewSearchMode =
    hits.length === 0 ? 'lexical' : sawHybrid || !sawAnyMode ? 'hybrid' : 'lexical';

  return { hits, searchMode };
}

async function parseReviewRequest(request: Request): Promise<{
  documentName: string;
  documentType: ReviewDocumentType;
  extracted: ExtractedDocument;
}> {
  if (isJsonRequest(request)) {
    const body = await readJsonBody(request);
    const documentType = parseDocumentType(body.documentType);
    const title =
      typeof body.title === 'string'
        ? body.title.trim()
        : typeof body.documentName === 'string'
          ? body.documentName.trim()
          : '';
    const filename = typeof body.filename === 'string' ? body.filename.trim() : '';
    const rawContent =
      typeof body.content === 'string'
        ? body.content
        : typeof body.text === 'string'
          ? body.text
          : '';

    const extracted = await extractDocumentFromText({
      documentName: title || filename || undefined,
      text: rawContent,
      sourceFormat: inferTextFormat(filename || title),
    });

    const documentName = (title || extracted.documentName).slice(0, 200);
    return { documentName, documentType, extracted };
  }

  const form = await readFormBody(request);
  const documentType = parseDocumentType(form.get('documentType'));
  const rawTitle = form.get('title') ?? form.get('documentName');
  const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
  const rawFilename = form.get('filename');
  const filename = typeof rawFilename === 'string' ? rawFilename.trim() : '';
  const rawContent = form.get('content') ?? form.get('text');
  const content = typeof rawContent === 'string' ? rawContent : '';
  const uploaded = form.get('file');

  let extracted: ExtractedDocument;
  if (isFileLike(uploaded) && (uploaded.size > 0 || content.trim().length === 0)) {
    const bytes = new Uint8Array(await uploaded.arrayBuffer());
    extracted = await extractDocumentFromBytes({
      fileName: uploaded.name || filename || title || 'document.txt',
      bytes,
      mimeType: uploaded.type,
    });
  } else if (content.trim().length > 0) {
    extracted = await extractDocumentFromText({
      documentName: title || filename || undefined,
      text: content,
      sourceFormat: inferTextFormat(filename || title),
    });
  } else {
    throw new ValidationError('Provide either a document file or pasted document content.');
  }

  const documentName = (title || extracted.documentName).slice(0, 200);
  return { documentName, documentType, extracted };
}

export async function GET(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> },
) {
  try {
    const session = await getCurrentSession();
    assertOrgRole(session, 'viewer');

    const limited = await checkAuditApiRateLimit(request, session.activeOrg.id);
    if (limited) return limited;

    const { assessmentId } = await context.params;
    if (!isUuid(assessmentId)) {
      return NextResponse.json({ error: 'Assessment not found.' }, { status: 404 });
    }

    const reviews = await withDb(async (query) => {
      const check = await query<{ id: string }>(
        `SELECT id FROM assessments WHERE id = $1 AND org_id = $2`,
        [assessmentId, session.activeOrg.id],
      );
      if (!check.rows[0]) return null;
      return listAssessmentReviews(query, {
        orgId: session.activeOrg.id,
        assessmentId,
      });
    });

    if (reviews === null) {
      return NextResponse.json({ error: 'Assessment not found.' }, { status: 404 });
    }

    return NextResponse.json({ reviews });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ assessmentId: string }> },
) {
  try {
    assertSameOrigin(request);

    const session = await getCurrentSession();
    assertOrgRole(session, 'contributor');

    const limited = await checkAuditApiRateLimit(request, session.activeOrg.id);
    if (limited) return limited;

    const { assessmentId } = await context.params;
    const parsed = await parseReviewRequest(request);

    if (!isUuid(assessmentId)) {
      return NextResponse.json({ error: 'Assessment not found.' }, { status: 404 });
    }

    const loaded = await withDb(async (query) => {
      const detail = await getOrgAssessmentDetail(query, {
        orgId: session.activeOrg.id,
        assessmentId,
      });
      if (!detail) return null;
      assertAssessmentWritable(detail.assessment.status);
      const customRules = await listOrgCustomRules(query, {
        orgId: session.activeOrg.id,
        enabledOnly: true,
      });
      return { detail, customRules };
    });

    if (!loaded) {
      return NextResponse.json({ error: 'Assessment not found.' }, { status: 404 });
    }

    const scoped = selectPackScope(loaded.detail.catalog, {
      packKind: 'organisation_pack',
      audiences: loaded.detail.assessment.audiences,
      jurisdictions: loaded.detail.assessment.jurisdictions,
      policyIds: loaded.detail.assessment.selectedPolicyIds,
    });

    const policiesById = new Map(
      loaded.detail.catalog.policies.map((policy) => [policy.id, policy]),
    );

    const queries = buildClauseSearchQueries(parsed.extracted.paragraphs, 3);
    const clauseSearch = await fetchSemanticClauseHits(
      queries,
      scoped.policies.map((policy) => policy.id),
    );

    const reviewOutput = reviewDocument({
      paragraphs: parsed.extracted.paragraphs,
      obligations: scoped.obligations,
      policiesById,
      customRules: loaded.customRules,
      clauseHits: clauseSearch.hits,
      searchMode: clauseSearch.searchMode,
    });

    const review = await withDbTransaction((query) =>
      createDocumentReview(query, {
        orgId: session.activeOrg.id,
        assessmentId,
        actorUserId: session.user.id,
        actorEmail: session.user.email,
        actorRole: session.role,
        documentName: parsed.documentName,
        documentType: parsed.documentType,
        sourceFormat: parsed.extracted.sourceFormat,
        documentHash: parsed.extracted.documentHash,
        wordCount: parsed.extracted.wordCount,
        paragraphCount: parsed.extracted.paragraphs.length,
        searchMode: reviewOutput.searchMode,
        findings: reviewOutput.findings,
      }),
    );

    if (!review) {
      return NextResponse.json({ error: 'Assessment not found.' }, { status: 404 });
    }

    return NextResponse.json({ review }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
