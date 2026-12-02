import type {
  AuditCatalog,
  AuditCatalogPolicy,
  AuditObligation,
  AuditRuleScope,
  PackScopeParams,
} from './catalog';
import { selectPackScope } from './catalog';
import { PACK_PRODUCTS } from './pricing';

export const NON_LEGAL_ADVICE_NOTICE =
  'General information and source-evidence record-keeping infrastructure only, not legal advice. Every instrument and obligation is reproduced from primary official sources with its verified SHA-256 fingerprint on policai.org. Obtain qualified legal advice for your specific circumstances.';

export interface ExportResponseOverlay {
  readinessStatus: string;
  ownerName: string | null;
  controlNotes: string;
  evidenceLinks: { label: string; url: string }[];
  dueDate: string | null;
  attestedAt: string | null;
}

export interface AuditPackDocument {
  packTitle: string;
  packKind: PackScopeParams['packKind'];
  preparedFor: string;
  generatedAt: string;
  catalogVersion: string;
  catalogGeneratedAt: string;
  scope: PackScopeParams;
  policies: AuditCatalogPolicy[];
  scopesByPolicyId: Record<string, AuditRuleScope>;
  obligations: AuditObligation[];
  responsesByObligationId?: Record<string, ExportResponseOverlay>;
  notice: string;
}

export function buildAuditPackDocument(input: {
  catalog: AuditCatalog;
  scope: PackScopeParams;
  preparedFor: string;
  packTitle?: string;
  generatedAt?: string;
  responsesByObligationId?: Record<string, ExportResponseOverlay>;
}): AuditPackDocument {
  const selected = selectPackScope(input.catalog, input.scope);
  return {
    packTitle: input.packTitle ?? PACK_PRODUCTS[input.scope.packKind].name,
    packKind: input.scope.packKind,
    preparedFor: input.preparedFor,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    catalogVersion: input.catalog.catalogVersion,
    catalogGeneratedAt: input.catalog.generatedAt,
    scope: input.scope,
    policies: selected.policies,
    scopesByPolicyId: selected.scopesByPolicyId,
    obligations: selected.obligations,
    responsesByObligationId: input.responsesByObligationId,
    notice: NON_LEGAL_ADVICE_NOTICE,
  };
}

function escapeCsvCell(value: string): string {
  const normalized = value.replace(/\r\n/g, '\n');
  if (/[",\n]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

export function renderAuditPackCsv(doc: AuditPackDocument): string {
  const policyById = new Map(doc.policies.map((policy) => [policy.id, policy]));
  const headers = [
    'policy_id',
    'instrument_title',
    'jurisdiction',
    'legal_force',
    'obligation_id',
    'domain',
    'actor',
    'modality',
    'action',
    'conditions',
    'exceptions',
    'locator',
    'verbatim_quote',
    'source_url',
    'source_sha256',
    'verified_at',
    'readiness_status',
    'owner',
    'evidence_notes',
  ];

  const rows: string[][] = [];
  for (const obligation of doc.obligations) {
    const policy = policyById.get(obligation.policyId);
    const scope = doc.scopesByPolicyId[obligation.policyId];
    const response = doc.responsesByObligationId?.[obligation.id];
    const evidenceSummary = [
      response?.controlNotes ?? '',
      ...(response?.evidenceLinks ?? []).map((link) => `${link.label}: ${link.url}`),
      response?.attestedAt ? `Attested: ${response.attestedAt}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    rows.push([
      obligation.policyId,
      policy?.title ?? obligation.policyId,
      policy?.jurisdiction ?? '',
      scope?.legalForce ?? '',
      obligation.id,
      obligation.domain,
      obligation.actor,
      obligation.modality,
      obligation.action,
      obligation.conditions.join('; '),
      obligation.exceptions.join('; '),
      obligation.source.locator,
      obligation.source.quote,
      obligation.source.url,
      obligation.source.contentHash,
      obligation.reviewedAt ?? policy?.checkedAt ?? '',
      response?.readinessStatus ?? 'not_assessed',
      response?.ownerName ?? '',
      evidenceSummary,
    ]);
  }

  for (const policy of doc.policies) {
    if (doc.obligations.some((item) => item.policyId === policy.id)) continue;
    const scope = doc.scopesByPolicyId[policy.id];
    rows.push([
      policy.id,
      policy.title,
      policy.jurisdiction,
      scope?.legalForce ?? '',
      '',
      policy.type,
      '',
      '',
      '',
      '',
      '',
      scope?.scope?.pinpoint ?? '',
      scope?.scope?.quote ?? '',
      policy.sourceUrl,
      policy.sourceContentHash,
      policy.checkedAt ?? '',
      'not_assessed',
      '',
      '',
    ]);
  }

  return [headers, ...rows]
    .map((line) => line.map(escapeCsvCell).join(','))
    .join('\r\n');
}

export function renderAuditPackMarkdown(doc: AuditPackDocument): string {
  const lines: string[] = [
    `# ${doc.packTitle}`,
    '',
    `- **Prepared for:** ${doc.preparedFor}`,
    `- **Generated at:** ${doc.generatedAt}`,
    `- **Policai catalog SHA-256:** \`${doc.catalogVersion}\``,
    `- **Instruments in scope:** ${doc.policies.length}`,
    `- **Structured obligations:** ${doc.obligations.length}`,
    '',
    `> ${doc.notice}`,
    '',
    '## Instruments & Provenance',
    '',
  ];

  for (const policy of doc.policies) {
    const scope = doc.scopesByPolicyId[policy.id];
    lines.push(`### ${policy.title}`);
    lines.push(
      `- Jurisdiction: \`${policy.jurisdiction}\` · Type: \`${policy.type}\` · Status: \`${policy.status}\`${scope?.legalForce ? ` · Legal force: \`${scope.legalForce}\`` : ''}`,
    );
    lines.push(`- Primary source: ${policy.sourceUrl}`);
    lines.push(`- Source SHA-256: \`${policy.sourceContentHash}\``);
    if (scope?.scope) {
      lines.push(`- Scope (${scope.scope.pinpoint}): "${scope.scope.quote}"`);
    }
    const items = doc.obligations.filter((item) => item.policyId === policy.id);
    if (items.length > 0) {
      lines.push('');
      for (const item of items) {
        const response = doc.responsesByObligationId?.[item.id];
        lines.push(
          `- **[${item.modality.toUpperCase()}] ${item.actor}:** ${item.action} _(${item.source.locator})_${response ? ` — Status: \`${response.readinessStatus}\`` : ''}`,
        );
        lines.push(`  > "${item.source.quote}"`);
        if (response?.ownerName || response?.controlNotes || response?.evidenceLinks.length) {
          const detailParts = [
            response.ownerName ? `Owner: ${response.ownerName}` : '',
            response.dueDate ? `Due: ${response.dueDate}` : '',
            response.attestedAt ? `Attested: ${response.attestedAt}` : '',
            response.controlNotes ? `Notes: ${response.controlNotes}` : '',
            response.evidenceLinks.length
              ? `Evidence: ${response.evidenceLinks.map((link) => `[${link.label}](${link.url})`).join(', ')}`
              : '',
          ].filter(Boolean);
          lines.push(`  - ${detailParts.join(' · ')}`);
        }
      }
    }
    lines.push('');
  }

  return lines.join('\n');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderAuditPackHtml(doc: AuditPackDocument): string {
  const sections = doc.policies
    .map((policy) => {
      const scope = doc.scopesByPolicyId[policy.id];
      const items = doc.obligations.filter((item) => item.policyId === policy.id);
      const itemRows = items
        .map((item) => {
          const response = doc.responsesByObligationId?.[item.id];
          const status = response?.readinessStatus ?? 'not_assessed';
          const ownerParts = [
            response?.ownerName ? `<strong>${escapeHtml(response.ownerName)}</strong>` : '',
            response?.dueDate ? `Due ${escapeHtml(response.dueDate)}` : '',
            response?.controlNotes ? escapeHtml(response.controlNotes) : '',
            ...(response?.evidenceLinks ?? []).map(
              (link) => `<a href="${escapeHtml(link.url)}">${escapeHtml(link.label)}</a>`,
            ),
            response?.attestedAt ? `Attested ${escapeHtml(response.attestedAt.slice(0, 10))}` : '',
          ].filter(Boolean);
          return `<tr>
            <td><code>${escapeHtml(item.modality)}</code></td>
            <td>${escapeHtml(item.actor)}</td>
            <td>${escapeHtml(item.action)}<div class="quote">&ldquo;${escapeHtml(item.source.quote)}&rdquo; (${escapeHtml(item.source.locator)})</div></td>
            <td><code>${escapeHtml(status)}</code></td>
            <td>${ownerParts.join('<br />')}</td>
          </tr>`;
        })
        .join('\n');

      return `<section class="instrument">
        <h2>${escapeHtml(policy.title)}</h2>
        <p class="meta">${escapeHtml(policy.jurisdiction)} &middot; ${escapeHtml(policy.type)} &middot; ${escapeHtml(policy.status)}${scope?.legalForce ? ` &middot; ${escapeHtml(scope.legalForce)}` : ''}</p>
        <p class="meta">Source: <a href="${escapeHtml(policy.sourceUrl)}">${escapeHtml(policy.sourceUrl)}</a> &middot; SHA-256: <code>${escapeHtml(policy.sourceContentHash.slice(0, 16))}…</code></p>
        ${scope?.scope ? `<blockquote>&ldquo;${escapeHtml(scope.scope.quote)}&rdquo; — ${escapeHtml(scope.scope.pinpoint)}</blockquote>` : ''}
        ${items.length > 0 ? `<table><thead><tr><th>Modality</th><th>Actor</th><th>Obligation &amp; Source Quote</th><th>Status</th><th>Owner / Evidence</th></tr></thead><tbody>${itemRows}</tbody></table>` : ''}
      </section>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en-AU">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(doc.packTitle)}</title>
  <style>
    body { font-family: Arial, sans-serif; color: #1f2924; background: #fbfaf7; margin: 2rem auto; max-width: 960px; line-height: 1.5; }
    h1, h2 { font-family: Georgia, serif; }
    .meta { font-size: 0.82rem; color: #526058; margin: 0.25rem 0; }
    .notice { border-left: 3px solid #1e4d3a; padding: 0.75rem 1rem; background: #f2efe8; font-size: 0.85rem; margin: 1.25rem 0; }
    .instrument { border-top: 1px solid #d7d2c6; padding-top: 1rem; margin-top: 1.5rem; break-inside: avoid; }
    blockquote { border-left: 2px solid #c5bfb2; margin: 0.5rem 0; padding-left: 0.75rem; font-style: italic; }
    table { width: 100%; border-collapse: collapse; margin-top: 0.75rem; font-size: 0.84rem; }
    th, td { border: 1px solid #d7d2c6; padding: 0.45rem; text-align: left; vertical-align: top; }
    th { background: #f2efe8; }
    .quote { font-size: 0.78rem; color: #526058; margin-top: 0.25rem; }
    @media print { body { background: #fff; margin: 0; max-width: none; } }
  </style>
</head>
<body>
  <h1>${escapeHtml(doc.packTitle)}</h1>
  <p class="meta">Prepared for: ${escapeHtml(doc.preparedFor)} &middot; Generated: ${escapeHtml(doc.generatedAt)}</p>
  <p class="meta">Policai catalog SHA-256: <code>${escapeHtml(doc.catalogVersion)}</code> &middot; ${doc.policies.length} instruments &middot; ${doc.obligations.length} structured obligations</p>
  <div class="notice">${escapeHtml(doc.notice)}</div>
  ${sections}
</body>
</html>`;
}

export function renderAuditPackJson(doc: AuditPackDocument): string {
  return JSON.stringify(doc, null, 2);
}
