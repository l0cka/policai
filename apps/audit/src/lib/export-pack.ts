import {
  buildTrackerRows,
  computeDashboardMetrics,
  isOpenGapRow,
  sortGapRows,
  type TrackerRow,
} from './analytics';
import type {
  AuditCatalog,
  AuditCatalogPolicy,
  AuditObligation,
  AuditRuleScope,
  PackScopeParams,
} from './catalog';
import { selectPackScope } from './catalog';
import { PACK_PRODUCTS } from './pricing';
import {
  getJurisdictionLabel,
  getLegalForceLabel,
  getModalityLabel,
  getPriorityLabel,
  getReadinessStatusLabel,
  type RemediationPriority,
} from './taxonomy';
import {
  makeInstrumentObligationId,
  type DriftEventRecord,
  type ObligationResponseRecord,
  type ReadinessStatus,
} from './workspace';

export const NON_LEGAL_ADVICE_NOTICE =
  'General information and source-evidence record-keeping infrastructure only, not legal advice. Every instrument and obligation is reproduced from primary official sources with its verified SHA-256 fingerprint on policai.org. Obtain qualified legal advice for your specific circumstances.';

export type ExportView = 'full' | 'executive' | 'gaps' | 'summary';

export interface ExportRenderOptions {
  view?: ExportView;
  todayDate?: string;
}

export interface ExportResponseOverlay {
  readinessStatus: string;
  ownerName: string | null;
  controlNotes: string;
  evidenceLinks: { label: string; url: string }[];
  dueDate: string | null;
  attestedAt: string | null;
  attestedByEmail?: string | null;
  controlRef?: string | null;
  priority?: RemediationPriority;
  remediationPlan?: string;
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
  driftEvents?: DriftEventRecord[];
  notice: string;
}

export function buildAuditPackDocument(input: {
  catalog: AuditCatalog;
  scope: PackScopeParams;
  preparedFor: string;
  packTitle?: string;
  generatedAt?: string;
  responsesByObligationId?: Record<string, ExportResponseOverlay>;
  driftEvents?: DriftEventRecord[];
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
    driftEvents: input.driftEvents,
    notice: NON_LEGAL_ADVICE_NOTICE,
  };
}

function toSyntheticResponses(doc: AuditPackDocument): ObligationResponseRecord[] | undefined {
  if (!doc.responsesByObligationId) return undefined;
  const rows: ObligationResponseRecord[] = [];
  const policyById = new Map(doc.policies.map((p) => [p.id, p]));
  const policiesWithObligations = new Set<string>();

  for (const obligation of doc.obligations) {
    policiesWithObligations.add(obligation.policyId);
    const overlay = doc.responsesByObligationId[obligation.id];
    const policy = policyById.get(obligation.policyId);
    rows.push({
      id: obligation.id,
      orgId: '',
      assessmentId: '',
      policyId: obligation.policyId,
      obligationId: obligation.id,
      readinessStatus: (overlay?.readinessStatus ?? 'not_assessed') as ReadinessStatus,
      controlRef: overlay?.controlRef ?? null,
      priority: overlay?.priority ?? 'medium',
      remediationPlan: overlay?.remediationPlan ?? '',
      ownerName: overlay?.ownerName ?? null,
      controlNotes: overlay?.controlNotes ?? '',
      evidenceLinks: overlay?.evidenceLinks ?? [],
      dueDate: overlay?.dueDate ?? null,
      pinnedPolicyRevisionHash: policy?.revisionHash ?? '',
      pinnedSourceContentHash: obligation.source.contentHash || policy?.sourceContentHash || '',
      attestedBy: null,
      attestedByEmail: overlay?.attestedByEmail ?? null,
      attestedAt: overlay?.attestedAt ?? null,
      updatedAt: doc.generatedAt,
    });
  }

  for (const policy of doc.policies) {
    if (policiesWithObligations.has(policy.id)) continue;
    const instId = makeInstrumentObligationId(policy.id);
    const overlay = doc.responsesByObligationId[instId];
    rows.push({
      id: instId,
      orgId: '',
      assessmentId: '',
      policyId: policy.id,
      obligationId: instId,
      readinessStatus: (overlay?.readinessStatus ?? 'not_assessed') as ReadinessStatus,
      controlRef: overlay?.controlRef ?? null,
      priority: overlay?.priority ?? 'medium',
      remediationPlan: overlay?.remediationPlan ?? '',
      ownerName: overlay?.ownerName ?? null,
      controlNotes: overlay?.controlNotes ?? '',
      evidenceLinks: overlay?.evidenceLinks ?? [],
      dueDate: overlay?.dueDate ?? null,
      pinnedPolicyRevisionHash: policy.revisionHash,
      pinnedSourceContentHash: policy.sourceContentHash,
      attestedBy: null,
      attestedByEmail: overlay?.attestedByEmail ?? null,
      attestedAt: overlay?.attestedAt ?? null,
      updatedAt: doc.generatedAt,
    });
  }

  return rows;
}

function getDocumentRows(doc: AuditPackDocument, todayDate?: string): TrackerRow[] {
  return buildTrackerRows({
    policies: doc.policies,
    ruleScopes: doc.scopesByPolicyId,
    obligations: doc.obligations,
    responses: toSyntheticResponses(doc),
    driftEvents: doc.driftEvents,
    todayDate,
  });
}

function getOverlayForRow(
  doc: AuditPackDocument,
  row: TrackerRow,
): ExportResponseOverlay | undefined {
  return doc.responsesByObligationId?.[row.obligationId];
}

function escapeCsvCell(value: string): string {
  const crlfNormalized = value.replace(/\r\n/g, '\n');
  const normalized = /^[=+\-@\t\r]/.test(crlfNormalized) ? `'${crlfNormalized}` : crlfNormalized;
  if (/[",\n]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

export function renderAuditPackCsv(
  doc: AuditPackDocument,
  options?: ExportRenderOptions,
): string {
  const view: ExportView = options?.view ?? 'full';
  const allRows = getDocumentRows(doc, options?.todayDate);
  const selectedRows =
    view === 'gaps' ? sortGapRows(allRows.filter(isOpenGapRow)) : allRows;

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
    'control_ref',
    'priority',
    'due_date',
    'remediation_plan',
    'attested_by',
    'attested_at',
    'evidence_notes',
  ];

  const rows: string[][] = selectedRows.map((row) => {
    const response = getOverlayForRow(doc, row);
    const evidenceSummary = [
      response?.controlNotes ?? '',
      ...(response?.evidenceLinks ?? []).map((link) => `${link.label}: ${link.url}`),
      response?.attestedAt ? `Attested: ${response.attestedAt}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    return [
      row.policyId,
      row.policy.title,
      row.policy.jurisdiction,
      row.ruleScope?.legalForce ?? '',
      row.isInstrumentLevel ? (response ? row.obligationId : '') : row.obligationId,
      row.obligation?.domain ?? row.policy.type,
      row.obligation?.actor ?? '',
      row.obligation?.modality ?? '',
      row.obligation?.action ?? '',
      row.conditions.join('; '),
      row.exceptions.join('; '),
      row.obligation?.source.locator ?? row.ruleScope?.scope?.pinpoint ?? '',
      row.obligation?.source.quote ?? row.ruleScope?.scope?.quote ?? '',
      row.obligation?.source.url ?? row.policy.sourceUrl,
      row.obligation?.source.contentHash ?? row.policy.sourceContentHash,
      row.obligation?.reviewedAt ?? row.policy.checkedAt ?? '',
      response?.readinessStatus ?? 'not_assessed',
      response?.ownerName ?? '',
      response?.controlRef ?? '',
      response?.priority ?? (response ? 'medium' : ''),
      response?.dueDate ?? '',
      response?.remediationPlan ?? '',
      response?.attestedByEmail ?? '',
      response?.attestedAt ?? '',
      evidenceSummary,
    ];
  });

  return [headers, ...rows]
    .map((line) => line.map(escapeCsvCell).join(','))
    .join('\r\n');
}

export function renderAuditPackMarkdown(
  doc: AuditPackDocument,
  options?: ExportRenderOptions,
): string {
  const view: ExportView = options?.view ?? 'full';
  const todayDate = options?.todayDate ?? new Date().toISOString().slice(0, 10);
  const allRows = getDocumentRows(doc, todayDate);
  const metrics = computeDashboardMetrics(allRows, {
    policies: doc.policies,
    driftEvents: doc.driftEvents,
    todayDate,
  });

  const headingSuffix =
    view === 'executive'
      ? ' — Executive Readiness Report'
      : view === 'gaps'
        ? ' — Gap & Remediation Register'
        : view === 'summary'
          ? ' — Board Summary'
          : '';

  const lines: string[] = [
    `# ${doc.packTitle}${headingSuffix}`,
    '',
    `- **Prepared for:** ${doc.preparedFor}`,
    `- **Generated at:** ${doc.generatedAt}`,
    `- **Policai catalog SHA-256:** \`${doc.catalogVersion}\``,
    `- **Instruments in scope:** ${doc.policies.length}`,
    `- **Structured obligations:** ${doc.obligations.length}`,
  ];

  if (doc.responsesByObligationId) {
    lines.push(
      `- **Human-assessed coverage:** ${metrics.assessedCount}/${metrics.total} (${metrics.assessedPercent}%) · Evidence recorded: ${metrics.evidenceRecorded} · Open gaps: ${metrics.gapIdentified} · Drift review required: ${metrics.driftReviewRequired} · Not applicable: ${metrics.notApplicable} · Not assessed: ${metrics.notAssessed}`,
    );
    lines.push(
      `- **Overdue remediations:** ${metrics.overdueGapsCount} · **Unacknowledged drifts:** ${metrics.unacknowledgedDriftsCount}`,
    );
  }

  lines.push('', `> ${doc.notice}`, '');

  if (view === 'gaps') {
    const gapRows = sortGapRows(allRows.filter(isOpenGapRow));
    lines.push('## Open Gaps & Drift Reviews', '');
    if (gapRows.length === 0) {
      lines.push('No open gaps or pending drift reviews recorded.');
      return lines.join('\n');
    }
    for (const row of gapRows) {
      const response = getOverlayForRow(doc, row);
      const badge = row.isInstrumentLevel
        ? 'INSTRUMENT'
        : row.modality.toUpperCase();
      lines.push(
        `- **[${badge}] ${row.policy.title}** — ${row.action} _(${row.locator})_ — Status: \`${row.readinessStatus}\``,
      );
      if (row.quote) {
        lines.push(`  > "${row.quote}"`);
      }
      const metaParts = [
        response?.controlRef ? `Control ref: \`${response.controlRef}\`` : '',
        `Priority: \`${row.priority}\``,
        response?.ownerName ? `Owner: ${response.ownerName}` : 'Owner: Unassigned',
        response?.dueDate ? `Due: ${response.dueDate}` : '',
        response?.attestedByEmail ? `Attested by: ${response.attestedByEmail}` : '',
        response?.attestedAt ? `Attested at: ${response.attestedAt}` : '',
        response?.remediationPlan ? `Remediation plan: ${response.remediationPlan}` : '',
        response?.controlNotes ? `Notes: ${response.controlNotes}` : '',
      ].filter(Boolean);
      lines.push(`  - ${metaParts.join(' · ')}`);
    }
    return lines.join('\n');
  }

  if (view === 'executive' || view === 'summary') {
    lines.push('## Coverage by Jurisdiction', '');
    for (const item of metrics.jurisdictionBreakdown) {
      lines.push(
        `- **${item.label}:** ${item.total} tracked item(s)${doc.responsesByObligationId ? ` (Evidence: ${item.evidenceRecorded}, Gaps: ${item.gapIdentified}, Drift: ${item.driftReviewRequired}, N/A: ${item.notApplicable}, Unassessed: ${item.notAssessed})` : ''}`,
      );
    }
    lines.push('', '## Instruments in Scope', '');
    for (const policy of doc.policies) {
      const scope = doc.scopesByPolicyId[policy.id];
      const count = doc.obligations.filter((o) => o.policyId === policy.id).length;
      lines.push(
        `- **${policy.title}** (\`${policy.jurisdiction}\`${scope?.legalForce ? ` · \`${scope.legalForce}\`` : ''}) — ${count} obligation(s) · SHA-256: \`${policy.sourceContentHash.slice(0, 12)}…\``,
      );
    }
    return lines.join('\n');
  }

  lines.push('## Instruments & Provenance', '');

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
        if (response) {
          const detailParts = [
            response.controlRef ? `Control ref: \`${response.controlRef}\`` : '',
            response.priority ? `Priority: \`${response.priority}\`` : '',
            response.ownerName ? `Owner: ${response.ownerName}` : '',
            response.dueDate ? `Due: ${response.dueDate}` : '',
            response.attestedByEmail ? `Attested by: ${response.attestedByEmail}` : '',
            response.attestedAt ? `Attested at: ${response.attestedAt}` : '',
            response.remediationPlan ? `Remediation plan: ${response.remediationPlan}` : '',
            response.controlNotes ? `Notes: ${response.controlNotes}` : '',
            response.evidenceLinks.length
              ? `Evidence: ${response.evidenceLinks.map((link) => `[${link.label}](${link.url})`).join(', ')}`
              : '',
          ].filter(Boolean);
          if (detailParts.length > 0) {
            lines.push(`  - ${detailParts.join(' · ')}`);
          }
        }
      }
    } else {
      const instResponse = doc.responsesByObligationId?.[makeInstrumentObligationId(policy.id)];
      if (instResponse) {
        const detailParts = [
          `Status: \`${instResponse.readinessStatus}\``,
          instResponse.controlRef ? `Control ref: \`${instResponse.controlRef}\`` : '',
          instResponse.priority ? `Priority: \`${instResponse.priority}\`` : '',
          instResponse.ownerName ? `Owner: ${instResponse.ownerName}` : '',
          instResponse.dueDate ? `Due: ${instResponse.dueDate}` : '',
          instResponse.attestedByEmail ? `Attested by: ${instResponse.attestedByEmail}` : '',
          instResponse.attestedAt ? `Attested at: ${instResponse.attestedAt}` : '',
          instResponse.remediationPlan ? `Remediation plan: ${instResponse.remediationPlan}` : '',
          instResponse.controlNotes ? `Notes: ${instResponse.controlNotes}` : '',
        ].filter(Boolean);
        lines.push(`- Instrument readiness: ${detailParts.join(' · ')}`);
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

function renderStatusSvgBar(segments: readonly { label: string; count: number; color: string }[]): string {
  const total = segments.reduce((sum, seg) => sum + seg.count, 0);
  const width = 640;
  const height = 14;
  if (total <= 0) {
    return `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" width="100%" height="${height}" role="img" aria-label="No items tracked" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${width}" height="${height}" fill="#e6e3da" rx="2" /></svg>`;
  }

  let cursor = 0;
  const rects: string[] = [];
  for (const seg of segments) {
    if (seg.count <= 0) continue;
    const segWidth = Math.max(2, (seg.count / total) * width);
    const clampedWidth = Math.min(segWidth, width - cursor);
    if (clampedWidth <= 0) continue;
    rects.push(
      `<rect x="${cursor.toFixed(2)}" y="0" width="${clampedWidth.toFixed(2)}" height="${height}" fill="${seg.color}" />`,
    );
    cursor += clampedWidth;
  }

  const ariaSummary = segments
    .filter((s) => s.count > 0)
    .map((s) => `${s.label}: ${s.count}`)
    .join(', ');

  return `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" width="100%" height="${height}" role="img" aria-label="${escapeHtml(ariaSummary)}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${width}" height="${height}" fill="#e6e3da" rx="2" />${rects.join('')}</svg>`;
}

function viewEyebrowLabel(view: ExportView, hasWorkspace: boolean): string {
  switch (view) {
    case 'executive':
      return 'BOARD EXECUTIVE READINESS REPORT';
    case 'gaps':
      return 'GAP & REMEDIATION REGISTER';
    case 'summary':
      return 'BOARD COVERAGE SUMMARY';
    default:
      return hasWorkspace ? 'FULL AUDIT READINESS REGISTER' : 'VERIFIED AUDIT PACK LEDGER';
  }
}

export function renderAuditPackHtml(
  doc: AuditPackDocument,
  options?: ExportRenderOptions,
): string {
  const view: ExportView = options?.view ?? 'full';
  const todayDate = options?.todayDate ?? new Date().toISOString().slice(0, 10);
  const hasWorkspace = Boolean(doc.responsesByObligationId);
  const allRows = getDocumentRows(doc, todayDate);
  const metrics = computeDashboardMetrics(allRows, {
    policies: doc.policies,
    driftEvents: doc.driftEvents,
    todayDate,
  });
  const openGapRows = sortGapRows(allRows.filter(isOpenGapRow));
  const unackDrifts = (doc.driftEvents ?? []).filter((ev) => !ev.acknowledgedAt);

  const statusSegments = hasWorkspace
    ? [
        { label: 'Evidence recorded', count: metrics.evidenceRecorded, color: '#245847' },
        { label: 'Gap identified', count: metrics.gapIdentified, color: '#b45309' },
        { label: 'Drift review required', count: metrics.driftReviewRequired, color: '#9e2a2b' },
        { label: 'Not applicable', count: metrics.notApplicable, color: '#5c6b64' },
        { label: 'Not assessed', count: metrics.notAssessed, color: '#d7d4cb' },
      ]
    : [
        {
          label: 'Binding',
          count: metrics.byLegalForce.find((b) => b.key === 'binding')?.total ?? 0,
          color: '#245847',
        },
        {
          label: 'Mandatory for government',
          count: metrics.byLegalForce.find((b) => b.key === 'government_mandatory')?.total ?? 0,
          color: '#1e4e68',
        },
        {
          label: 'Expectation',
          count: metrics.byLegalForce.find((b) => b.key === 'expectation')?.total ?? 0,
          color: '#8a6216',
        },
        {
          label: 'Voluntary',
          count: metrics.byLegalForce.find((b) => b.key === 'voluntary')?.total ?? 0,
          color: '#6b7770',
        },
        {
          label: 'Proposed',
          count: metrics.byLegalForce.find((b) => b.key === 'proposed')?.total ?? 0,
          color: '#c2bdb0',
        },
      ];

  const svgBar = renderStatusSvgBar(statusSegments);
  const legendHtml = statusSegments
    .map(
      (seg) =>
        `<span class="legend-item"><span class="swatch" style="background:${seg.color}"></span>${escapeHtml(seg.label)}: <strong class="num">${seg.count}</strong></span>`,
    )
    .join('');

  const kpiCardsHtml = hasWorkspace
    ? view === 'gaps'
      ? `
        <div class="kpi-card"><div class="kpi-label">OPEN GAPS</div><div class="kpi-value num">${metrics.gapIdentified}</div></div>
        <div class="kpi-card"><div class="kpi-label">DRIFT REVIEWS</div><div class="kpi-value num">${metrics.driftReviewRequired}</div></div>
        <div class="kpi-card"><div class="kpi-label">OVERDUE</div><div class="kpi-value num">${metrics.overdueGapsCount}</div></div>
        <div class="kpi-card"><div class="kpi-label">CRITICAL &amp; HIGH</div><div class="kpi-value num">${metrics.criticalHighGapsCount}</div></div>
        <div class="kpi-card"><div class="kpi-label">UNASSIGNED</div><div class="kpi-value num">${metrics.unassignedGapsCount}</div></div>`
      : `
        <div class="kpi-card"><div class="kpi-label">TRACKED ITEMS</div><div class="kpi-value num">${metrics.total}</div></div>
        <div class="kpi-card"><div class="kpi-label">HUMAN-ASSESSED</div><div class="kpi-value num">${metrics.assessedPercent}%</div></div>
        <div class="kpi-card"><div class="kpi-label">EVIDENCE RECORDED</div><div class="kpi-value num">${metrics.evidenceRecorded}</div></div>
        <div class="kpi-card"><div class="kpi-label">OPEN GAPS</div><div class="kpi-value num">${metrics.gapIdentified}</div></div>
        <div class="kpi-card"><div class="kpi-label">OVERDUE</div><div class="kpi-value num">${metrics.overdueGapsCount}</div></div>
        <div class="kpi-card"><div class="kpi-label">DRIFT ALERTS</div><div class="kpi-value num">${metrics.unacknowledgedDriftsCount}</div></div>`
    : `
        <div class="kpi-card"><div class="kpi-label">INSTRUMENTS</div><div class="kpi-value num">${doc.policies.length}</div></div>
        <div class="kpi-card"><div class="kpi-label">OBLIGATIONS</div><div class="kpi-value num">${doc.obligations.length}</div></div>
        <div class="kpi-card"><div class="kpi-label">JURISDICTIONS</div><div class="kpi-value num">${metrics.jurisdictionBreakdown.length}</div></div>
        <div class="kpi-card"><div class="kpi-label">BINDING ITEMS</div><div class="kpi-value num">${metrics.byLegalForce.find((b) => b.key === 'binding')?.total ?? 0}</div></div>`;

  const jurTableRows = metrics.jurisdictionBreakdown
    .map((item) => {
      const stat = metrics.byJurisdiction[item.key];
      return `<tr>
        <td><strong>${escapeHtml(item.label)}</strong></td>
        <td class="num">${stat?.policyCount ?? 0}</td>
        <td class="num">${item.total}</td>
        ${
          hasWorkspace
            ? `<td class="num">${item.evidenceRecorded}</td><td class="num">${item.gapIdentified}</td><td class="num">${item.driftReviewRequired}</td><td class="num">${item.notAssessed}</td>`
            : `<td class="num">${stat?.obligationCount ?? 0}</td>`
        }
      </tr>`;
    })
    .join('\n');

  const forceTableRows = metrics.byLegalForce
    .map(
      (item) => `<tr>
        <td><strong>${escapeHtml(item.label)}</strong></td>
        <td class="num">${item.total}</td>
        ${
          hasWorkspace
            ? `<td class="num">${item.evidenceRecorded}</td><td class="num">${item.gapIdentified}</td><td class="num">${item.driftReviewRequired}</td>`
            : ''
        }
      </tr>`,
    )
    .join('\n');

  const coverGapsSummaryHtml =
    hasWorkspace && view !== 'gaps'
      ? `<section class="summary-block">
          <h3>Open Gaps &amp; Regulatory Drift Summary</h3>
          <p class="meta">Open gaps: <strong class="num">${metrics.gapIdentified}</strong> &middot; Drift reviews pending: <strong class="num">${metrics.driftReviewRequired}</strong> &middot; Overdue remediations: <strong class="num">${metrics.overdueGapsCount}</strong> &middot; Unacknowledged SHA-256 drift events: <strong class="num">${unackDrifts.length}</strong></p>
          ${
            openGapRows.length > 0
              ? `<table><thead><tr><th>Priority</th><th>Control / Obligation</th><th>Status</th><th>Owner</th><th>Due</th><th>Remediation Plan</th></tr></thead><tbody>${openGapRows
                  .slice(0, view === 'executive' ? 25 : 8)
                  .map((row) => {
                    const overlay = getOverlayForRow(doc, row);
                    return `<tr>
                      <td><span class="pill pill-${escapeHtml(row.priority)}">${escapeHtml(getPriorityLabel(row.priority))}</span></td>
                      <td>${overlay?.controlRef ? `<code class="mono">${escapeHtml(overlay.controlRef)}</code><br />` : ''}<strong>${escapeHtml(row.policy.title)}</strong><div class="quote">${escapeHtml(row.action)}</div></td>
                      <td><code class="mono">${escapeHtml(getReadinessStatusLabel(row.readinessStatus))}</code></td>
                      <td>${escapeHtml(row.ownerName ?? 'Unassigned')}</td>
                      <td class="num">${escapeHtml(row.dueDate ?? '—')}</td>
                      <td>${escapeHtml(row.remediationPlan || row.controlNotes || '—')}</td>
                    </tr>`;
                  })
                  .join('\n')}</tbody></table>`
              : `<p class="meta">No open gaps or pending drift reviews recorded in this snapshot.</p>`
          }
          ${
            unackDrifts.length > 0
              ? `<div class="drift-callout"><strong>Unacknowledged Primary-Source Drift (${unackDrifts.length}):</strong><ul>${unackDrifts
                  .map(
                    (ev) =>
                      `<li><code class="mono">${escapeHtml(ev.policyId)}</code> — SHA-256 <code class="mono">${escapeHtml(ev.previousSourceHash.slice(0, 12))}…</code> &rarr; <code class="mono">${escapeHtml(ev.newSourceHash.slice(0, 12))}…</code> (${ev.affectedObligationCount} affected)</li>`,
                  )
                  .join('')}</ul></div>`
              : ''
          }
        </section>`
      : '';

  let bodyContent = '';

  if (view === 'gaps') {
    const gapTableRows = openGapRows
      .map((row) => {
        const overlay = getOverlayForRow(doc, row);
        return `<tr>
          <td><span class="pill pill-${escapeHtml(row.priority)}">${escapeHtml(getPriorityLabel(row.priority))}</span></td>
          <td>
            ${overlay?.controlRef ? `<div class="mono-id">${escapeHtml(overlay.controlRef)}</div>` : ''}
            <strong>${escapeHtml(row.policy.title)}</strong>
            <div class="meta">${escapeHtml(getJurisdictionLabel(row.jurisdiction))} &middot; ${escapeHtml(getLegalForceLabel(row.legalForce))}</div>
            <div>${escapeHtml(row.action)}</div>
            ${row.quote ? `<div class="quote">&ldquo;${escapeHtml(row.quote)}&rdquo; (${escapeHtml(row.locator)})</div>` : ''}
          </td>
          <td><code class="mono">${escapeHtml(getReadinessStatusLabel(row.readinessStatus))}</code></td>
          <td>${escapeHtml(row.ownerName ?? 'Unassigned')}</td>
          <td class="num">${escapeHtml(row.dueDate ?? '—')}${row.isOverdue ? '<div class="overdue-tag">OVERDUE</div>' : ''}</td>
          <td>
            ${row.remediationPlan ? `<div>${escapeHtml(row.remediationPlan)}</div>` : ''}
            ${row.controlNotes ? `<div class="meta">${escapeHtml(row.controlNotes)}</div>` : ''}
            <div class="meta">SHA-256: <code class="mono">${escapeHtml(row.sourceContentHash.slice(0, 12))}…</code></div>
          </td>
        </tr>`;
      })
      .join('\n');

    bodyContent = `<section class="instrument">
      <h2>Prioritised Gap &amp; Drift Remediation Register</h2>
      <p class="meta">Sorted by overdue &amp; earliest target due date, then priority (critical to low), then legal force.</p>
      ${
        openGapRows.length > 0
          ? `<table><thead><tr><th>Priority</th><th>Instrument, Obligation &amp; Pinpoint</th><th>Status</th><th>Owner</th><th>Due Date</th><th>Remediation Plan &amp; Provenance</th></tr></thead><tbody>${gapTableRows}</tbody></table>`
          : `<p class="meta">No open gaps or drift reviews recorded.</p>`
      }
    </section>`;
  } else if (view === 'executive' || view === 'summary') {
    const scopeRows = doc.policies
      .map((policy) => {
        const scope = doc.scopesByPolicyId[policy.id];
        const count = doc.obligations.filter((o) => o.policyId === policy.id).length;
        return `<tr>
          <td><strong>${escapeHtml(policy.title)}</strong>${scope?.scope ? `<div class="quote">&ldquo;${escapeHtml(scope.scope.quote)}&rdquo; (${escapeHtml(scope.scope.pinpoint)})</div>` : ''}</td>
          <td>${escapeHtml(getJurisdictionLabel(policy.jurisdiction))}</td>
          <td>${escapeHtml(getLegalForceLabel(scope?.legalForce ?? 'unscoped'))}</td>
          <td class="num">${count}</td>
          <td><code class="mono">${escapeHtml(policy.sourceContentHash.slice(0, 12))}…</code></td>
        </tr>`;
      })
      .join('\n');

    bodyContent = `<section class="instrument">
      <h2>Instrument Scope Ledger (${doc.policies.length})</h2>
      <table>
        <thead><tr><th>Instrument &amp; Verbatim Scope</th><th>Jurisdiction</th><th>Legal Force</th><th>Obligations</th><th>Source SHA-256</th></tr></thead>
        <tbody>${scopeRows}</tbody>
      </table>
    </section>`;
  } else {
    bodyContent = doc.policies
      .map((policy) => {
        const scope = doc.scopesByPolicyId[policy.id];
        const items = doc.obligations.filter((item) => item.policyId === policy.id);
        const instResponse = doc.responsesByObligationId?.[makeInstrumentObligationId(policy.id)];

        const itemRows = items
          .map((item) => {
            const response = doc.responsesByObligationId?.[item.id];
            const status = response?.readinessStatus ?? 'not_assessed';
            const ownerParts = [
              response?.controlRef ? `<code class="mono">${escapeHtml(response.controlRef)}</code>` : '',
              response?.priority ? `Priority: <strong>${escapeHtml(getPriorityLabel(response.priority))}</strong>` : '',
              response?.ownerName ? `<strong>${escapeHtml(response.ownerName)}</strong>` : '',
              response?.dueDate ? `Due <span class="num">${escapeHtml(response.dueDate)}</span>` : '',
              response?.remediationPlan ? `Plan: ${escapeHtml(response.remediationPlan)}` : '',
              response?.controlNotes ? escapeHtml(response.controlNotes) : '',
              ...(response?.evidenceLinks ?? []).map(
                (link) =>
                  `<a href="${escapeHtml(link.url)}" rel="noopener noreferrer" referrerpolicy="no-referrer">${escapeHtml(link.label)}</a>`,
              ),
              response?.attestedAt
                ? `Attested <span class="num">${escapeHtml(response.attestedAt.slice(0, 10))}</span>${response.attestedByEmail ? ` (${escapeHtml(response.attestedByEmail)})` : ''}`
                : '',
            ].filter(Boolean);
            return `<tr>
              <td><code class="mono">${escapeHtml(getModalityLabel(item.modality))}</code></td>
              <td>${escapeHtml(item.actor)}</td>
              <td>${escapeHtml(item.action)}<div class="quote">&ldquo;${escapeHtml(item.source.quote)}&rdquo; (${escapeHtml(item.source.locator)})</div></td>
              <td><code class="mono">${escapeHtml(status)}</code></td>
              <td>${ownerParts.join('<br />')}</td>
            </tr>`;
          })
          .join('\n');

        const instrumentFallbackHtml =
          items.length === 0 && instResponse
            ? `<div class="inst-readiness">
                <span class="mono">INSTRUMENT-LEVEL READINESS:</span>
                <code class="mono">${escapeHtml(instResponse.readinessStatus)}</code>
                ${instResponse.controlRef ? ` &middot; Ref <code class="mono">${escapeHtml(instResponse.controlRef)}</code>` : ''}
                ${instResponse.priority ? ` &middot; Priority <strong>${escapeHtml(getPriorityLabel(instResponse.priority))}</strong>` : ''}
                ${instResponse.ownerName ? ` &middot; Owner <strong>${escapeHtml(instResponse.ownerName)}</strong>` : ''}
                ${instResponse.dueDate ? ` &middot; Due <span class="num">${escapeHtml(instResponse.dueDate)}</span>` : ''}
                ${instResponse.remediationPlan ? `<div class="meta">Remediation plan: ${escapeHtml(instResponse.remediationPlan)}</div>` : ''}
                ${instResponse.controlNotes ? `<div class="meta">${escapeHtml(instResponse.controlNotes)}</div>` : ''}
                ${instResponse.attestedAt ? `<div class="meta">Attested ${escapeHtml(instResponse.attestedAt.slice(0, 10))}${instResponse.attestedByEmail ? ` by ${escapeHtml(instResponse.attestedByEmail)}` : ''}</div>` : ''}
              </div>`
            : '';

        return `<section class="instrument">
          <h2>${escapeHtml(policy.title)}</h2>
          <p class="meta">${escapeHtml(getJurisdictionLabel(policy.jurisdiction))} &middot; ${escapeHtml(policy.type)} &middot; ${escapeHtml(policy.status)}${scope?.legalForce ? ` &middot; ${escapeHtml(getLegalForceLabel(scope.legalForce))}` : ''}</p>
          <p class="meta">Source: <a href="${escapeHtml(policy.sourceUrl)}" rel="noopener noreferrer" referrerpolicy="no-referrer">${escapeHtml(policy.sourceUrl)}</a> &middot; SHA-256: <code class="mono">${escapeHtml(policy.sourceContentHash.slice(0, 16))}…</code></p>
          ${scope?.scope ? `<blockquote>&ldquo;${escapeHtml(scope.scope.quote)}&rdquo; — ${escapeHtml(scope.scope.pinpoint)}</blockquote>` : ''}
          ${instrumentFallbackHtml}
          ${items.length > 0 ? `<table><thead><tr><th>Modality</th><th>Actor</th><th>Obligation &amp; Source Quote</th><th>Status</th><th>Control / Evidence</th></tr></thead><tbody>${itemRows}</tbody></table>` : ''}
        </section>`;
      })
      .join('\n');
  }

  return `<!doctype html>
<html lang="en-AU">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(doc.packTitle)}</title>
  <style>
    @page { size: A4; margin: 16mm 15mm 18mm 15mm; }
    * { box-sizing: border-box; }
    body {
      font-family: Arial, Helvetica, sans-serif;
      color: #1b241e;
      background: #faf9f5;
      margin: 2rem auto;
      max-width: 980px;
      padding: 0 1.25rem;
      line-height: 1.5;
      font-size: 14px;
    }
    .cover {
      border-top: 3px solid #245847;
      border-bottom: 1px solid #d7d4cb;
      padding: 1.5rem 0 1.75rem;
      margin-bottom: 2rem;
      break-after: page;
    }
    .eyebrow {
      font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
      font-size: 11px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #245847;
      margin: 0 0 0.4rem;
    }
    h1, h2, h3 {
      font-family: Georgia, "Times New Roman", serif;
      font-weight: 400;
      color: #1b241e;
      letter-spacing: -0.01em;
    }
    h1 { font-size: 2rem; line-height: 1.15; margin: 0 0 0.75rem; }
    h2 { font-size: 1.35rem; line-height: 1.25; margin: 0 0 0.45rem; }
    h3 { font-size: 1.05rem; line-height: 1.3; margin: 1.25rem 0 0.5rem; }
    a { color: #245847; }
    .mono { font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace; font-size: 0.85em; }
    .num { font-variant-numeric: tabular-nums; }
    .meta { font-size: 0.82rem; color: #556159; margin: 0.2rem 0; }
    .notice {
      border-left: 3px solid #245847;
      padding: 0.75rem 1rem;
      background: #f2f0e8;
      font-size: 0.82rem;
      margin: 1.25rem 0;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(135px, 1fr));
      gap: 0.65rem;
      margin: 1.25rem 0 1rem;
    }
    .kpi-card {
      border: 1px solid #d7d4cb;
      border-top: 2px solid #245847;
      background: #ffffff;
      padding: 0.65rem 0.75rem;
    }
    .kpi-label {
      font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
      font-size: 10px;
      letter-spacing: 0.06em;
      color: #556159;
    }
    .kpi-value {
      font-family: Georgia, "Times New Roman", serif;
      font-weight: 400;
      font-size: 1.6rem;
      color: #1b241e;
      margin-top: 0.2rem;
    }
    .bar-wrap { margin: 0.75rem 0 1rem; }
    .legend { display: flex; flex-wrap: wrap; gap: 0.75rem; margin-top: 0.45rem; font-size: 0.78rem; color: #3d4941; }
    .legend-item { display: inline-flex; align-items: center; gap: 0.35rem; }
    .swatch { display: inline-block; width: 10px; height: 10px; border-radius: 2px; }
    .split-tables { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 560px), 1fr)); gap: 1rem; margin-top: 1rem; }
    .split-tables > div { min-width: 0; }
    .summary-block { margin-top: 1.25rem; }
    .drift-callout { border: 1px solid #9e2a2b; border-left: 3px solid #9e2a2b; background: #fdf5f5; padding: 0.75rem 1rem; margin-top: 0.85rem; font-size: 0.82rem; }
    .drift-callout ul { margin: 0.4rem 0 0; padding-left: 1.25rem; }
    .instrument { border-top: 2px solid #245847; padding-top: 1rem; margin-top: 1.75rem; break-inside: avoid; }
    .inst-readiness { border: 1px solid #d7d4cb; background: #ffffff; padding: 0.6rem 0.8rem; margin-top: 0.65rem; font-size: 0.82rem; }
    blockquote { border-left: 2px solid #245847; margin: 0.6rem 0; padding-left: 0.8rem; font-style: italic; color: #36423b; }
    table { width: 100%; border-collapse: collapse; margin-top: 0.75rem; font-size: 0.82rem; background: #ffffff; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; }
    th, td { border: 1px solid #d7d4cb; padding: 0.45rem 0.55rem; text-align: left; vertical-align: top; }
    th {
      background: #f2f0e8;
      font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
      font-size: 0.72rem;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: #2f3b34;
    }
    .quote { font-size: 0.76rem; color: #556159; margin-top: 0.25rem; }
    .mono-id { font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace; font-size: 0.75rem; color: #245847; }
    .pill { display: inline-block; padding: 0.1rem 0.4rem; font-size: 0.72rem; font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace; border: 1px solid #d7d4cb; }
    .pill-critical { border-color: #9e2a2b; color: #9e2a2b; background: #fdf5f5; }
    .pill-high { border-color: #b45309; color: #8a4208; background: #fef9ef; }
    .pill-medium { border-color: #5c6b64; color: #3d4941; background: #f5f4ef; }
    .pill-low { border-color: #9aa59f; color: #556159; background: #ffffff; }
    .overdue-tag { color: #9e2a2b; font-size: 0.68rem; font-weight: 700; margin-top: 0.2rem; }
    @media print {
      body { background: #ffffff; margin: 0; padding: 0; max-width: none; font-size: 10pt; }
      .instrument { break-inside: auto; }
      a { color: #1b241e; text-decoration: none; }
    }
  </style>
</head>
<body>
  <header class="cover">
    <p class="eyebrow">POLICAI AUDIT &middot; ${escapeHtml(viewEyebrowLabel(view, hasWorkspace))}</p>
    <h1>${escapeHtml(doc.packTitle)}</h1>
    <p class="meta">Prepared for: <strong>${escapeHtml(doc.preparedFor)}</strong> &middot; Generated: <span class="num">${escapeHtml(doc.generatedAt)}</span></p>
    <p class="meta">Policai catalog SHA-256: <code class="mono">${escapeHtml(doc.catalogVersion)}</code> &middot; <span class="num">${doc.policies.length}</span> instruments &middot; <span class="num">${doc.obligations.length}</span> structured obligations</p>
    <div class="notice">${escapeHtml(doc.notice)}</div>
    <div class="kpi-grid">${kpiCardsHtml}</div>
    <div class="bar-wrap">
      ${svgBar}
      <div class="legend">${legendHtml}</div>
    </div>
    ${
      view !== 'gaps'
        ? `<div class="split-tables">
            <div>
              <h3>Coverage by Jurisdiction</h3>
              <table>
                <thead><tr><th>Jurisdiction</th><th>Instruments</th><th>Tracked</th>${hasWorkspace ? '<th>Evidence</th><th>Gaps</th><th>Drift</th><th>Unassessed</th>' : '<th>Obligations</th>'}</tr></thead>
                <tbody>${jurTableRows}</tbody>
              </table>
            </div>
            <div>
              <h3>Coverage by Legal Force</h3>
              <table>
                <thead><tr><th>Legal Force</th><th>Tracked</th>${hasWorkspace ? '<th>Evidence</th><th>Gaps</th><th>Drift</th>' : ''}</tr></thead>
                <tbody>${forceTableRows}</tbody>
              </table>
            </div>
          </div>`
        : ''
    }
    ${coverGapsSummaryHtml}
  </header>
  ${bodyContent}
</body>
</html>`;
}

export function renderAuditPackJson(
  doc: AuditPackDocument,
  options?: ExportRenderOptions,
): string {
  const view: ExportView = options?.view ?? 'full';
  if (view === 'full') {
    return JSON.stringify(doc, null, 2);
  }
  const todayDate = options?.todayDate ?? new Date().toISOString().slice(0, 10);
  const allRows = getDocumentRows(doc, todayDate);
  const metrics = computeDashboardMetrics(allRows, {
    policies: doc.policies,
    driftEvents: doc.driftEvents,
    todayDate,
  });

  if (view === 'gaps') {
    const gapRows = sortGapRows(allRows.filter(isOpenGapRow));
    const gapItems = gapRows.map((row) => {
      const response = getOverlayForRow(doc, row);
      return {
        policyId: row.policyId,
        instrumentTitle: row.policy.title,
        jurisdiction: row.jurisdiction,
        legalForce: row.legalForce,
        obligationId: row.obligationId,
        isInstrumentLevel: row.isInstrumentLevel,
        modality: row.modality,
        actor: row.actor,
        action: row.action,
        locator: row.locator,
        verbatimQuote: row.quote,
        sourceUrl: row.sourceUrl,
        sourceSha256: row.sourceContentHash,
        readinessStatus: row.readinessStatus,
        controlRef: response?.controlRef ?? null,
        priority: row.priority,
        ownerName: row.ownerName,
        dueDate: row.dueDate,
        remediationPlan: row.remediationPlan,
        controlNotes: row.controlNotes,
        attestedBy: response?.attestedByEmail ?? null,
        attestedAt: response?.attestedAt ?? null,
      };
    });
    return JSON.stringify(
      {
        view,
        packTitle: doc.packTitle,
        preparedFor: doc.preparedFor,
        generatedAt: doc.generatedAt,
        catalogVersion: doc.catalogVersion,
        notice: doc.notice,
        summary: {
          openGapsCount: metrics.gapIdentified,
          driftReviewRequired: metrics.driftReviewRequired,
          overdueGapsCount: metrics.overdueGapsCount,
          criticalHighGapsCount: metrics.criticalHighGapsCount,
          unassignedGapsCount: metrics.unassignedGapsCount,
        },
        items: gapItems,
      },
      null,
      2,
    );
  }

  return JSON.stringify(
    {
      view,
      packTitle: doc.packTitle,
      packKind: doc.packKind,
      preparedFor: doc.preparedFor,
      generatedAt: doc.generatedAt,
      catalogVersion: doc.catalogVersion,
      catalogGeneratedAt: doc.catalogGeneratedAt,
      notice: doc.notice,
      metrics,
      policies: doc.policies,
    },
    null,
    2,
  );
}
