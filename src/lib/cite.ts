import { auDate } from '@/lib/au-date';
import { formatPolicyDate, parseCalendarDateForDisplay } from '@/lib/format-policy-date';
import { SITE_URL } from '@/lib/site-seo';
import {
  getPrimaryPolicyDate,
  POLICY_TYPE_NAMES,
  type Jurisdiction,
  type Policy,
  type PolicyType,
} from '@/types';

type CitableRecord = Pick<
  Policy,
  | 'id'
  | 'title'
  | 'jurisdiction'
  | 'type'
  | 'dates'
  | 'effectiveDate'
  | 'agencies'
  | 'sourceUrl'
  | 'lastReviewedAt'
>;

type CitationPattern = 'short_title' | 'document';

const CITATION_PATTERNS: Record<PolicyType, CitationPattern> = {
  legislation: 'short_title',
  regulation: 'short_title',
  guideline: 'document',
  framework: 'document',
  standard: 'document',
  practice_note: 'document',
  policy: 'document',
  tool: 'document',
  funding_program: 'document',
};

const JURISDICTION_ABBREVIATIONS: Record<Jurisdiction, string> = {
  federal: 'Cth',
  nsw: 'NSW',
  vic: 'Vic',
  qld: 'Qld',
  wa: 'WA',
  sa: 'SA',
  tas: 'Tas',
  act: 'ACT',
  nt: 'NT',
};

const ENDS_IN_YEAR = /\s\d{4}$/;

function authors(agencies: string[]): string {
  if (agencies.length > 3) return `${agencies[0]} et al`;
  if (agencies.length < 2) return agencies.join('');
  return `${agencies.slice(0, -1).join(', ')} and ${agencies[agencies.length - 1]}`;
}

function documentCitation(record: CitableRecord): string {
  const author = authors(record.agencies);
  const date = formatPolicyDate(getPrimaryPolicyDate(record));
  return [
    author ? `${author},` : '',
    record.title.trim(),
    `(${POLICY_TYPE_NAMES[record.type]}, ${date})`,
    record.sourceUrl ? `<${record.sourceUrl}>` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

const CITE: Record<CitationPattern, (record: CitableRecord) => string> = {
  short_title: (record) =>
    ENDS_IN_YEAR.test(record.title.trim())
      ? `${record.title.trim()} (${JURISDICTION_ABBREVIATIONS[record.jurisdiction]})`
      : documentCitation(record),
  document: documentCitation,
};

function recordUrl(record: CitableRecord): string {
  return `${SITE_URL}/policies/${record.id}`;
}

function verifiedDate(record: CitableRecord): string | undefined {
  if (!record.lastReviewedAt) return undefined;
  return auDate(new Date(record.lastReviewedAt), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Australia/Sydney',
  });
}

function permalink(record: CitableRecord): string {
  const verified = verifiedDate(record);
  return `${record.title.trim()} <${recordUrl(record)}> (as recorded by Policai${
    verified ? `, verified ${verified}` : ''
  })`;
}

function escapeMarkdownLabel(title: string): string {
  return title.replace(/[[\]]/g, '\\$&');
}

function markdownLink(record: CitableRecord): string {
  const verified = verifiedDate(record);
  return `[${escapeMarkdownLabel(record.title.trim())}](${recordUrl(record)})${
    verified ? ` (verified ${verified})` : ''
  }`;
}

function escapeBibtex(value: string): string {
  return value.replace(/[\\{}%&_#$/]/g, (character) =>
    character === '\\' ? '\\textbackslash{}' : `\\${character}`,
  );
}

function bibtexKey(id: string): string {
  const slug = id.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return slug || 'record';
}

function bibtexEntry(record: CitableRecord): string {
  const year = parseCalendarDateForDisplay(getPrimaryPolicyDate(record).date).getFullYear();
  const verified = verifiedDate(record);
  const fields = [
    record.agencies.length
      ? `  author = {${record.agencies.map(escapeBibtex).join(' and ')}}`
      : '  howpublished = {Policai register record}',
    `  title = {${escapeBibtex(record.title.trim())}}`,
    `  year = {${year}}`,
  ];
  if (record.sourceUrl) fields.push(`  url = {${record.sourceUrl}}`);
  fields.push(
    `  note = {Policai record: ${recordUrl(record)}${verified ? `, verified ${verified}` : ''}}`,
  );
  return `@misc{policai_${bibtexKey(record.id)},\n${fields.join(',\n')}\n}`;
}

export function citeRecord(record: CitableRecord): {
  citation: string;
  permalink: string;
  markdown: string;
  bibtex: string;
} {
  return {
    citation: CITE[CITATION_PATTERNS[record.type]](record),
    permalink: permalink(record),
    markdown: markdownLink(record),
    bibtex: bibtexEntry(record),
  };
}
