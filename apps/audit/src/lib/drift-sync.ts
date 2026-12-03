import { timingSafeEqual } from 'node:crypto';
import type { OrgRole } from './auth';
import { AuthError, hasMinimumRole } from './auth';
import type { AuditCatalog, AuditPolicyChunkDiff } from './catalog';
import type { DbQuery } from './db';
import type { EmailTransport } from './email';
import { assertAssessmentWritable, isUuid, type ReadinessStatus } from './workspace';
import { ValidationError } from './errors';

export interface ActivePinnedResponse {
  id: string;
  orgId: string;
  assessmentId: string;
  assessmentTitle: string;
  policyId: string;
  obligationId: string;
  readinessStatus: ReadinessStatus;
  pinnedPolicyRevisionHash: string;
  pinnedSourceContentHash: string;
}

export interface PolicyDriftGroup {
  orgId: string;
  assessmentId: string;
  assessmentTitle: string;
  policyId: string;
  policyTitle: string;
  previousRevisionHash: string;
  newRevisionHash: string;
  previousSourceHash: string;
  newSourceHash: string;
  responseIds: string[];
  previousStatusByResponseId: Record<string, ReadinessStatus>;
  diffSummary: AuditPolicyChunkDiff | null;
}

export interface DriftRecordSummary {
  catalogVersion: string;
  snapshotInserted: boolean;
  driftedPolicies: number;
  driftedResponses: number;
}

export interface DriftAlertSummary {
  alertsSent: number;
  alertFailures: number;
}

export interface DriftAlertItem {
  assessmentId: string;
  assessmentTitle: string;
  policyId: string;
  policyTitle: string;
  affectedObligations: number;
  previousSourceHash: string;
  newSourceHash: string;
  diffSummary?: AuditPolicyChunkDiff | null;
}

export type RunInTransaction = <T>(fn: (query: DbQuery) => Promise<T>) => Promise<T>;

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/,
  /\.(localhost|local|internal)$/,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^0\./,
  /^\[/,
];

export function validateDriftWebhookUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new ValidationError('Drift webhook URL is not a valid URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new ValidationError('Drift webhook URL must use https://.');
  }
  const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (PRIVATE_HOST_PATTERNS.some((pattern) => pattern.test(hostname))) {
    throw new ValidationError('Drift webhook URL must target a public HTTPS endpoint.');
  }
  return parsed.toString();
}

export function verifyDriftSyncSecret(
  provided: string | null,
  expected: string | undefined,
): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function detectResponseDrifts(
  responses: readonly ActivePinnedResponse[],
  catalog: AuditCatalog,
): PolicyDriftGroup[] {
  const policyById = new Map(catalog.policies.map((policy) => [policy.id, policy]));
  const obligationById = new Map(
    catalog.obligations.map((obligation) => [obligation.id, obligation]),
  );

  const grouped = new Map<string, PolicyDriftGroup>();

  for (const response of responses) {
    const policy = policyById.get(response.policyId);
    if (!policy) continue;
    const obligation = obligationById.get(response.obligationId);
    const latestRevisionHash = policy.revisionHash;
    const latestSourceHash = obligation?.source.contentHash || policy.sourceContentHash;

    const drifted =
      response.pinnedPolicyRevisionHash !== latestRevisionHash ||
      response.pinnedSourceContentHash !== latestSourceHash;

    if (!drifted) continue;

    const key = `${response.orgId}::${response.assessmentId}::${response.policyId}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.responseIds.push(response.id);
      existing.previousStatusByResponseId[response.id] = response.readinessStatus;
    } else {
      const candidateDiff = catalog.chunkDiffs?.[response.policyId] ?? null;
      const diffSummary =
        candidateDiff && candidateDiff.newSourceHash === latestSourceHash ? candidateDiff : null;
      grouped.set(key, {
        orgId: response.orgId,
        assessmentId: response.assessmentId,
        assessmentTitle: response.assessmentTitle,
        policyId: response.policyId,
        policyTitle: policy.title,
        previousRevisionHash: response.pinnedPolicyRevisionHash,
        newRevisionHash: latestRevisionHash,
        previousSourceHash: response.pinnedSourceContentHash,
        newSourceHash: latestSourceHash,
        responseIds: [response.id],
        previousStatusByResponseId: {
          [response.id]: response.readinessStatus,
        },
        diffSummary,
      });
    }
  }

  return Array.from(grouped.values()).sort((a, b) =>
    `${a.orgId}:${a.assessmentId}:${a.policyId}`.localeCompare(
      `${b.orgId}:${b.assessmentId}:${b.policyId}`,
    ),
  );
}

export function formatDriftDigestText(input: {
  orgName: string;
  catalogVersion: string;
  appOrigin: string;
  items: readonly DriftAlertItem[];
}): string {
  const lines: string[] = [
    `Policai Audit — Regulatory Drift Digest for ${input.orgName}`,
    '',
    `Verified catalog snapshot: ${input.catalogVersion.slice(0, 16)}…`,
    `${input.items.length} mapped instrument(s) changed on policai.org and now require auditor review:`,
    '',
  ];

  for (const item of input.items) {
    lines.push(`- ${item.policyTitle} (${item.assessmentTitle})`);
    lines.push(
      `  Affected obligations: ${item.affectedObligations} · Source SHA-256: ${item.previousSourceHash.slice(0, 10)}… -> ${item.newSourceHash.slice(0, 10)}…`,
    );
    if (item.diffSummary) {
      const { added, modified, removed } = item.diffSummary;
      if (added.length > 0 || modified.length > 0 || removed.length > 0) {
        lines.push(
          `  Changed sections: +${added.length} added, ~${modified.length} modified, -${removed.length} removed`,
        );
      }
    }
    lines.push(`  Primary record: https://policai.org/policies/${item.policyId}`);
    lines.push(`  Review workspace: ${input.appOrigin}/workspaces/${item.assessmentId}`);
  }

  lines.push(
    '',
    'General information and source-evidence change monitoring only, not legal advice.',
  );
  return lines.join('\n');
}

/**
 * Records drift in the database only. It makes no network calls, so the caller
 * can run it in one transaction without a delivery failure rolling it back.
 */
export async function recordDriftEvents(input: {
  query: DbQuery;
  catalog: AuditCatalog;
}): Promise<DriftRecordSummary> {
  const snapRes = await input.query<{ catalog_version: string }>(
    `INSERT INTO catalog_snapshots (catalog_version, generated_at, policy_count, obligation_count, payload)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (catalog_version) DO NOTHING
     RETURNING catalog_version`,
    [
      input.catalog.catalogVersion,
      input.catalog.generatedAt,
      input.catalog.policies.length,
      input.catalog.obligations.length,
      JSON.stringify(input.catalog),
    ],
  );
  const snapshotInserted = (snapRes.rowCount ?? 0) > 0;

  const activeRows = await input.query<{
    id: string;
    org_id: string;
    assessment_id: string;
    assessment_title: string;
    policy_id: string;
    obligation_id: string;
    readiness_status: ReadinessStatus;
    pinned_policy_revision_hash: string;
    pinned_source_content_hash: string;
  }>(
    `SELECT r.id, r.org_id, r.assessment_id, a.title AS assessment_title, r.policy_id,
            r.obligation_id, r.readiness_status, r.pinned_policy_revision_hash,
            r.pinned_source_content_hash
     FROM obligation_responses r
     JOIN assessments a ON a.id = r.assessment_id AND a.org_id = r.org_id
     WHERE a.status = 'active'`,
  );

  const drifts = detectResponseDrifts(
    activeRows.rows.map((row) => ({
      id: row.id,
      orgId: row.org_id,
      assessmentId: row.assessment_id,
      assessmentTitle: row.assessment_title,
      policyId: row.policy_id,
      obligationId: row.obligation_id,
      readinessStatus: row.readiness_status,
      pinnedPolicyRevisionHash: row.pinned_policy_revision_hash,
      pinnedSourceContentHash: row.pinned_source_content_hash,
    })),
    input.catalog,
  );

  let driftedPolicies = 0;
  let driftedResponses = 0;

  for (const group of drifts) {
    let insertedEvent: { rows: Array<{ id: string }> };
    try {
      insertedEvent = await input.query<{ id: string }>(
        `INSERT INTO drift_events (
           org_id, assessment_id, policy_id, previous_revision_hash, new_revision_hash,
           previous_source_hash, new_source_hash, affected_obligation_count, diff_summary_json
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
         ON CONFLICT (assessment_id, policy_id, new_revision_hash, new_source_hash) DO NOTHING
         RETURNING id`,
        [
          group.orgId,
          group.assessmentId,
          group.policyId,
          group.previousRevisionHash,
          group.newRevisionHash,
          group.previousSourceHash,
          group.newSourceHash,
          group.responseIds.length,
          group.diffSummary ? JSON.stringify(group.diffSummary) : null,
        ],
      );
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code !== '42703') throw error;
      insertedEvent = await input.query<{ id: string }>(
        `INSERT INTO drift_events (
           org_id, assessment_id, policy_id, previous_revision_hash, new_revision_hash,
           previous_source_hash, new_source_hash, affected_obligation_count
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (assessment_id, policy_id, new_revision_hash, new_source_hash) DO NOTHING
         RETURNING id`,
        [
          group.orgId,
          group.assessmentId,
          group.policyId,
          group.previousRevisionHash,
          group.newRevisionHash,
          group.previousSourceHash,
          group.newSourceHash,
          group.responseIds.length,
        ],
      );
    }

    if (!insertedEvent.rows[0]?.id) continue;

    driftedPolicies += 1;
    for (const responseId of group.responseIds) {
      const prevStatus = group.previousStatusByResponseId[responseId];
      if (prevStatus !== 'drift_review_required') {
        await input.query(
          `UPDATE obligation_responses
           SET readiness_status = 'drift_review_required', updated_at = now()
           WHERE id = $1 AND org_id = $2`,
          [responseId, group.orgId],
        );
        await input.query(
          `INSERT INTO attestation_events (
             org_id, response_id, actor_user_id, previous_status, new_status, note, source_content_hash
           )
           VALUES ($1, $2, NULL, $3, 'drift_review_required', $4, $5)`,
          [
            group.orgId,
            responseId,
            prevStatus,
            `Automated SHA-256 drift detected for ${group.policyId}`,
            group.newSourceHash,
          ],
        );
        driftedResponses += 1;
      }
    }
  }

  return {
    catalogVersion: input.catalog.catalogVersion,
    snapshotInserted,
    driftedPolicies,
    driftedResponses,
  };
}

interface AlertContext {
  catalog: AuditCatalog;
  policyTitleById: ReadonlyMap<string, string>;
  emailTransport: EmailTransport | null;
  webhookFetch: typeof fetch;
  appOrigin: string;
}

type OrgAlertOutcome = 'sent' | 'partly_sent' | 'nothing_pending' | 'no_channel';

/**
 * Sends one digest per organisation for drift events not yet notified. Each
 * organisation runs in its own transaction: the claim on its events commits
 * only when at least one channel delivered, so a failing organisation is
 * retried the next night and never undoes or resends another's alerts.
 */
export async function deliverDriftAlerts(input: {
  runInTransaction: RunInTransaction;
  catalog: AuditCatalog;
  emailTransport?: EmailTransport | null;
  webhookFetch?: typeof fetch;
  appOrigin?: string;
}): Promise<DriftAlertSummary> {
  const context: AlertContext = {
    catalog: input.catalog,
    policyTitleById: new Map(input.catalog.policies.map((policy) => [policy.id, policy.title])),
    emailTransport: input.emailTransport ?? null,
    webhookFetch: input.webhookFetch ?? fetch,
    appOrigin: input.appOrigin ?? 'https://audit.policai.org',
  };

  const pending = await input.runInTransaction((query) =>
    query<{ org_id: string }>(
      `SELECT DISTINCT org_id
       FROM drift_events
       WHERE notified_at IS NULL AND acknowledged_at IS NULL
       ORDER BY org_id`,
    ),
  );

  let alertsSent = 0;
  let alertFailures = 0;
  for (const { org_id: orgId } of pending.rows) {
    try {
      const outcome = await input.runInTransaction((query) =>
        alertOrganisation(query, orgId, context),
      );
      if (outcome === 'sent' || outcome === 'partly_sent') alertsSent += 1;
      if (outcome === 'partly_sent') alertFailures += 1;
    } catch (error) {
      alertFailures += 1;
      console.error(`Drift alert delivery failed for organisation ${orgId}`, error);
    }
  }

  return { alertsSent, alertFailures };
}

async function alertOrganisation(
  query: DbQuery,
  orgId: string,
  context: AlertContext,
): Promise<OrgAlertOutcome> {
  const orgRes = await query<{
    name: string;
    drift_alert_email: string | null;
    drift_webhook_url: string | null;
    owner_email: string | null;
  }>(
    `SELECT o.name, o.drift_alert_email, o.drift_webhook_url,
            (
              SELECT u.email
              FROM memberships m
              JOIN users u ON u.id = m.user_id
              WHERE m.org_id = o.id AND m.role = 'owner'
              ORDER BY m.created_at ASC
              LIMIT 1
            ) AS owner_email
     FROM organisations o
     WHERE o.id = $1`,
    [orgId],
  );
  const org = orgRes.rows[0];
  if (!org) return 'no_channel';

  const recipient = org.drift_alert_email?.trim() || org.owner_email?.trim() || null;
  const sendEmail = context.emailTransport && recipient ? context.emailTransport : null;
  const webhookUrl = org.drift_webhook_url?.trim() || null;
  if (!sendEmail && !webhookUrl) return 'no_channel';

  // Claiming marks the events notified. The row locks make a concurrent run
  // wait, then skip them; a throw below rolls the claim back for a retry.
  const claimed = await query<{
    assessment_id: string;
    assessment_title: string;
    policy_id: string;
    affected_obligation_count: number;
    previous_source_hash: string;
    new_source_hash: string;
  }>(
    `WITH claimed AS (
       UPDATE drift_events
       SET notified_at = now()
       WHERE org_id = $1 AND notified_at IS NULL AND acknowledged_at IS NULL
       RETURNING assessment_id, policy_id, affected_obligation_count,
                 previous_source_hash, new_source_hash
     )
     SELECT c.assessment_id, a.title AS assessment_title, c.policy_id,
            c.affected_obligation_count, c.previous_source_hash, c.new_source_hash
     FROM claimed c
     JOIN assessments a ON a.id = c.assessment_id AND a.org_id = $1
     ORDER BY a.title, c.policy_id`,
    [orgId],
  );
  if (claimed.rows.length === 0) return 'nothing_pending';

  const items: DriftAlertItem[] = claimed.rows.map((row) => {
    const catalogDiff = context.catalog.chunkDiffs?.[row.policy_id];
    const diffSummary =
      catalogDiff && catalogDiff.newSourceHash === row.new_source_hash ? catalogDiff : null;
    return {
      assessmentId: row.assessment_id,
      assessmentTitle: row.assessment_title,
      policyId: row.policy_id,
      policyTitle: context.policyTitleById.get(row.policy_id) ?? row.policy_id,
      affectedObligations: row.affected_obligation_count,
      previousSourceHash: row.previous_source_hash,
      newSourceHash: row.new_source_hash,
      ...(diffSummary ? { diffSummary } : {}),
    };
  });
  const digestText = formatDriftDigestText({
    orgName: org.name,
    catalogVersion: context.catalog.catalogVersion,
    appOrigin: context.appOrigin,
    items,
  });

  const failures: unknown[] = [];
  let delivered = false;

  if (sendEmail && recipient) {
    try {
      await sendEmail.send({
        to: recipient,
        subject: `Policai Audit: ${items.length} mapped AI instrument(s) changed`,
        tag: 'audit-drift-digest',
        textBody: digestText,
      });
      delivered = true;
    } catch (error) {
      failures.push(error);
    }
  }

  if (webhookUrl) {
    try {
      await postDriftWebhook(webhookUrl, digestText, org.name, items, context);
      delivered = true;
    } catch (error) {
      failures.push(error);
    }
  }

  if (!delivered) {
    throw new AggregateError(failures, 'Every drift alert channel failed');
  }
  if (failures.length > 0) {
    console.error(`Drift alert partly delivered for organisation ${orgId}`, failures);
    return 'partly_sent';
  }
  return 'sent';
}

async function postDriftWebhook(
  rawUrl: string,
  digestText: string,
  orgName: string,
  items: readonly DriftAlertItem[],
  context: AlertContext,
): Promise<void> {
  const safeUrl = validateDriftWebhookUrl(rawUrl);
  if (!safeUrl) return;
  const res = await context.webhookFetch(safeUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: digestText,
      catalogVersion: context.catalog.catalogVersion,
      organisation: orgName,
      changes: items.map((item) => ({
        ...item,
        workspaceUrl: `${context.appOrigin}/workspaces/${item.assessmentId}`,
      })),
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`Drift webhook responded ${res.status}`);
  }
}

export async function acknowledgeDriftEvent(
  query: DbQuery,
  input: {
    orgId: string;
    assessmentId: string;
    driftEventId: string;
    actorUserId: string;
    actorRole: OrgRole;
    nextStatus?: Exclude<ReadinessStatus, 'drift_review_required'>;
    note?: string | null;
  },
): Promise<{ acknowledged: boolean; updatedResponses: number } | null> {
  if (!hasMinimumRole(input.actorRole, 'auditor')) {
    throw new AuthError(403, 'Auditor or owner role is required to acknowledge regulatory drift.');
  }
  if (!isUuid(input.orgId) || !isUuid(input.assessmentId) || !isUuid(input.driftEventId)) {
    return null;
  }

  const eventRes = await query<{
    id: string;
    policy_id: string;
    new_revision_hash: string;
    new_source_hash: string;
    acknowledged_at: string | null;
    assessment_status?: string;
  }>(
    `SELECT d.id, d.policy_id, d.new_revision_hash, d.new_source_hash, d.acknowledged_at,
            a.status AS assessment_status
     FROM drift_events d
     JOIN assessments a ON a.id = d.assessment_id AND a.org_id = d.org_id
     WHERE d.id = $1 AND d.assessment_id = $2 AND d.org_id = $3
     FOR SHARE OF a`,
    [input.driftEventId, input.assessmentId, input.orgId],
  );

  const drift = eventRes.rows[0];
  if (!drift) return null;
  assertAssessmentWritable(drift.assessment_status);

  const nextStatus = input.nextStatus ?? 'evidence_recorded';
  const note = input.note?.trim().slice(0, 600) || 'Auditor reviewed regulatory drift and advanced pinned SHA-256 hashes';

  const affected = await query<{ id: string; readiness_status: ReadinessStatus }>(
    `SELECT id, readiness_status
     FROM obligation_responses
     WHERE assessment_id = $1 AND policy_id = $2 AND org_id = $3`,
    [input.assessmentId, drift.policy_id, input.orgId],
  );

  for (const row of affected.rows) {
    await query(
      `UPDATE obligation_responses
       SET pinned_policy_revision_hash = $4,
           pinned_source_content_hash = $5,
           readiness_status = CASE WHEN readiness_status = 'drift_review_required' THEN $6 ELSE readiness_status END,
           attested_by = $7,
           attested_at = now(),
           updated_at = now()
       WHERE id = $1 AND assessment_id = $2 AND org_id = $3`,
      [
        row.id,
        input.assessmentId,
        input.orgId,
        drift.new_revision_hash,
        drift.new_source_hash,
        nextStatus,
        input.actorUserId,
      ],
    );
    await query(
      `INSERT INTO attestation_events (
         org_id, response_id, actor_user_id, previous_status, new_status, note, source_content_hash
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        input.orgId,
        row.id,
        input.actorUserId,
        row.readiness_status,
        row.readiness_status === 'drift_review_required' ? nextStatus : row.readiness_status,
        note,
        drift.new_source_hash,
      ],
    );
  }

  await query(
    `UPDATE drift_events
     SET acknowledged_by = $4, acknowledged_at = COALESCE(acknowledged_at, now())
     WHERE id = $1 AND assessment_id = $2 AND org_id = $3`,
    [input.driftEventId, input.assessmentId, input.orgId, input.actorUserId],
  );

  return {
    acknowledged: true,
    updatedResponses: affected.rows.length,
  };
}
