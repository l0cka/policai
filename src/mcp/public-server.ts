#!/usr/bin/env tsx
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  handleFindRules,
  handleGetPolicy,
  handleGetPolicyChunks,
  handleGetStatus,
  handleListAgencies,
  handleListAnalysis,
  handleListObligations,
  handleListTimeline,
  handleSearchClauses,
  handleSearchCourtRequirements,
  handleSearchDevelopments,
  handleSearchPolicies,
  toPublicToolText,
} from "./public-tool-handlers";
import {
  PUBLIC_MCP_TOOL_MAP,
  PUBLIC_READ_ONLY_ANNOTATIONS,
  PUBLIC_TOOL_SCHEMAS,
  type PublicMcpToolName,
} from "./public-tools";

const server = new McpServer({
  name: "policai",
  version: "1.0.0",
});

function toolMeta(name: PublicMcpToolName) {
  const definition = PUBLIC_MCP_TOOL_MAP.get(name)!;
  return {
    title: definition.title,
    description: definition.description,
    annotations: PUBLIC_READ_ONLY_ANNOTATIONS,
  };
}

server.registerTool(
  "search_policies",
  {
    ...toolMeta("search_policies"),
    inputSchema: PUBLIC_TOOL_SCHEMAS.search_policies,
  },
  async (input) => toPublicToolText(await handleSearchPolicies(input)),
);

server.registerTool(
  "get_policy",
  {
    ...toolMeta("get_policy"),
    inputSchema: PUBLIC_TOOL_SCHEMAS.get_policy,
  },
  async (input) => toPublicToolText(await handleGetPolicy(input)),
);

server.registerTool(
  "search_court_requirements",
  {
    ...toolMeta("search_court_requirements"),
    inputSchema: PUBLIC_TOOL_SCHEMAS.search_court_requirements,
  },
  async (input) =>
    toPublicToolText(await handleSearchCourtRequirements(input)),
);

server.registerTool(
  "search_developments",
  {
    ...toolMeta("search_developments"),
    inputSchema: PUBLIC_TOOL_SCHEMAS.search_developments,
  },
  async (input) => toPublicToolText(await handleSearchDevelopments(input)),
);

server.registerTool(
  "list_timeline",
  {
    ...toolMeta("list_timeline"),
    inputSchema: PUBLIC_TOOL_SCHEMAS.list_timeline,
  },
  async (input) => toPublicToolText(await handleListTimeline(input)),
);

server.registerTool(
  "list_agencies",
  {
    ...toolMeta("list_agencies"),
    inputSchema: PUBLIC_TOOL_SCHEMAS.list_agencies,
  },
  async (input) => toPublicToolText(await handleListAgencies(input)),
);

server.registerTool(
  "get_status",
  {
    ...toolMeta("get_status"),
    inputSchema: PUBLIC_TOOL_SCHEMAS.get_status,
  },
  async () => toPublicToolText(await handleGetStatus()),
);

server.registerTool(
  "list_obligations",
  {
    ...toolMeta("list_obligations"),
    inputSchema: PUBLIC_TOOL_SCHEMAS.list_obligations,
  },
  async (input) => toPublicToolText(await handleListObligations(input)),
);

server.registerTool(
  "find_rules",
  {
    ...toolMeta("find_rules"),
    inputSchema: PUBLIC_TOOL_SCHEMAS.find_rules,
  },
  async (input) => toPublicToolText(await handleFindRules(input)),
);

server.registerTool(
  "search_clauses",
  {
    ...toolMeta("search_clauses"),
    inputSchema: PUBLIC_TOOL_SCHEMAS.search_clauses,
  },
  async (input) => toPublicToolText(await handleSearchClauses(input)),
);

server.registerTool(
  "get_policy_chunks",
  {
    ...toolMeta("get_policy_chunks"),
    inputSchema: PUBLIC_TOOL_SCHEMAS.get_policy_chunks,
  },
  async (input) => toPublicToolText(await handleGetPolicyChunks(input)),
);

server.registerTool(
  "list_analysis",
  {
    ...toolMeta("list_analysis"),
    inputSchema: PUBLIC_TOOL_SCHEMAS.list_analysis,
  },
  async (input) => toPublicToolText(await handleListAnalysis(input)),
);

async function main() {
  await server.connect(new StdioServerTransport());
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
