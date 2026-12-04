import type { AuditCatalogPolicy, AuditObligation } from './catalog';
import {
  computeReviewSummaryCounts,
  getReviewSeverityOrder,
  type ClauseSearchHit,
  type DocumentParagraph,
  type DocumentReviewOutput,
  type FindingSourceKind,
  type OrgCustomRule,
  type ReviewFindingDraft,
  type ReviewSearchMode,
  type ReviewSeverity,
} from './review-types';

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'are',
  'was',
  'were',
  'will',
  'have',
  'has',
  'had',
  'into',
  'when',
  'where',
  'which',
  'their',
  'they',
  'them',
  'there',
  'these',
  'those',
  'about',
  'above',
  'after',
  'before',
  'under',
  'over',
  'such',
  'than',
  'then',
  'also',
  'only',
  'other',
  'some',
  'each',
  'both',
  'more',
  'most',
  'must',
  'should',
  'shall',
  'may',
  'can',
  'could',
  'would',
  'might',
  'not',
  'any',
  'all',
  'use',
  'used',
  'using',
  'uses',
  'system',
  'systems',
  'tool',
  'tools',
  'policy',
  'document',
  'draft',
  'organisation',
  'organization',
  'entity',
  'entities',
  'staff',
  'users',
  'user',
]);

const PROHIBITION_MODALITIES = new Set(['prohibited', 'must_not', 'should_not']);
const MANDATORY_MODALITIES = new Set(['prohibited', 'must_not', 'must']);
const ADVISORY_MODALITIES = new Set(['should', 'should_not', 'will']);

const PROHIBITION_CUE_RE =
  /\b(must not|shall not|prohibit(?:ed|s|ing)?|forbid(?:den|s)?|ban(?:ned|s)?|never|do not|not permitted|not allowed|strictly restricted|restricted from)\b/i;

const PERMISSIVE_CUE_RE =
  /\b(may freely|allowed to|permitted to|can freely|without restriction|without prior approval|no approval required|encouraged to|free to upload|free to enter|may enter|may upload|may paste|may use|can enter|can upload|can paste|can generate|may generate)\b/i;

const CONTROL_COMMITMENT_RE =
  /\b(must|shall|required to|will|ensure|verify|verification|review(?:ed|ing)?|disclos(?:e|ed|ing|ure)|document(?:ed|ation)?|approv(?:e|ed|al)|maintain|record(?:ed|ing)?|log(?:ged|ging)?|assess(?:ed|ment)?|notif(?:y|ied|ication)|obtain|establish|implement(?:ed|ation)?|audit(?:ed|ing)?|monitor(?:ed|ing)?|prohibit(?:ed)?|restrict(?:ed)?|human oversight|human review)\b/i;

const SOURCE_KIND_ORDER: Readonly<Record<FindingSourceKind, number>> = {
  obligation: 0,
  custom_rule: 1,
  semantic_clause: 2,
};

export interface ReviewDocumentInput {
  paragraphs: readonly DocumentParagraph[];
  obligations: readonly AuditObligation[];
  policiesById:
    | Readonly<Record<string, AuditCatalogPolicy>>
    | ReadonlyMap<string, AuditCatalogPolicy>;
  customRules?: readonly OrgCustomRule[];
  clauseHits?: readonly ClauseSearchHit[];
  searchMode?: ReviewSearchMode;
  maxFindings?: number;
}

interface IndexedParagraph {
  paragraph: DocumentParagraph;
  lower: string;
  stems: Set<string>;
  hasProhibitionCue: boolean;
  hasPermissiveCue: boolean;
  hasControlCue: boolean;
}

interface ParagraphMatch {
  indexed: IndexedParagraph;
  score: number;
  matchedTerms: number;
  totalTerms: number;
  coverage: number;
  phraseMatches: number;
}

function stemToken(token: string): string {
  if (token.length <= 4) return token;
  if (token.endsWith('ations') && token.length > 8) return token.slice(0, -6);
  if (token.endsWith('ation') && token.length > 7) return token.slice(0, -5);
  if (token.endsWith('ments') && token.length > 7) return token.slice(0, -5);
  if (token.endsWith('ment') && token.length > 6) return token.slice(0, -4);
  if (token.endsWith('ings') && token.length > 6) return token.slice(0, -4);
  if (token.endsWith('ing') && token.length > 5) return token.slice(0, -3);
  if (token.endsWith('ies') && token.length > 5) return `${token.slice(0, -3)}y`;
  if (token.endsWith('ed') && token.length > 5) return token.slice(0, -2);
  if (token.endsWith('es') && token.length > 5) return token.slice(0, -2);
  if (token.endsWith('s') && !token.endsWith('ss') && token.length > 4) {
    return token.slice(0, -1);
  }
  return token;
}

function extractStems(text: string): string[] {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .flatMap((part) => (part.includes('-') ? [part, ...part.split('-')] : [part]))
    .map((part) => part.replace(/^-+|-+$/g, ''))
    .filter((part) => part.length >= 3 && !STOP_WORDS.has(part));

  const unique = new Set<string>();
  for (const token of tokens) {
    unique.add(stemToken(token));
  }
  return Array.from(unique);
}

function truncateExcerpt(text: string, maxLength = 320): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLength) return collapsed;
  return `${collapsed.slice(0, maxLength - 1).trimEnd()}…`;
}

function resolvePolicy(
  policiesById: ReviewDocumentInput['policiesById'],
  policyId: string,
): AuditCatalogPolicy | undefined {
  if (policiesById instanceof Map) {
    return policiesById.get(policyId);
  }
  return (policiesById as Readonly<Record<string, AuditCatalogPolicy>>)[policyId];
}

function indexParagraphs(paragraphs: readonly DocumentParagraph[]): IndexedParagraph[] {
  return paragraphs.map((paragraph) => {
    const lower = paragraph.text.toLowerCase();
    return {
      paragraph,
      lower,
      stems: new Set(extractStems(paragraph.text)),
      hasProhibitionCue: PROHIBITION_CUE_RE.test(lower),
      hasPermissiveCue: PERMISSIVE_CUE_RE.test(lower),
      hasControlCue: CONTROL_COMMITMENT_RE.test(lower),
    };
  });
}

function findBestParagraphMatch(
  indexedParagraphs: readonly IndexedParagraph[],
  terms: readonly string[],
  phrases: readonly string[],
): ParagraphMatch | null {
  if (indexedParagraphs.length === 0 || (terms.length === 0 && phrases.length === 0)) {
    return null;
  }

  let best: ParagraphMatch | null = null;
  const normalizedPhrases = phrases
    .map((phrase) => phrase.trim().toLowerCase())
    .filter((phrase) => phrase.length >= 3);

  for (const indexed of indexedParagraphs) {
    let matchedTerms = 0;
    for (const term of terms) {
      if (indexed.stems.has(term)) {
        matchedTerms += 1;
      }
    }

    let phraseMatches = 0;
    for (const phrase of normalizedPhrases) {
      if (indexed.lower.includes(phrase)) {
        phraseMatches += 1;
      }
    }

    if (matchedTerms === 0 && phraseMatches === 0) continue;

    const totalTerms = Math.max(terms.length, 1);
    const coverage = matchedTerms / totalTerms;
    const score = phraseMatches * 3 + matchedTerms + coverage * 2;

    if (
      !best ||
      score > best.score ||
      (score === best.score &&
        indexed.paragraph.paragraphNumber < best.indexed.paragraph.paragraphNumber)
    ) {
      best = {
        indexed,
        score,
        matchedTerms,
        totalTerms,
        coverage,
        phraseMatches,
      };
    }
  }

  return best;
}

function evaluateObligation(
  obligation: AuditObligation,
  parentPolicy: AuditCatalogPolicy | undefined,
  indexedParagraphs: readonly IndexedParagraph[],
): ReviewFindingDraft | null {
  const actionStems = extractStems(
    [obligation.action, ...obligation.topics, ...obligation.conditions].join(' '),
  );
  const quoteStems = extractStems(obligation.source.quote).slice(0, 12);
  const combinedTerms = Array.from(new Set([...actionStems, ...quoteStems]));
  const topicPhrases = obligation.topics
    .map((topic) => topic.replace(/[-_]+/g, ' ').trim())
    .filter((topic) => topic.length >= 4);

  const match = findBestParagraphMatch(indexedParagraphs, combinedTerms, topicPhrases);
  const isProhibition = PROHIBITION_MODALITIES.has(obligation.modality);
  const isMandatory = MANDATORY_MODALITIES.has(obligation.modality);
  const isAdvisory = ADVISORY_MODALITIES.has(obligation.modality);

  const policyTitle = parentPolicy?.title ?? obligation.policyId;
  const sourceUrl = obligation.source.url || parentPolicy?.sourceUrl || '';
  const sourceContentHash =
    obligation.source.contentHash || parentPolicy?.sourceContentHash || '';
  const locatorLabel = obligation.source.locator || 'Cited clause';

  const strongMatch =
    match !== null &&
    (match.phraseMatches >= 1 || match.matchedTerms >= 3 || match.coverage >= 0.4);
  const partialMatch =
    match !== null &&
    (match.phraseMatches >= 1 || match.matchedTerms >= 2 || match.coverage >= 0.22);

  let severity: ReviewSeverity;
  let rationale: string;
  let suggestedAction: string;
  let matchedExcerpt = '';
  let paragraphNumber: number | null = null;

  if (isProhibition) {
    if (match && partialMatch && match.indexed.hasPermissiveCue && !match.indexed.hasProhibitionCue) {
      severity = 'attention_required';
      matchedExcerpt = truncateExcerpt(match.indexed.paragraph.text);
      paragraphNumber = match.indexed.paragraph.paragraphNumber;
      rationale = `Paragraph ${paragraphNumber} uses permissive language on a subject covered by a prohibition or restriction in ${policyTitle} (${locatorLabel}).`;
      suggestedAction = `Review paragraph ${paragraphNumber} against ${locatorLabel}, revise internal drafting or document approved controls, and route to the Gap Register if remediation is required.`;
    } else if (match && strongMatch && match.indexed.hasProhibitionCue) {
      severity = 'addressed_in_draft';
      matchedExcerpt = truncateExcerpt(match.indexed.paragraph.text);
      paragraphNumber = match.indexed.paragraph.paragraphNumber;
      rationale = `Paragraph ${paragraphNumber} includes restrictive language aligned with the subject matter of ${policyTitle} (${locatorLabel}).`;
      suggestedAction = `Confirm operational controls match paragraph ${paragraphNumber} and record auditor evidence in the assessment register.`;
    } else if (match && partialMatch) {
      severity = 'review_recommended';
      matchedExcerpt = truncateExcerpt(match.indexed.paragraph.text);
      paragraphNumber = match.indexed.paragraph.paragraphNumber;
      rationale = `Paragraph ${paragraphNumber} touches the topic of ${policyTitle} (${locatorLabel}), but does not clearly state the required restriction.`;
      suggestedAction = `Verify whether paragraph ${paragraphNumber} needs explicit guardrails or exceptions to reflect ${locatorLabel}.`;
    } else if (isMandatory) {
      severity = 'attention_required';
      rationale = `Draft does not appear to address this scoped restriction from ${policyTitle} (${locatorLabel}).`;
      suggestedAction = `Add explicit internal rules addressing ${locatorLabel} or route this obligation to the Gap Register with an owner and due date.`;
    } else {
      severity = 'review_recommended';
      rationale = `Advisory restriction in ${policyTitle} (${locatorLabel}) is not visibly covered in this draft.`;
      suggestedAction = `Consider adding internal guidance reflecting ${locatorLabel} or document why it is out of scope for this document.`;
    }
  } else if (isMandatory) {
    if (match && strongMatch && match.indexed.hasControlCue) {
      severity = 'addressed_in_draft';
      matchedExcerpt = truncateExcerpt(match.indexed.paragraph.text);
      paragraphNumber = match.indexed.paragraph.paragraphNumber;
      rationale = `Paragraph ${paragraphNumber} contains control language addressing ${policyTitle} (${locatorLabel}).`;
      suggestedAction = `Verify paragraph ${paragraphNumber} covers all conditions in ${locatorLabel} and attach operational evidence for auditor sign-off.`;
    } else if (match && partialMatch) {
      severity = 'review_recommended';
      matchedExcerpt = truncateExcerpt(match.indexed.paragraph.text);
      paragraphNumber = match.indexed.paragraph.paragraphNumber;
      rationale = `Paragraph ${paragraphNumber} partially references concepts from ${policyTitle} (${locatorLabel}), but lacks explicit operational detail.`;
      suggestedAction = `Expand paragraph ${paragraphNumber} to clarify responsibilities, conditions, and verification steps for ${locatorLabel}.`;
    } else {
      severity = 'attention_required';
      rationale = `Draft does not appear to cover this scoped obligation from ${policyTitle} (${locatorLabel}).`;
      suggestedAction = `Draft internal policy controls for ${locatorLabel} and route to the Gap Register to track remediation.`;
    }
  } else if (isAdvisory) {
    if (match && strongMatch && match.indexed.hasControlCue) {
      severity = 'addressed_in_draft';
      matchedExcerpt = truncateExcerpt(match.indexed.paragraph.text);
      paragraphNumber = match.indexed.paragraph.paragraphNumber;
      rationale = `Paragraph ${paragraphNumber} addresses recommended practice from ${policyTitle} (${locatorLabel}).`;
      suggestedAction = `Confirm operational practice aligns with paragraph ${paragraphNumber} and record supporting evidence.`;
    } else if (match && partialMatch) {
      severity = 'review_recommended';
      matchedExcerpt = truncateExcerpt(match.indexed.paragraph.text);
      paragraphNumber = match.indexed.paragraph.paragraphNumber;
      rationale = `Paragraph ${paragraphNumber} partially overlaps with guidance in ${policyTitle} (${locatorLabel}).`;
      suggestedAction = `Review paragraph ${paragraphNumber} against ${locatorLabel} to decide whether additional detail is needed.`;
    } else {
      severity = 'review_recommended';
      rationale = `Recommended practice in ${policyTitle} (${locatorLabel}) is not visibly addressed in this draft.`;
      suggestedAction = `Review whether ${locatorLabel} should be incorporated into this draft or documented as outside scope.`;
    }
  } else {
    if (!match || !partialMatch) {
      return null;
    }
    severity = strongMatch && match.indexed.hasControlCue ? 'addressed_in_draft' : 'review_recommended';
    matchedExcerpt = truncateExcerpt(match.indexed.paragraph.text);
    paragraphNumber = match.indexed.paragraph.paragraphNumber;
    rationale = `Paragraph ${paragraphNumber} intersects with permissive provision ${policyTitle} (${locatorLabel}).`;
    suggestedAction = `Check paragraph ${paragraphNumber} against any conditions attached to ${locatorLabel}.`;
  }

  return {
    severity,
    sourceKind: 'obligation',
    title: obligation.action.trim(),
    rationale,
    matchedExcerpt,
    paragraphNumber,
    policyId: obligation.policyId,
    policyTitle,
    obligationId: obligation.id,
    customRuleId: null,
    sourceQuote: obligation.source.quote,
    sourceLocator: obligation.source.locator,
    sourceUrl,
    sourceContentHash,
    suggestedAction,
  };
}

function evaluateCustomRule(
  rule: OrgCustomRule,
  indexedParagraphs: readonly IndexedParagraph[],
): ReviewFindingDraft | null {
  if (!rule.enabled) return null;

  const requirementStems = extractStems(`${rule.title} ${rule.requirementText}`);
  const keywordStems = extractStems(rule.keywords.join(' '));
  const combinedTerms = Array.from(new Set([...keywordStems, ...requirementStems]));
  const phrases = rule.keywords
    .map((keyword) => keyword.trim())
    .filter((keyword) => keyword.length >= 3);

  const match = findBestParagraphMatch(indexedParagraphs, combinedTerms, phrases);
  const ruleIsProhibition = PROHIBITION_CUE_RE.test(rule.requirementText);
  const strongMatch =
    match !== null &&
    (match.phraseMatches >= 1 || match.matchedTerms >= 3 || match.coverage >= 0.4);
  const partialMatch =
    match !== null &&
    (match.phraseMatches >= 1 || match.matchedTerms >= 2 || match.coverage >= 0.22);

  let severity: ReviewSeverity;
  let rationale: string;
  let suggestedAction: string;
  let matchedExcerpt = '';
  let paragraphNumber: number | null = null;

  if (
    ruleIsProhibition &&
    match &&
    partialMatch &&
    match.indexed.hasPermissiveCue &&
    !match.indexed.hasProhibitionCue
  ) {
    severity = rule.severity === 'addressed_in_draft' ? 'attention_required' : rule.severity;
    matchedExcerpt = truncateExcerpt(match.indexed.paragraph.text);
    paragraphNumber = match.indexed.paragraph.paragraphNumber;
    rationale = `Paragraph ${paragraphNumber} contains permissive drafting that appears to conflict with internal rule "${rule.title}".`;
    suggestedAction = `Revise paragraph ${paragraphNumber} to align with internal rule "${rule.title}" or document a formal policy exception.`;
  } else if (
    match &&
    strongMatch &&
    (ruleIsProhibition ? match.indexed.hasProhibitionCue : match.indexed.hasControlCue)
  ) {
    severity = 'addressed_in_draft';
    matchedExcerpt = truncateExcerpt(match.indexed.paragraph.text);
    paragraphNumber = match.indexed.paragraph.paragraphNumber;
    rationale = `Paragraph ${paragraphNumber} contains language addressing internal rule "${rule.title}".`;
    suggestedAction = `Verify operational workflows reflect paragraph ${paragraphNumber} for internal rule "${rule.title}".`;
  } else if (match && partialMatch) {
    severity = 'review_recommended';
    matchedExcerpt = truncateExcerpt(match.indexed.paragraph.text);
    paragraphNumber = match.indexed.paragraph.paragraphNumber;
    rationale = `Paragraph ${paragraphNumber} partially relates to internal rule "${rule.title}" but may require explicit control language.`;
    suggestedAction = `Clarify paragraph ${paragraphNumber} to ensure it satisfies internal rule "${rule.title}".`;
  } else {
    severity = rule.severity === 'addressed_in_draft' ? 'review_recommended' : rule.severity;
    rationale = `Draft does not visibly address internal organisation rule "${rule.title}".`;
    suggestedAction = `Add internal control wording covering "${rule.title}" or record a documented rationale for omitting it.`;
  }

  return {
    severity,
    sourceKind: 'custom_rule',
    title: rule.title,
    rationale,
    matchedExcerpt,
    paragraphNumber,
    policyId: null,
    policyTitle: 'Organisation custom rule',
    obligationId: null,
    customRuleId: rule.id,
    sourceQuote: rule.requirementText,
    sourceLocator: rule.category || 'Internal policy rule',
    sourceUrl: '',
    sourceContentHash: '',
    suggestedAction,
  };
}

function evaluateClauseHit(
  hit: ClauseSearchHit,
  parentPolicy: AuditCatalogPolicy | undefined,
  indexedParagraphs: readonly IndexedParagraph[],
): ReviewFindingDraft | null {
  const quoteText = (hit.excerpt || hit.text || '').trim();
  if (!quoteText) return null;

  const clauseTerms = extractStems(
    [hit.policyTitle, ...(hit.headingPath ?? []), quoteText].join(' '),
  ).slice(0, 18);
  const headingPhrases = (hit.headingPath ?? []).filter((heading) => heading.trim().length >= 4);
  const match = findBestParagraphMatch(indexedParagraphs, clauseTerms, headingPhrases);

  const isProhibitionClause =
    hit.clauseKind === 'prohibition' || PROHIBITION_CUE_RE.test(quoteText);
  const policyTitle = hit.policyTitle || parentPolicy?.title || hit.policyId;
  const locator = hit.locator || 'Matched clause';

  let severity: ReviewSeverity;
  let rationale: string;
  let suggestedAction: string;
  let matchedExcerpt = '';
  let paragraphNumber: number | null = null;

  if (
    isProhibitionClause &&
    match &&
    match.indexed.hasPermissiveCue &&
    !match.indexed.hasProhibitionCue
  ) {
    severity = 'attention_required';
    matchedExcerpt = truncateExcerpt(match.indexed.paragraph.text);
    paragraphNumber = match.indexed.paragraph.paragraphNumber;
    rationale = `Semantic clause search matched ${policyTitle} (${locator}) against permissive wording in paragraph ${paragraphNumber}.`;
    suggestedAction = `Inspect paragraph ${paragraphNumber} alongside ${locator} and add explicit internal guardrails or route for remediation.`;
  } else if (
    match &&
    (match.matchedTerms >= 3 || match.coverage >= 0.35) &&
    (isProhibitionClause ? match.indexed.hasProhibitionCue : match.indexed.hasControlCue)
  ) {
    severity = 'addressed_in_draft';
    matchedExcerpt = truncateExcerpt(match.indexed.paragraph.text);
    paragraphNumber = match.indexed.paragraph.paragraphNumber;
    rationale = `Semantic clause search matched ${policyTitle} (${locator}) to control language in paragraph ${paragraphNumber}.`;
    suggestedAction = `Confirm operational evidence supports paragraph ${paragraphNumber} against ${locator}.`;
  } else {
    severity = 'review_recommended';
    if (match) {
      matchedExcerpt = truncateExcerpt(match.indexed.paragraph.text);
      paragraphNumber = match.indexed.paragraph.paragraphNumber;
      rationale = `Semantic clause search surfaced ${policyTitle} (${locator}) as relevant to paragraph ${paragraphNumber}.`;
      suggestedAction = `Review paragraph ${paragraphNumber} against ${locator} to verify whether additional internal controls are needed.`;
    } else {
      rationale = `Semantic clause search surfaced ${policyTitle} (${locator}) as relevant to this document.`;
      suggestedAction = `Review ${locator} and confirm whether this draft should address it explicitly.`;
    }
  }

  const headingTitle =
    hit.headingPath && hit.headingPath.length > 0
      ? `${policyTitle}: ${hit.headingPath[hit.headingPath.length - 1]}`
      : `${policyTitle} (${locator})`;

  return {
    severity,
    sourceKind: 'semantic_clause',
    title: headingTitle.slice(0, 180),
    rationale,
    matchedExcerpt,
    paragraphNumber,
    policyId: hit.policyId,
    policyTitle,
    obligationId: null,
    customRuleId: null,
    sourceQuote: quoteText,
    sourceLocator: locator,
    sourceUrl: hit.sourceUrl || parentPolicy?.sourceUrl || '',
    sourceContentHash: hit.sourceContentHash || parentPolicy?.sourceContentHash || '',
    suggestedAction,
  };
}

function compareFindings(a: ReviewFindingDraft, b: ReviewFindingDraft): number {
  const severityDiff =
    getReviewSeverityOrder(a.severity) - getReviewSeverityOrder(b.severity);
  if (severityDiff !== 0) return severityDiff;

  const sourceDiff = SOURCE_KIND_ORDER[a.sourceKind] - SOURCE_KIND_ORDER[b.sourceKind];
  if (sourceDiff !== 0) return sourceDiff;

  const paraA = a.paragraphNumber ?? Number.MAX_SAFE_INTEGER;
  const paraB = b.paragraphNumber ?? Number.MAX_SAFE_INTEGER;
  if (paraA !== paraB) return paraA - paraB;

  const policyDiff = (a.policyId ?? '').localeCompare(b.policyId ?? '', 'en');
  if (policyDiff !== 0) return policyDiff;

  const refA = a.obligationId ?? a.customRuleId ?? '';
  const refB = b.obligationId ?? b.customRuleId ?? '';
  const refDiff = refA.localeCompare(refB, 'en');
  if (refDiff !== 0) return refDiff;

  return a.title.localeCompare(b.title, 'en');
}

export function buildClauseSearchQueries(
  paragraphs: readonly DocumentParagraph[],
  maxQueries = 3,
): string[] {
  const cap = Math.max(1, Math.min(maxQueries, 6));
  const ranked = paragraphs
    .map((paragraph) => ({
      paragraph,
      terms: extractStems(paragraph.text),
    }))
    .filter((item) => item.terms.length >= 2)
    .sort((a, b) => {
      if (b.terms.length !== a.terms.length) return b.terms.length - a.terms.length;
      return a.paragraph.paragraphNumber - b.paragraph.paragraphNumber;
    });

  const queries: string[] = [];
  const seen = new Set<string>();
  for (const item of ranked) {
    const keywordQuery = item.terms.slice(0, 14).join(' ').slice(0, 260).trim();
    const key = keywordQuery.toLowerCase();
    if (!keywordQuery || seen.has(key)) continue;
    seen.add(key);
    queries.push(keywordQuery);
    if (queries.length >= cap) break;
  }

  return queries;
}

export function reviewDocument(input: ReviewDocumentInput): DocumentReviewOutput {
  const indexedParagraphs = indexParagraphs(input.paragraphs);
  const findings: ReviewFindingDraft[] = [];
  const coveredPolicyLocators = new Set<string>();

  for (const obligation of input.obligations) {
    const parentPolicy = resolvePolicy(input.policiesById, obligation.policyId);
    const finding = evaluateObligation(obligation, parentPolicy, indexedParagraphs);
    if (finding) {
      findings.push(finding);
      coveredPolicyLocators.add(
        `${obligation.policyId.toLowerCase()}::${obligation.source.locator.trim().toLowerCase()}`,
      );
    }
  }

  for (const rule of input.customRules ?? []) {
    const finding = evaluateCustomRule(rule, indexedParagraphs);
    if (finding) {
      findings.push(finding);
    }
  }

  const seenChunkIds = new Set<string>();
  for (const hit of input.clauseHits ?? []) {
    if (seenChunkIds.has(hit.chunkId)) continue;
    seenChunkIds.add(hit.chunkId);
    const dedupeKey = `${hit.policyId.toLowerCase()}::${hit.locator.trim().toLowerCase()}`;
    if (coveredPolicyLocators.has(dedupeKey)) continue;
    const parentPolicy = resolvePolicy(input.policiesById, hit.policyId);
    const finding = evaluateClauseHit(hit, parentPolicy, indexedParagraphs);
    if (finding) {
      findings.push(finding);
      coveredPolicyLocators.add(dedupeKey);
    }
  }

  findings.sort(compareFindings);

  const maxFindings = input.maxFindings ?? 100;
  const bounded = maxFindings > 0 ? findings.slice(0, maxFindings) : findings;
  const searchMode: ReviewSearchMode =
    input.searchMode ??
    ((input.clauseHits?.length ?? 0) > 0 ? 'hybrid' : 'lexical');

  return {
    findings: bounded,
    summaryCounts: computeReviewSummaryCounts(bounded),
    searchMode,
  };
}
