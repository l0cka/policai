import type { Metadata } from 'next';
import Link from 'next/link';
import { pageMetadata } from '../../lib/site-meta';
import { getPool } from '../../lib/db';
import { fetchMethodLabel, getItemCompleteness, sourceErrorLabel, getSourceHealth, sourceHealthState, ITEM_EXPECTED_FIELDS, ITEM_EXPECTED_FIELD_LABELS, type SourceHealthState } from '../../lib/health-data';
import { CheckCircle, CircleAlert, CircleDash } from '../icons';
import { auDate } from '../../lib/au-date';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = pageMetadata({
  title: 'Source health',
  description:
    'The most recent collection run for every active Policai A2J source, with overdue, failures and their last error.',
  path: '/health',
});

function StatusCell({ state }: { state: SourceHealthState }) {
  if (state === 'retired') {
    return (
      <span className="status status-none">
        <CircleDash />
        Retired
      </span>
    );
  }
  if (state === 'never') {
    return (
      <span className="status status-none">
        <CircleDash />
        Never run
      </span>
    );
  }
  if (state === 'failed') {
    return (
      <span className="status status-failed">
        <CircleAlert />
        Failed
      </span>
    );
  }
  if (state === 'overdue') {
    return (
      <span className="status status-overdue">
        <CircleAlert />
        Overdue
      </span>
    );
  }
  return (
    <span className="status status-ok">
      <CheckCircle />
      OK
    </span>
  );
}

function CompletenessRow({ field, missing }: { field: string; missing: number }) {
  return (
    <div className="completeness-row">
      <dt>{field}</dt>
      <dd className={missing === 0 ? 'cell-quiet' : 'cell-gap'}>
        {missing === 0 ? 'All present' : `${missing} missing`}
      </dd>
    </div>
  );
}

export default async function Health() {
  const pool = getPool();
  const [rows, completeness] = await Promise.all([getSourceHealth(pool), getItemCompleteness(pool)]);
  const failed = rows.filter((r) => sourceHealthState(r) === 'failed').length;
  const never = rows.filter((r) => sourceHealthState(r) === 'never').length;
  const overdue = rows.filter((r) => sourceHealthState(r) === 'overdue').length;
  const retired = rows.filter((r) => sourceHealthState(r) === 'retired').length;
  const ok = rows.length - failed - never - overdue - retired;

  return (
    <>
      <header className="page-bar">
        <div className="page-bar-title">
          <h1>Source health</h1>
          <dl className="bar-stats">
            <div className="stat">
              <dt>active</dt>
              <dd>{rows.length - retired}</dd>
            </div>
            <div className="stat">
              <dt>reporting</dt>
              <dd>{ok}</dd>
            </div>
            <div className={overdue > 0 ? 'stat stat-warn' : 'stat'}>
              <dt>overdue</dt>
              <dd>{overdue}</dd>
            </div>
            <div className={failed > 0 ? 'stat stat-fail' : 'stat'}>
              <dt>failed</dt>
              <dd>{failed}</dd>
            </div>
            <div className="stat">
              <dt>never run</dt>
              <dd>{never}</dd>
            </div>
          </dl>
        </div>
      </header>
      <p className="page-intro">
        The most recent collection run for every active source. Failures are listed first, and a
        source that fails keeps its last error so the cause is visible without opening the logs. A
        source with no successful run for more than three days counts as overdue; the collector
        runs daily, so one missed run stays within the limit. Retired sources are no longer
        collected and are listed last.
      </p>

      <p className="table-scroll-hint" id="health-scroll-hint">
        Scroll horizontally to view all columns.
      </p>
      <div
        className="table-wrap health-table"
        role="region"
        aria-label="Source health, scrollable"
        aria-describedby="health-scroll-hint"
        tabIndex={0}
      >
        <table role="table">
          <caption className="sr-only">Most recent collection run for each active source</caption>
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">Source</th>
              <th scope="col" role="columnheader">Method</th>
              <th scope="col" role="columnheader">Last run</th>
              <th scope="col" role="columnheader">Status</th>
              <th scope="col" role="columnheader" className="cell-num">Found</th>
              <th scope="col" role="columnheader" className="cell-num">New</th>
              <th scope="col" role="columnheader">Error</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((r) => {
              const state = sourceHealthState(r);
              return (
                <tr key={r.name} role="row" data-state={state}>
                  <th scope="row" role="rowheader">{r.name}</th>
                  <td role="cell" data-label="Method" className="cell-method">{fetchMethodLabel(r.fetch_method)}</td>
                  <td role="cell" data-label="Last run" className="cell-run">
                    {r.next_run_at
                      ? auDate(new Date(r.next_run_at), {
                          timeZone: 'Australia/Sydney',
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        })
                      : '—'}
                  </td>
                  <td role="cell" data-label="Status" className="cell-status">
                    <StatusCell state={state} />
                  </td>
                  <td role="cell" data-label="Found" className="cell-num">{r.items_found ?? '—'}</td>
                  <td role="cell" data-label="New" className="cell-num">{r.items_new ?? '—'}</td>
                  <td role="cell" data-label="Error" className={r.error ? 'cell-error' : 'cell-error cell-empty'}>
                    {sourceErrorLabel(r.error) || '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <section className="completeness" aria-labelledby="completeness-heading">
        <h2 id="completeness-heading" className="list-heading">Record completeness</h2>
        <p className="list-note">
          {completeness.total} relevant{' '}
          {completeness.total === 1 ? 'record' : 'records'} collected. Counts below are
          computed by the database, so each field is measured against the same set. This
          measures the records that exist, not how much of the sector the radar covers.
        </p>
        <dl className="completeness-list">
          {ITEM_EXPECTED_FIELDS.map((field) => (
            <CompletenessRow
              key={field}
              field={ITEM_EXPECTED_FIELD_LABELS[field]}
              missing={completeness.missing[`missing_${field}`]}
            />
          ))}
        </dl>
        <p className="list-note">
          Items the enrichment agent screened out as not radar material are omitted from the main
          feed and completeness counts.{' '}
          <Link href="/?filtered=1#radar-feed">Inspect screened-out items</Link>.
        </p>
      </section>
    </>
  );
}