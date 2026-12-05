import { z } from "zod";
import { CLAUSE_KINDS } from "@/lib/chunks/types";
import { OBLIGATION_DOMAINS, OBLIGATION_MODALITIES } from "@/lib/obligations";
import { STATE_JURISDICTIONS } from "@/lib/rule-finder/questions";
import {
  AUDIENCES,
  LEGAL_FORCES,
  type Audience,
  type LegalForce,
} from "@/lib/rule-finder/scope";
import {
  ARTICLE_TYPES,
  COURT_REQUIREMENT_MODALITIES,
  JURISDICTIONS,
  POLICY_TYPES,
  type Jurisdiction,
} from "@/types";
import { PUBLIC_OBLIGATION_STATUSES } from "./public-obligations";

export const PUBLIC_REGISTER_NOTICE =
  "Policai is an unofficial register for informational purposes only and does not provide legal advice. Verify every obligation, clause, and date against the official source URL.";

export const PUBLIC_READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  idempotentHint: true,
  destructiveHint: false,
  openWorldHint: false,
} as const;

const PUBLIC_POLICY_STATUSES = [
  "proposed",
  "active",
  "amended",
  "superseded",
  "closed",
  "repealed",
] as const;

const DEVELOPMENT_PUBLIC_STATUSES = ["detected", "promoted"] as const;
const AGENCY_LEVELS = ["federal", "state"] as const;

const AUDIENCE_KEYS = AUDIENCES.map(({ key }) => key) as [
  Audience,
  ...Audience[],
];
const LEGAL_FORCE_KEYS = LEGAL_FORCES.map(({ key }) => key) as [
  LegalForce,
  ...LegalForce[],
];
const STATE_JURISDICTION_KEYS = STATE_JURISDICTIONS as [
  Jurisdiction,
  ...Jurisdiction[],
];

const jurisdictionSchema = z.enum(JURISDICTIONS);
const defaultLimitSchema = z.number().int().min(1).max(100).optional();

export function policaiPolicyUrl(policyId: string): string {
  return `https://policai.org/policies/${encodeURIComponent(policyId)}`;
}

export function policaiAnalysisUrl(slug: string): string {
  return `https://policai.org/analysis/${encodeURIComponent(slug)}`;
}

export const PUBLIC_TOOL_SCHEMAS = {
  search_policies: {
    query: z.string().max(200).optional(),
    jurisdiction: jurisdictionSchema.optional(),
    type: z.enum(POLICY_TYPES).optional(),
    status: z.enum(PUBLIC_POLICY_STATUSES).optional(),
    limit: defaultLimitSchema,
  },
  get_policy: {
    id: z.string().min(1).max(200),
  },
  search_court_requirements: {
    query: z.string().max(200).optional(),
    jurisdiction: jurisdictionSchema.optional(),
    policyId: z.string().max(200).optional(),
    actor: z.string().max(200).optional(),
    modality: z.enum(COURT_REQUIREMENT_MODALITIES).optional(),
    topic: z.string().max(200).optional(),
    limit: defaultLimitSchema,
    offset: z.number().int().min(0).optional(),
  },
  search_developments: {
    query: z.string().max(200).optional(),
    jurisdiction: jurisdictionSchema.optional(),
    status: z.enum(DEVELOPMENT_PUBLIC_STATUSES).optional(),
    since: z.string().max(40).optional(),
    limit: defaultLimitSchema,
    offset: z.number().int().min(0).optional(),
  },
  list_timeline: {
    jurisdiction: jurisdictionSchema.optional(),
    limit: defaultLimitSchema,
  },
  list_agencies: {
    level: z.enum(AGENCY_LEVELS).optional(),
    jurisdiction: jurisdictionSchema.optional(),
    commonwealth: z.boolean().optional(),
    limit: defaultLimitSchema,
  },
  get_status: {},
  list_obligations: {
    domain: z.enum(OBLIGATION_DOMAINS).optional(),
    jurisdiction: jurisdictionSchema.optional(),
    policyId: z.string().max(200).optional(),
    modality: z.enum(OBLIGATION_MODALITIES).optional(),
    status: z.enum(PUBLIC_OBLIGATION_STATUSES).optional(),
    q: z.string().max(200).optional(),
    limit: z.number().int().min(1).max(200).optional(),
    offset: z.number().int().min(0).optional(),
  },
  find_rules: {
    audiences: z.array(z.enum(AUDIENCE_KEYS)).max(12).optional(),
    jurisdictions: z.array(z.enum(STATE_JURISDICTION_KEYS)).max(8).optional(),
  },
  search_clauses: {
    q: z.string().min(1).max(300),
    jurisdiction: jurisdictionSchema.optional(),
    type: z.enum(POLICY_TYPES).optional(),
    legalForce: z.enum(LEGAL_FORCE_KEYS).optional(),
    clauseKind: z.enum(CLAUSE_KINDS).optional(),
    policyId: z.string().max(200).optional(),
    policyIds: z.array(z.string().min(1).max(200)).max(120).optional(),
    limit: z.number().int().min(1).max(30).optional(),
    offset: z.number().int().min(0).optional(),
  },
  get_policy_chunks: {
    policyId: z.string().min(1).max(200),
    clauseKind: z.enum(CLAUSE_KINDS).optional(),
    limit: z.number().int().min(1).max(200).optional(),
    offset: z.number().int().min(0).max(10_000).optional(),
  },
  list_analysis: {
    type: z.enum(ARTICLE_TYPES).optional(),
    citing: z.string().max(200).optional(),
    query: z.string().max(200).optional(),
    limit: defaultLimitSchema,
  },
} as const;

export type PublicMcpToolName = keyof typeof PUBLIC_TOOL_SCHEMAS;

export interface PublicMcpToolDefinition {
  name: PublicMcpToolName;
  title: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties: false;
  };
  annotations: typeof PUBLIC_READ_ONLY_ANNOTATIONS;
}

export const PUBLIC_MCP_TOOLS: readonly PublicMcpToolDefinition[] = [
  {
    name: "search_policies",
    title: "Search Australian AI policies",
    description:
      "Search the verified public Policai register. Results contain compact summaries, official source URLs, and canonical Policai URLs. Informational only; not legal advice.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 200 },
        jurisdiction: { type: "string", enum: [...JURISDICTIONS] },
        type: { type: "string", enum: [...POLICY_TYPES] },
        status: { type: "string", enum: [...PUBLIC_POLICY_STATUSES] },
        limit: { type: "integer", minimum: 1, maximum: 100 },
      },
      additionalProperties: false,
    },
    annotations: PUBLIC_READ_ONLY_ANNOTATIONS,
  },
  {
    name: "get_policy",
    title: "Get an Australian AI policy",
    description:
      "Get one verified public policy record by its Policai ID with official source URL provenance. Informational only; not legal advice.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", minLength: 1, maxLength: 200 },
      },
      required: ["id"],
      additionalProperties: false,
    },
    annotations: PUBLIC_READ_ONLY_ANNOTATIONS,
  },
  {
    name: "search_court_requirements",
    title: "Search verified Australian court AI requirements",
    description:
      "Search reviewer-verified requirements extracted from court and tribunal AI instruments, with actor, modality, pinpoint quote, and official source URL. Informational only; not legal advice.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 200 },
        jurisdiction: { type: "string", enum: [...JURISDICTIONS] },
        policyId: { type: "string", maxLength: 200 },
        actor: { type: "string", maxLength: 200 },
        modality: {
          type: "string",
          enum: [...COURT_REQUIREMENT_MODALITIES],
        },
        topic: { type: "string", maxLength: 200 },
        limit: { type: "integer", minimum: 1, maximum: 100 },
        offset: { type: "integer", minimum: 0 },
      },
      additionalProperties: false,
    },
    annotations: PUBLIC_READ_ONLY_ANNOTATIONS,
  },
  {
    name: "search_developments",
    title: "Search Australian AI policy developments",
    description:
      "Search the public developments feed. Machine-classified items remain marked as needing review. Informational only; not legal advice.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 200 },
        jurisdiction: { type: "string", enum: [...JURISDICTIONS] },
        status: { type: "string", enum: [...DEVELOPMENT_PUBLIC_STATUSES] },
        since: { type: "string", maxLength: 40 },
        limit: { type: "integer", minimum: 1, maximum: 100 },
        offset: { type: "integer", minimum: 0 },
      },
      additionalProperties: false,
    },
    annotations: PUBLIC_READ_ONLY_ANNOTATIONS,
  },
  {
    name: "list_timeline",
    title: "List Australian AI policy timeline events",
    description:
      "List verified public timeline events, newest first, with official source URLs. Informational only; not legal advice.",
    inputSchema: {
      type: "object",
      properties: {
        jurisdiction: { type: "string", enum: [...JURISDICTIONS] },
        limit: { type: "integer", minimum: 1, maximum: 100 },
      },
      additionalProperties: false,
    },
    annotations: PUBLIC_READ_ONLY_ANNOTATIONS,
  },
  {
    name: "list_agencies",
    title: "List Australian agencies with AI policy information",
    description:
      "List public agency records and AI transparency information. Informational only; not legal advice.",
    inputSchema: {
      type: "object",
      properties: {
        level: { type: "string", enum: [...AGENCY_LEVELS] },
        jurisdiction: { type: "string", enum: [...JURISDICTIONS] },
        commonwealth: { type: "boolean" },
        limit: { type: "integer", minimum: 1, maximum: 100 },
      },
      additionalProperties: false,
    },
    annotations: PUBLIC_READ_ONLY_ANNOTATIONS,
  },
  {
    name: "get_status",
    title: "Get Policai collection status",
    description: "Get public collection health and freshness timestamps.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: PUBLIC_READ_ONLY_ANNOTATIONS,
  },
  {
    name: "list_obligations",
    title: "List non-court Australian AI obligations",
    description:
      "Query primary-sourced non-court obligations extracted from Australian AI instruments, with actor, modality, verbatim quote, pinpoint, SHA-256 content hash, and official source URL. Informational only; not legal advice.",
    inputSchema: {
      type: "object",
      properties: {
        domain: { type: "string", enum: [...OBLIGATION_DOMAINS] },
        jurisdiction: { type: "string", enum: [...JURISDICTIONS] },
        policyId: { type: "string", maxLength: 200 },
        modality: { type: "string", enum: [...OBLIGATION_MODALITIES] },
        status: { type: "string", enum: [...PUBLIC_OBLIGATION_STATUSES] },
        q: { type: "string", maxLength: 200 },
        limit: { type: "integer", minimum: 1, maximum: 200 },
        offset: { type: "integer", minimum: 0 },
      },
      additionalProperties: false,
    },
    annotations: PUBLIC_READ_ONLY_ANNOTATIONS,
  },
  {
    name: "find_rules",
    title: "Find Australian AI rules by audience and jurisdiction",
    description:
      "Filter reviewed register rules by audience and state or territory jurisdiction, grouped by legal force, with verbatim scope quotes, pinpoints, official source URLs, and Policai URLs. Commonwealth rules are always included. Informational only; not legal advice.",
    inputSchema: {
      type: "object",
      properties: {
        audiences: {
          type: "array",
          maxItems: 12,
          items: { type: "string", enum: [...AUDIENCE_KEYS] },
        },
        jurisdictions: {
          type: "array",
          maxItems: 8,
          items: { type: "string", enum: [...STATE_JURISDICTION_KEYS] },
        },
      },
      additionalProperties: false,
    },
    annotations: PUBLIC_READ_ONLY_ANNOTATIONS,
  },
  {
    name: "search_clauses",
    title: "Search Australian AI policy clauses",
    description:
      "Search licence-sanitized clauses across verified public Australian AI instruments with pinpoint citations, excerpts, SHA-256 hashes, official source URLs, and Policai URLs. Informational only; not legal advice.",
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string", minLength: 1, maxLength: 300 },
        jurisdiction: { type: "string", enum: [...JURISDICTIONS] },
        type: { type: "string", enum: [...POLICY_TYPES] },
        legalForce: { type: "string", enum: [...LEGAL_FORCE_KEYS] },
        clauseKind: { type: "string", enum: [...CLAUSE_KINDS] },
        policyId: { type: "string", maxLength: 200 },
        policyIds: {
          type: "array",
          maxItems: 120,
          items: { type: "string", minLength: 1, maxLength: 200 },
        },
        limit: { type: "integer", minimum: 1, maximum: 30 },
        offset: { type: "integer", minimum: 0 },
      },
      required: ["q"],
      additionalProperties: false,
    },
    annotations: PUBLIC_READ_ONLY_ANNOTATIONS,
  },
  {
    name: "get_policy_chunks",
    title: "Get clauses for one Australian AI policy",
    description:
      "Get licence-sanitized structured clauses for a single verified public policy by Policai ID, with pinpoint locators, SHA-256 hashes, official source URL, and Policai URL. Informational only; not legal advice.",
    inputSchema: {
      type: "object",
      properties: {
        policyId: { type: "string", minLength: 1, maxLength: 200 },
        clauseKind: { type: "string", enum: [...CLAUSE_KINDS] },
        limit: { type: "integer", minimum: 1, maximum: 200 },
        offset: { type: "integer", minimum: 0, maximum: 10000 },
      },
      required: ["policyId"],
      additionalProperties: false,
    },
    annotations: PUBLIC_READ_ONLY_ANNOTATIONS,
  },
  {
    name: "list_analysis",
    title: "List published Policai analysis articles",
    description:
      "List metadata for published Policai analysis pieces (weekly briefings, instrument notes, and explainers) with citations to register policies and canonical URLs. Informational only; not legal advice.",
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: [...ARTICLE_TYPES] },
        citing: { type: "string", maxLength: 200 },
        query: { type: "string", maxLength: 200 },
        limit: { type: "integer", minimum: 1, maximum: 100 },
      },
      additionalProperties: false,
    },
    annotations: PUBLIC_READ_ONLY_ANNOTATIONS,
  },
];

export const PUBLIC_MCP_TOOL_MAP = new Map<
  PublicMcpToolName,
  PublicMcpToolDefinition
>(PUBLIC_MCP_TOOLS.map((tool) => [tool.name, tool]));
