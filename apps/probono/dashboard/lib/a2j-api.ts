import { daysUntil, safeHref } from './deadline-days';
import type { DeadlineCard, DeadlineView } from './deadline-model';
import type { RadarRow } from './radar-data';
import { STREAMS } from './radar-state';
import {
  COMPILED,
  JURISDICTIONS,
  ORGANISATIONS,
  TIERS,
  isClearinghouse,
  isWomenLegalService,
  markMonitored,
  matchesSectorCategory,
  type Jurisdiction,
  type Org,
  type SectorCategoryKey,
  type TierKey,
} from './sector-data';
import locationsRaw from './sector-locations.json';
import { splitWeeklyOpportunities, type WeeklySignal } from './this-week-data';
import { isStaleSnapshot, weekWindow } from './weekly-query';

export const MCP_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Session-Id',
  'Access-Control-Max-Age': '86400',
};

export const A2J_NOTICE =
  'Machine-collected Australian access-to-justice leads. General information only; verify eligibility, dates and details at the linked primary source.';

const DEADLINE_STATUSES = ['closing', 'calendar', 'closed', 'all'] as const;
export type DeadlinesStatus = (typeof DEADLINE_STATUSES)[number];

export type DeadlinesParams = {
  status: DeadlinesStatus;
  withinDays?: number;
  closedDays: number;
  limit: number;
};

export type SignalsParams = {
  q?: string;
  stream?: string;
  opportunity?: boolean;
  days?: number;
  limit: number;
  page: number;
};

export type ThisWeekParams = {
  deadlineLimit: number;
  signalLimit: number;
};

const SECTOR_CATEGORIES: readonly SectorCategoryKey[] = [
  'legal_aid',
  'clc',
  'wls',
  'atsils',
  'fvpls',
  'clearinghouse',
];

const TIER_KEYS = new Set<string>(TIERS.map((tier) => tier.key));
const JURISDICTION_BY_UPPER = new Map<string, Jurisdiction>(
  JURISDICTIONS.map((jurisdiction) => [jurisdiction.toUpperCase(), jurisdiction]),
);

export type SectorParams = {
  q?: string;
  jurisdiction?: Jurisdiction;
  tier?: TierKey;
  category?: SectorCategoryKey;
  monitored?: boolean;
  limit: number;
  offset: number;
};

type LocationEntry = {
  name: string;
  suburb: string | null;
  state: string;
  lat: number;
  lon: number;
  precision: 'street' | 'locality';
  source_url: string | null;
};

const LOCATION_BY_NAME = new Map<string, LocationEntry>(
  (locationsRaw.locations as LocationEntry[]).map((loc) => [loc.name, loc]),
);

function parseBoundedInt(
  raw: unknown,
  name: string,
  min: number,
  max: number,
  fallback: number,
): { value: number } | { error: string } {
  if (raw === undefined || raw === null || raw === '') return { value: fallback };
  const parsed = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    return { error: `${name} must be an integer between ${min} and ${max}` };
  }
  return { value: parsed };
}

function parseOptionalBoundedInt(
  raw: unknown,
  name: string,
  min: number,
  max: number,
): { value: number | undefined } | { error: string } {
  if (raw === undefined || raw === null || raw === '') return { value: undefined };
  const parsed = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    return { error: `${name} must be an integer between ${min} and ${max}` };
  }
  return { value: parsed };
}

function parseOptionalBoolean(raw: unknown, name: string): { value: boolean | undefined } | { error: string } {
  if (raw === undefined || raw === null || raw === '') return { value: undefined };
  if (typeof raw === 'boolean') return { value: raw };
  const normalized = String(raw).trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return { value: true };
  if (normalized === 'false' || normalized === '0') return { value: false };
  return { error: `${name} must be true or false` };
}

function asObject(raw: unknown): Record<string, unknown> | null {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;
  return raw as Record<string, unknown>;
}

export function parseDeadlinesParams(raw: unknown): { params: DeadlinesParams } | { error: string } {
  const input = asObject(raw);
  if (!input) return { error: 'Arguments must be an object' };
  const statusRaw = input.status === undefined || input.status === '' ? 'closing' : String(input.status).trim().toLowerCase();
  if (!DEADLINE_STATUSES.includes(statusRaw as DeadlinesStatus)) {
    return { error: `status must be one of ${DEADLINE_STATUSES.join(', ')}` };
  }
  const within = parseOptionalBoundedInt(input.withinDays ?? input.within_days, 'withinDays', 1, 365);
  if ('error' in within) return within;
  const closed = parseBoundedInt(input.closedDays ?? input.closed_days, 'closedDays', 0, 90, 30);
  if ('error' in closed) return closed;
  const limit = parseBoundedInt(input.limit, 'limit', 1, 100, 50);
  if ('error' in limit) return limit;
  return {
    params: {
      status: statusRaw as DeadlinesStatus,
      withinDays: within.value,
      closedDays: closed.value,
      limit: limit.value,
    },
  };
}

function serializeDeadlineCard(card: DeadlineCard, today: string) {
  const days = card.precision === 'day' ? daysUntil(card.date, today) : null;
  return {
    key: card.key,
    itemId: card.itemId,
    title: card.title,
    url: safeHref(card.url) ?? null,
    date: card.date,
    precision: card.precision,
    label: card.label,
    kind: card.kind,
    daysUntil: days,
    checkedOn: card.checkedOn,
    secondary: card.secondary,
    alsoReportedBy: card.alsoReportedBy.map((item) => ({
      itemId: item.itemId,
      title: item.title,
      url: safeHref(item.url) ?? null,
    })),
  };
}

export function formatDeadlinesPayload(view: DeadlineView, params: DeadlinesParams, today: string) {
  const filteredClosing =
    params.withinDays !== undefined
      ? view.closing.filter((card) => {
          const days = daysUntil(card.date, today);
          return days >= 0 && days <= params.withinDays!;
        })
      : view.closing;
  const closing = filteredClosing.slice(0, params.limit).map((card) => serializeDeadlineCard(card, today));
  const calendar = view.calendar.slice(0, params.limit).map((card) => serializeDeadlineCard(card, today));
  const closed = view.closed.slice(0, params.limit).map((card) => serializeDeadlineCard(card, today));

  const items =
    params.status === 'closing'
      ? closing
      : params.status === 'calendar'
        ? calendar
        : params.status === 'closed'
          ? closed
          : closing;

  return {
    asOf: today,
    status: params.status,
    counts: {
      closing: filteredClosing.length,
      calendar: view.calendar.length,
      closed: view.closed.length,
    },
    items,
    ...(params.status === 'all' ? { closing, calendar, closed } : {}),
    notice: A2J_NOTICE,
  };
}

export function parseSignalsParams(raw: unknown): { params: SignalsParams } | { error: string } {
  const input = asObject(raw);
  if (!input) return { error: 'Arguments must be an object' };
  const qRaw = input.q === undefined || input.q === null ? undefined : String(input.q).trim().slice(0, 300) || undefined;
  const streamRaw = input.stream === undefined || input.stream === null || input.stream === '' ? undefined : String(input.stream).trim();
  if (streamRaw && !Object.prototype.hasOwnProperty.call(STREAMS, streamRaw)) {
    return { error: `stream must be one of ${Object.keys(STREAMS).join(', ')}` };
  }
  const opportunity = parseOptionalBoolean(input.opportunity ?? input.opp, 'opportunity');
  if ('error' in opportunity) return opportunity;
  const days = parseOptionalBoundedInt(input.days, 'days', 1, 365);
  if ('error' in days) return days;
  const limit = parseBoundedInt(input.limit, 'limit', 1, 50, 25);
  if ('error' in limit) return limit;
  const page = parseBoundedInt(input.page, 'page', 1, 1000, 1);
  if ('error' in page) return page;
  return {
    params: {
      q: qRaw,
      stream: streamRaw,
      opportunity: opportunity.value,
      days: days.value,
      limit: limit.value,
      page: page.value,
    },
  };
}

export function serializeSignalRow(
  row: Pick<
    RadarRow,
    | 'id'
    | 'title'
    | 'url'
    | 'blurb'
    | 'excerpt'
    | 'stream'
    | 'opportunity_reason'
    | 'published_at'
    | 'created_at'
    | 'source_name'
    | 'allow_excerpt'
    | 'closing_date'
  > & { opportunity?: boolean; opportunity_open?: boolean },
) {
  const publishedAt = row.published_at ? new Date(row.published_at).toISOString() : null;
  const createdAt = new Date(row.created_at).toISOString();
  return {
    id: row.id,
    title: row.title,
    url: safeHref(row.url) ?? null,
    sourceName: row.source_name,
    stream: row.stream,
    streamLabel: row.stream && Object.prototype.hasOwnProperty.call(STREAMS, row.stream) ? STREAMS[row.stream] : null,
    blurb: row.blurb,
    excerpt: row.allow_excerpt === false ? null : row.excerpt,
    opportunity: Boolean(row.opportunity_open ?? row.opportunity),
    opportunityReason: row.opportunity_reason,
    closingDate: row.closing_date ?? null,
    publishedAt,
    createdAt,
  };
}

export function formatSignalsPayload(
  result: { rows: RadarRow[]; pagination: { page: number; pages: number; limit: number; total: number } },
  params: SignalsParams,
) {
  return {
    query: {
      q: params.q ?? null,
      stream: params.stream ?? null,
      opportunity: params.opportunity ?? false,
      days: params.days ?? null,
    },
    pagination: result.pagination,
    signals: result.rows.map((row) => serializeSignalRow(row)),
    notice: A2J_NOTICE,
  };
}

export function parseThisWeekParams(raw: unknown): { params: ThisWeekParams } | { error: string } {
  const input = asObject(raw);
  if (!input) return { error: 'Arguments must be an object' };
  const deadlineLimit = parseBoundedInt(input.deadlineLimit ?? input.deadline_limit, 'deadlineLimit', 1, 25, 5);
  if ('error' in deadlineLimit) return deadlineLimit;
  const signalLimit = parseBoundedInt(input.signalLimit ?? input.signal_limit, 'signalLimit', 1, 25, 12);
  if ('error' in signalLimit) return signalLimit;
  return {
    params: {
      deadlineLimit: deadlineLimit.value,
      signalLimit: signalLimit.value,
    },
  };
}

export function formatThisWeekPayload(
  brief: {
    anchor: Date | null;
    deadlines: DeadlineCard[];
    opportunities: { rows: RadarRow[]; pagination: { total: number } };
    developments: WeeklySignal[];
    totalDevelopments: number;
  },
  now: Date,
  today: string,
) {
  const window = brief.anchor ? weekWindow(brief.anchor.getTime()) : null;
  const stale = Boolean(window && isStaleSnapshot(window.endMs, now.getTime()));
  const { closingSoon, ongoing } = splitWeeklyOpportunities(brief.opportunities.rows);
  return {
    asOf: today,
    anchor: brief.anchor ? brief.anchor.toISOString() : null,
    window: window
      ? {
          start: new Date(window.startMs).toISOString(),
          end: new Date(window.endMs).toISOString(),
          stale,
        }
      : null,
    deadlines: brief.deadlines.map((card) => serializeDeadlineCard(card, today)),
    opportunities: {
      total: brief.opportunities.pagination.total,
      closingSoon: closingSoon.map((row) => serializeSignalRow(row)),
      ongoing: ongoing.map((row) => serializeSignalRow(row)),
    },
    developments: brief.developments.map((row) => serializeSignalRow(row)),
    totalDevelopments: brief.totalDevelopments,
    notice: A2J_NOTICE,
  };
}

export function parseSectorParams(raw: unknown): { params: SectorParams } | { error: string } {
  const input = asObject(raw);
  if (!input) return { error: 'Arguments must be an object' };
  const q = input.q === undefined || input.q === null ? undefined : String(input.q).trim().slice(0, 200) || undefined;
  let jurisdiction: Jurisdiction | undefined;
  if (input.jurisdiction !== undefined && input.jurisdiction !== null && input.jurisdiction !== '') {
    const match = JURISDICTION_BY_UPPER.get(String(input.jurisdiction).trim().toUpperCase());
    if (!match) return { error: `jurisdiction must be one of ${JURISDICTIONS.join(', ')}` };
    jurisdiction = match;
  }
  let tier: TierKey | undefined;
  if (input.tier !== undefined && input.tier !== null && input.tier !== '') {
    const candidate = String(input.tier).trim().toLowerCase();
    if (!TIER_KEYS.has(candidate)) {
      return { error: `tier must be one of ${TIERS.map((entry) => entry.key).join(', ')}` };
    }
    tier = candidate as TierKey;
  }
  let category: SectorCategoryKey | undefined;
  if (input.category !== undefined && input.category !== null && input.category !== '') {
    const candidate = String(input.category).trim().toLowerCase();
    if (!SECTOR_CATEGORIES.includes(candidate as SectorCategoryKey)) {
      return { error: `category must be one of ${SECTOR_CATEGORIES.join(', ')}` };
    }
    category = candidate as SectorCategoryKey;
  }
  const monitored = parseOptionalBoolean(input.monitored, 'monitored');
  if ('error' in monitored) return monitored;
  const limit = parseBoundedInt(input.limit, 'limit', 1, 100, 50);
  if ('error' in limit) return limit;
  const offset = parseBoundedInt(input.offset, 'offset', 0, 1000, 0);
  if ('error' in offset) return offset;
  return {
    params: {
      q,
      jurisdiction,
      tier,
      category,
      monitored: monitored.value,
      limit: limit.value,
      offset: offset.value,
    },
  };
}

export function searchSectorDirectory(
  params: SectorParams,
  monitoredSources?: Array<{ name: string; url: string }>,
  organisations: Org[] = ORGANISATIONS,
) {
  const monitoringEvaluated = monitoredSources !== undefined;
  const base = monitoringEvaluated
    ? markMonitored(organisations, monitoredSources)
    : organisations.map((org) => ({ ...org, monitored: null as boolean | null }));

  const needle = params.q?.toLowerCase();
  const matched = base.filter((org) => {
    if (params.jurisdiction && org.jurisdiction !== params.jurisdiction) return false;
    if (params.tier && org.tier !== params.tier) return false;
    if (params.category && !matchesSectorCategory(org, params.category)) return false;
    if (params.monitored !== undefined && monitoringEvaluated && org.monitored !== params.monitored) {
      return false;
    }
    if (needle) {
      const loc = LOCATION_BY_NAME.get(org.name);
      const hay = `${org.name} ${org.abbrev} ${org.role} ${org.funded_by} ${org.jurisdiction} ${loc?.suburb ?? ''}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });

  matched.sort((a, b) => {
    const ja = JURISDICTIONS.indexOf(a.jurisdiction);
    const jb = JURISDICTIONS.indexOf(b.jurisdiction);
    return ja - jb || a.name.localeCompare(b.name);
  });

  const slice = matched.slice(params.offset, params.offset + params.limit);
  return {
    compiled: COMPILED,
    monitoringEvaluated,
    total: matched.length,
    limit: params.limit,
    offset: params.offset,
    organisations: slice.map((org) => {
      const loc = LOCATION_BY_NAME.get(org.name);
      return {
        name: org.name,
        abbrev: org.abbrev || null,
        tier: org.tier,
        jurisdiction: org.jurisdiction,
        role: org.role,
        url: safeHref(org.url) ?? null,
        fundedBy: org.funded_by || null,
        isWomenLegalService: isWomenLegalService(org),
        isClearinghouse: isClearinghouse(org),
        ...(monitoringEvaluated ? { monitored: org.monitored } : {}),
        location: loc
          ? {
              suburb: loc.suburb,
              state: loc.state,
              lat: loc.lat,
              lon: loc.lon,
              precision: loc.precision,
            }
          : null,
      };
    }),
  };
}

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export const PRACTITIONER_TOOL_DEFINITIONS = [
  {
    name: 'list_a2j_deadlines',
    title: 'List Australian access-to-justice deadlines',
    description:
      'List upcoming submission, consultation, grant and pro bono closing dates, sector calendar milestones, or recently closed deadlines tracked by Policai A2J.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        status: {
          type: 'string',
          enum: [...DEADLINE_STATUSES],
          description: 'Deadline bucket: closing (default), calendar, closed, or all.',
        },
        withinDays: {
          type: 'integer',
          minimum: 1,
          maximum: 365,
          description: 'Optional upper bound in days from today (Sydney time) for closing deadlines.',
        },
        closedDays: {
          type: 'integer',
          minimum: 0,
          maximum: 90,
          description: 'Lookback window in days for recently closed deadlines (default 30).',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description: 'Maximum number of cards returned per bucket (default 50).',
        },
      },
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'search_a2j_signals',
    title: 'Search Policai A2J radar signals',
    description:
      'Search relevant Australian pro bono, legal assistance, funding, law reform and tech-and-justice signals from monitored sources, omitting screened-out items and respecting source excerpt terms.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        q: {
          type: 'string',
          maxLength: 300,
          description: 'Full-text query across signal title, summary, excerpt and source name.',
        },
        stream: {
          type: 'string',
          enum: Object.keys(STREAMS),
          description: 'Optional radar stream filter.',
        },
        opportunity: {
          type: 'boolean',
          description: 'When true, return only open pro bono, grant, tender or submission opportunities.',
        },
        days: {
          type: 'integer',
          minimum: 1,
          maximum: 365,
          description: 'Optional recency window in days.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Results per page (default 25, max 50).',
        },
        page: {
          type: 'integer',
          minimum: 1,
          maximum: 1000,
          description: 'Page number (default 1).',
        },
      },
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'get_a2j_this_week',
    title: 'Get the Policai A2J weekly brief',
    description:
      'Return the rolling seven-day Policai A2J brief anchored to the latest healthy collection run, including approaching deadlines, open opportunities (split closing soon vs ongoing), and recent signals.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        deadlineLimit: {
          type: 'integer',
          minimum: 1,
          maximum: 25,
          description: 'Maximum approaching deadlines to include (default 5).',
        },
        signalLimit: {
          type: 'integer',
          minimum: 1,
          maximum: 25,
          description: 'Maximum recent signals to include (default 12).',
        },
      },
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'search_a2j_sector',
    title: 'Search the Australian legal assistance sector directory',
    description:
      'Search the researched directory of Australian legal aid commissions, CLCs, ATSILS, FVPLS, Women’s Legal Services, pro bono clearinghouses, courts, peaks and funders.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        q: {
          type: 'string',
          maxLength: 200,
          description: 'Keyword filter matching organisation name, acronym, role, funding line or suburb.',
        },
        jurisdiction: {
          type: 'string',
          enum: [...JURISDICTIONS],
          description: 'Filter by jurisdiction (national or state/territory code).',
        },
        tier: {
          type: 'string',
          enum: TIERS.map((tier) => tier.key),
          description: 'Filter by primary directory tier.',
        },
        category: {
          type: 'string',
          enum: [...SECTOR_CATEGORIES],
          description: 'Filter by provider category, including clearinghouse for pro bono clearinghouses.',
        },
        monitored: {
          type: 'boolean',
          description: 'Optional filter for organisations monitored as active radar sources.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description: 'Maximum organisations returned (default 50).',
        },
        offset: {
          type: 'integer',
          minimum: 0,
          maximum: 1000,
          description: 'Offset for pagination (default 0).',
        },
      },
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
] as const;
