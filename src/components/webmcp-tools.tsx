'use client';

import { useEffect } from 'react';
import { CLAUSE_KINDS } from '@/lib/chunks/types';
import { STATE_JURISDICTIONS } from '@/lib/rule-finder/questions';
import { AUDIENCES, LEGAL_FORCES } from '@/lib/rule-finder/scope';
import {
  COURT_REQUIREMENT_MODALITIES,
  JURISDICTIONS,
  POLICY_STATUSES,
  POLICY_TYPES,
  type Development,
  type Policy,
  type ApiCourtRequirement,
} from '@/types';

type ToolInput = Record<string, unknown>;
type ToolExecutionOptions = { signal?: AbortSignal };

interface WebMcpTool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint: true;
    untrustedContentHint: true;
  };
  execute: (
    input: ToolInput,
    options?: ToolExecutionOptions,
  ) => Promise<unknown>;
}

export interface WebMcpModelContext {
  registerTool(
    tool: WebMcpTool,
    options?: { signal?: AbortSignal },
  ): Promise<void>;
}

type ApiResponse<T> =
  | { data: T; success: true; total?: number }
  | { error: string; success: false };

type Fetch = typeof fetch;

const publicPolicyStatuses = POLICY_STATUSES.filter(
  (status) => status !== 'trashed',
);

async function fetchApi<T>(
  url: string,
  fetchImpl: Fetch,
  signal?: AbortSignal,
): Promise<{ data: T; total?: number }> {
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/json' },
    signal,
  });
  const body = (await response.json()) as ApiResponse<T>;

  if (!response.ok || !body.success) {
    throw new Error(
      !body.success ? body.error : `Policai API request failed (${response.status})`,
    );
  }

  return { data: body.data, total: body.total };
}

function assertAllowedKeys(
  input: ToolInput,
  allowedKeys: readonly string[],
) {
  const extraKey = Object.keys(input).find((key) => !allowedKeys.includes(key));
  if (extraKey) throw new TypeError(`Unsupported input: ${extraKey}`);
}

function optionalString(input: ToolInput, key: string, maxLength = Infinity) {
  const value = input[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length > maxLength) {
    throw new TypeError(`${key} must be a string of at most ${maxLength} characters`);
  }
  return value || undefined;
}

function optionalEnum(
  input: ToolInput,
  key: string,
  values: readonly string[],
) {
  const value = optionalString(input, key);
  if (value && !values.includes(value)) {
    throw new TypeError(`${key} must be one of: ${values.join(', ')}`);
  }
  return value;
}

function optionalInteger(
  input: ToolInput,
  key: string,
  minimum: number,
  maximum?: number,
) {
  const value = input[key];
  if (value === undefined) return undefined;
  if (
    !Number.isInteger(value) ||
    (value as number) < minimum ||
    (maximum !== undefined && (value as number) > maximum)
  ) {
    throw new TypeError(
      maximum === undefined
        ? `${key} must be an integer of ${minimum} or more`
        : `${key} must be an integer from ${minimum} to ${maximum}`,
    );
  }
  return value as number;
}

function createTools(fetchImpl: Fetch): WebMcpTool[] {
  return [
    {
      name: 'search_policies',
      title: 'Search Australian AI policies',
      description:
        'Search Policai\'s public register of editorially verified Australian AI policy records.',
      inputSchema: {
        type: 'object',
        properties: {
          search: {
            type: 'string',
            maxLength: 200,
            description: 'Words to match in titles, descriptions or tags.',
          },
          jurisdiction: { type: 'string', enum: [...JURISDICTIONS] },
          type: { type: 'string', enum: [...POLICY_TYPES] },
          status: { type: 'string', enum: publicPolicyStatuses },
          limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async (input, options) => {
        assertAllowedKeys(input, [
          'search',
          'jurisdiction',
          'type',
          'status',
          'limit',
        ]);
        const params = new URLSearchParams();
        const filters = {
          search: optionalString(input, 'search', 200),
          jurisdiction: optionalEnum(input, 'jurisdiction', JURISDICTIONS),
          type: optionalEnum(input, 'type', POLICY_TYPES),
          status: optionalEnum(input, 'status', publicPolicyStatuses),
        };
        for (const [key, value] of Object.entries(filters)) {
          if (value) params.set(key, value);
        }
        const limit = optionalInteger(input, 'limit', 1, 50) ?? 20;

        const query = params.size ? `?${params}` : '';
        const { data: policies } = await fetchApi<Policy[]>(
          `/api/policies${query}`,
          fetchImpl,
          options?.signal,
        );
        const results = policies.slice(0, limit);

        return {
          total: results.length,
          available: policies.length,
          policies: results.map((policy) => ({
            id: policy.id,
            title: policy.title,
            description: policy.description,
            jurisdiction: policy.jurisdiction,
            type: policy.type,
            status: policy.status,
            effectiveDate: policy.effectiveDate,
            agencies: policy.agencies,
            sourceUrl: policy.sourceUrl,
            lastReviewedAt: policy.lastReviewedAt,
          })),
        };
      },
    },
    {
      name: 'get_policy',
      title: 'Get an Australian AI policy',
      description:
        'Retrieve one editorially verified Policai policy record by its stable ID.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', minLength: 1, description: 'The Policai policy ID.' },
        },
        required: ['id'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async (input, options) => {
        assertAllowedKeys(input, ['id']);
        if (typeof input.id !== 'string' || !input.id) {
          throw new TypeError('id must be a non-empty string');
        }

        const { data: policy } = await fetchApi<Policy>(
          `/api/policies/${encodeURIComponent(input.id)}`,
          fetchImpl,
          options?.signal,
        );
        return policy;
      },
    },
    {
      name: 'search_court_requirements',
      title: 'Search verified Australian court AI requirements',
      description:
        'Search reviewer-verified requirements extracted from Australian court and tribunal AI instruments. Each result includes the actor, modality, source quote, pinpoint and source hash.',
      inputSchema: {
        type: 'object',
        properties: {
          search: { type: 'string', maxLength: 200 },
          jurisdiction: { type: 'string', enum: [...JURISDICTIONS] },
          policyId: { type: 'string', maxLength: 200 },
          actor: { type: 'string', maxLength: 200 },
          modality: {
            type: 'string',
            enum: [...COURT_REQUIREMENT_MODALITIES],
          },
          topic: { type: 'string', maxLength: 200 },
          limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
          offset: { type: 'integer', minimum: 0, default: 0 },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async (input, options) => {
        assertAllowedKeys(input, [
          'search',
          'jurisdiction',
          'policyId',
          'actor',
          'modality',
          'topic',
          'limit',
          'offset',
        ]);
        const params = new URLSearchParams();
        const filters = {
          search: optionalString(input, 'search', 200),
          jurisdiction: optionalEnum(input, 'jurisdiction', JURISDICTIONS),
          policyId: optionalString(input, 'policyId', 200),
          actor: optionalString(input, 'actor', 200),
          modality: optionalEnum(
            input,
            'modality',
            COURT_REQUIREMENT_MODALITIES,
          ),
          topic: optionalString(input, 'topic', 200),
        };
        for (const [key, value] of Object.entries(filters)) {
          if (value) params.set(key, value);
        }
        params.set('limit', String(optionalInteger(input, 'limit', 1, 100) ?? 50));
        const offset = optionalInteger(input, 'offset', 0);
        if (offset !== undefined) params.set('offset', String(offset));

        const { data: requirements, total = 0 } =
          await fetchApi<ApiCourtRequirement[]>(
            `/api/court-requirements?${params}`,
            fetchImpl,
            options?.signal,
          );
        return {
          total,
          offset: offset ?? 0,
          count: requirements.length,
          requirements,
        };
      },
    },
    {
      name: 'list_developments',
      title: 'List Australian AI policy developments',
      description:
        'List Policai radar detections. Results may need editorial review and each includes its verification status.',
      inputSchema: {
        type: 'object',
        properties: {
          search: { type: 'string', maxLength: 200 },
          jurisdiction: { type: 'string', enum: [...JURISDICTIONS] },
          status: { type: 'string', enum: ['detected', 'promoted'] },
          since: {
            type: 'string',
            format: 'date-time',
            description: 'Only return developments detected on or after this ISO 8601 timestamp.',
          },
          limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
          offset: { type: 'integer', minimum: 0, default: 0 },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async (input, options) => {
        assertAllowedKeys(input, [
          'search',
          'jurisdiction',
          'status',
          'since',
          'limit',
          'offset',
        ]);
        const params = new URLSearchParams();
        const filters = {
          search: optionalString(input, 'search', 200),
          jurisdiction: optionalEnum(input, 'jurisdiction', JURISDICTIONS),
          status: optionalEnum(input, 'status', ['detected', 'promoted']),
          since: optionalString(input, 'since'),
        };
        if (filters.since && Number.isNaN(Date.parse(filters.since))) {
          throw new TypeError('since must be an ISO 8601 date or timestamp');
        }
        for (const [key, value] of Object.entries(filters)) {
          if (value) params.set(key, value);
        }
        params.set('limit', String(optionalInteger(input, 'limit', 1, 100) ?? 20));
        const offset = optionalInteger(input, 'offset', 0);
        if (offset !== undefined) params.set('offset', String(offset));

        const { data: developments, total = 0 } =
          await fetchApi<Development[]>(
            `/api/developments?${params}`,
            fetchImpl,
            options?.signal,
          );
        return {
          total,
          offset: offset ?? 0,
          count: developments.length,
          developments,
        };
      },
    },
    {
      name: 'find_rules',
      title: 'Find Australian AI rules by organisation profile',
      description:
        'Return verified Policai register instruments whose reviewed scope names the given audiences and state or territory jurisdictions, grouped by legal force.',
      inputSchema: {
        type: 'object',
        properties: {
          audiences: {
            type: 'array',
            items: { type: 'string', enum: AUDIENCES.map(({ key }) => key) },
          },
          jurisdictions: {
            type: 'array',
            items: { type: 'string', enum: [...STATE_JURISDICTIONS] },
          },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async (input, options) => {
        assertAllowedKeys(input, ['audiences', 'jurisdictions']);
        const params = new URLSearchParams();
        if (input.audiences !== undefined) {
          if (!Array.isArray(input.audiences)) {
            throw new TypeError('audiences must be an array of audience keys');
          }
          const allowed = new Set<string>(AUDIENCES.map(({ key }) => key));
          const list = input.audiences.map((value) => {
            if (typeof value !== 'string' || !allowed.has(value)) {
              throw new TypeError(`Invalid audience: ${String(value)}`);
            }
            return value;
          });
          if (list.length > 0) params.set('who', list.join(','));
        }
        if (input.jurisdictions !== undefined) {
          if (!Array.isArray(input.jurisdictions)) {
            throw new TypeError('jurisdictions must be an array of state or territory keys');
          }
          const allowed = new Set<string>(STATE_JURISDICTIONS);
          const list = input.jurisdictions.map((value) => {
            if (typeof value !== 'string' || !allowed.has(value)) {
              throw new TypeError(`Invalid jurisdiction: ${String(value)}`);
            }
            return value;
          });
          if (list.length > 0) params.set('j', list.join(','));
        }
        const query = params.toString();
        const { data: groups } = await fetchApi<unknown[]>(
          query ? `/api/rule-finder?${query}` : '/api/rule-finder',
          fetchImpl,
          options?.signal,
        );
        return { groups };
      },
    },
    {
      name: 'search_clauses',
      title: 'Search Australian AI policy clauses and sections',
      description:
        'Search semantic and pinpointed clauses across verified Australian AI policies, legislation, practice notes, and frameworks. Returns excerpts or verbatim text (per source licence), locators, citations, and SHA-256 hashes.',
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            minLength: 1,
            maxLength: 300,
            description: 'Natural-language legal question, topic, or pinpoint (e.g. "NSW court affidavit AI" or "APP 1.7 automated decisions").',
          },
          jurisdiction: { type: 'string', enum: [...JURISDICTIONS] },
          type: { type: 'string', enum: [...POLICY_TYPES] },
          legalForce: {
            type: 'string',
            enum: LEGAL_FORCES.map(({ key }) => key),
          },
          clauseKind: { type: 'string', enum: [...CLAUSE_KINDS] },
          policyId: { type: 'string', maxLength: 200 },
          limit: { type: 'integer', minimum: 1, maximum: 30, default: 10 },
          offset: { type: 'integer', minimum: 0, default: 0 },
        },
        required: ['query'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async (input, options) => {
        assertAllowedKeys(input, [
          'query',
          'jurisdiction',
          'type',
          'legalForce',
          'clauseKind',
          'policyId',
          'limit',
          'offset',
        ]);
        const query = optionalString(input, 'query', 300);
        if (!query) throw new TypeError('query must be a non-empty string');
        const params = new URLSearchParams({ q: query });
        const filters = {
          jurisdiction: optionalEnum(input, 'jurisdiction', JURISDICTIONS),
          type: optionalEnum(input, 'type', POLICY_TYPES),
          legalForce: optionalEnum(
            input,
            'legalForce',
            LEGAL_FORCES.map(({ key }) => key),
          ),
          clauseKind: optionalEnum(input, 'clauseKind', CLAUSE_KINDS),
          policyId: optionalString(input, 'policyId', 200),
        };
        for (const [key, value] of Object.entries(filters)) {
          if (value) params.set(key, value);
        }
        params.set('limit', String(optionalInteger(input, 'limit', 1, 30) ?? 10));
        const offset = optionalInteger(input, 'offset', 0);
        if (offset !== undefined) params.set('offset', String(offset));

        const { data: clauses, total = 0 } = await fetchApi<unknown[]>(
          `/api/search/clauses?${params}`,
          fetchImpl,
          options?.signal,
        );
        return {
          total,
          offset: offset ?? 0,
          count: clauses.length,
          clauses,
        };
      },
    },
  ];
}

export async function registerPolicaiWebMcpTools(
  modelContext: WebMcpModelContext,
  fetchImpl: Fetch = fetch,
  signal?: AbortSignal,
) {
  await Promise.all(
    createTools(fetchImpl).map((tool) =>
      modelContext.registerTool(tool, { signal }),
    ),
  );
}

export function WebMcpTools() {
  useEffect(() => {
    const modelContext = (
      document as Document & { modelContext?: WebMcpModelContext }
    ).modelContext;
    if (!modelContext) return;

    const controller = new AbortController();
    void registerPolicaiWebMcpTools(
      modelContext,
      window.fetch.bind(window),
      controller.signal,
    ).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        console.warn('Policai WebMCP tool registration failed', error);
      }
    });

    return () => controller.abort();
  }, []);

  return null;
}
