import {
  getPrimaryPolicyDate,
  type Jurisdiction,
  type Policy,
  type PolicyType,
} from '@/types';
import { getThemeLabel, type ThemeId } from '@/lib/themes';

export type NetworkEdgeKind = 'thematic' | 'formal';
export type FormalRelationship = 'superseded_by';

export interface NetworkNode {
  id: string;
  title: string;
  jurisdiction: Jurisdiction;
  type: PolicyType;
  themes: ThemeId[];
  effectiveDate: string;
  supersededBy?: string;
}

export interface NetworkEdge {
  source: string;
  target: string;
  kind: NetworkEdgeKind;
  weight: number;
  sharedThemes: string[];
  crossJurisdiction: boolean;
  formalRelationship?: FormalRelationship;
}

export interface NetworkConnection {
  node: NetworkNode;
  kinds: NetworkEdgeKind[];
  sharedThemes: string[];
  weight: number;
  crossJurisdiction: boolean;
  formalLabel?: string;
}

function getSharedThemes(a: NetworkNode, b: NetworkNode): ThemeId[] {
  return a.themes.filter((theme) => b.themes.includes(theme));
}

export function buildNetworkData(policies: Policy[]): {
  nodes: NetworkNode[];
  edges: NetworkEdge[];
} {
  const nodes: NetworkNode[] = policies
    .filter((policy) => policy.status !== 'trashed')
    .map((policy) => {
      const primaryDate = getPrimaryPolicyDate(policy);
      return {
        id: policy.id,
        title: policy.title,
        jurisdiction: policy.jurisdiction,
        type: policy.type,
        themes: policy.themes,
        effectiveDate:
          typeof primaryDate.date === 'string'
            ? primaryDate.date
            : primaryDate.date.toISOString().slice(0, 10),
        supersededBy: policy.supersededBy,
      };
    });

  const edges: NetworkEdge[] = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i];
      const b = nodes[j];
      const sharedThemes = getSharedThemes(a, b);
      const crossJurisdiction = a.jurisdiction !== b.jurisdiction;
      const threshold = crossJurisdiction ? 3 : 2;

      if (sharedThemes.length >= threshold) {
        edges.push({
          source: a.id,
          target: b.id,
          kind: 'thematic',
          weight: sharedThemes.length,
          sharedThemes: sharedThemes.map(getThemeLabel),
          crossJurisdiction,
        });
      }
    }
  }

  const nodeIds = new Set(nodes.map((node) => node.id));
  for (const node of nodes) {
    if (!node.supersededBy || !nodeIds.has(node.supersededBy)) continue;
    const target = nodes.find((candidate) => candidate.id === node.supersededBy);
    edges.push({
      source: node.id,
      target: node.supersededBy,
      kind: 'formal',
      weight: 1,
      sharedThemes: [],
      crossJurisdiction:
        target !== undefined && target.jurisdiction !== node.jurisdiction,
      formalRelationship: 'superseded_by',
    });
  }

  return { nodes, edges };
}

export function getNetworkConnections(
  nodeId: string,
  nodes: NetworkNode[],
  edges: NetworkEdge[],
): NetworkConnection[] {
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const connections = new Map<string, NetworkConnection>();

  for (const edge of edges) {
    if (edge.source !== nodeId && edge.target !== nodeId) continue;

    const connectedId = edge.source === nodeId ? edge.target : edge.source;
    const connectedNode = nodeMap.get(connectedId);
    if (!connectedNode) continue;

    const current = connections.get(connectedId) ?? {
      node: connectedNode,
      kinds: [],
      sharedThemes: [],
      weight: 0,
      crossJurisdiction: edge.crossJurisdiction,
    };

    if (!current.kinds.includes(edge.kind)) current.kinds.push(edge.kind);
    current.weight = Math.max(current.weight, edge.weight);
    current.crossJurisdiction ||= edge.crossJurisdiction;
    current.sharedThemes = [
      ...new Set([...current.sharedThemes, ...edge.sharedThemes]),
    ];

    if (edge.formalRelationship === 'superseded_by') {
      current.formalLabel =
        edge.source === nodeId ? 'Superseded by' : 'Supersedes';
    }

    connections.set(connectedId, current);
  }

  return [...connections.values()].sort(
    (a, b) =>
      Number(b.kinds.includes('formal')) -
        Number(a.kinds.includes('formal')) ||
      b.weight - a.weight ||
      a.node.title.localeCompare(b.node.title, 'en-AU'),
  );
}
