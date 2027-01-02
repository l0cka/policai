import Link from 'next/link';
import { headers } from 'next/headers';
import { getRadarPage, getRadarStats, getRadarSourceStats, getRadarOverview } from '../lib/radar-data';
import { parseRadarState, type RadarSearchParams } from '../lib/radar-state';
import { RadarFilters, RadarPagination, RadarSearch } from './radar-controls';
import { RailDeadlines } from './deadlines';
import { DeadlineStrip } from './deadline-strip';
import { dueSoon } from '../lib/due-soon';
import { getUpcomingDeadlines, sydneyToday } from '../lib/deadline-data';
import { sourceHealthHeadline } from '../lib/health-data';
import { ArrowRight } from './icons';
import { SignalNetwork } from './signal-network';
import { SignalRow } from './signal-row';
import { RATE_LIMITS, rateLimitRetryAfter } from '../lib/rate-limit';

export const dynamic = 'force-dynamic';

export default async function Feed({ searchParams }: { searchParams: Promise<RadarSearchParams> }) {
  const state = parseRadarState(await searchParams);
  if (state.q && (await rateLimitRetryAfter(await headers(), RATE_LIMITS.search)) !== null) {
    return (
      <div className="radar-register" id="radar-feed">
        <header className="page-bar">
          <div className="page-bar-title">
            <h1>Too many searches</h1>
          </div>
        </header>
        <div className="empty-state" role="status">
          <p>Wait a minute, then search again.</p>
          <Link href="/">Back to the radar <ArrowRight /></Link>
        </div>
      </div>
    );
  }
  const { stream, q, opp, filtered } = state;
  const isResearch = Boolean(stream || q || opp || filtered || state.page > 1);
  const [{ rows, pagination }, stats, sources, deadlines, overview] = await Promise.all([
    getRadarPage(state), getRadarStats(), getRadarSourceStats(), getUpcomingDeadlines(),
    isResearch ? null : getRadarOverview(),
  ]);
  const { networkPairs = [], networkSignals = [] } = overview ?? {};

  const today = sydneyToday();
  const due = isResearch ? null : dueSoon(deadlines, today);
  const sourceHeadline = sourceHealthHeadline(sources);
  const reporting = sources.total ? Math.round((sources.ok / sources.total) * 100) : 0;

  return (
    <div className="radar-register" id="radar-feed" data-research={isResearch || undefined}>
      {due ? <DeadlineStrip due={due} /> : null}
      <header className="page-bar">
        <div className="page-bar-title">
          <h1>{isResearch ? 'Search the radar' : 'Radar feed'}</h1>
          <dl className="bar-stats">
            <div className="stat"><dt>new this week</dt><dd>{stats.new_week}</dd></div>
            <div className="stat"><dt>opportunities</dt><dd>{stats.opportunities}</dd></div>
            <div className="stat"><dt>tracked</dt><dd>{stats.tracked}</dd></div>
            <div className="stat stat-sources"><dt>sources</dt><dd>{sources.total}</dd></div>
          </dl>
        </div>
        <div className="page-bar-actions">
          <RadarSearch state={state} research={isResearch} />
        </div>
      </header>
      <p className="page-intro">
        Daily watch on Australian pro bono, legal assistance and law reform signals for pro bono coordinators, community legal centres and legal assistance teams.
      </p>

      <RadarFilters state={state} />

      {stream === 'tech_justice' ? (
        <aside className="suite-callout" aria-label="Related AI rules on Policai">
          <p>
            Looking for binding AI rules and court guidance? Browse{' '}
            <a href="https://policai.org/courts">Australian court AI practice notes</a> and the{' '}
            <a href="https://policai.org/guides/privacy-adm-app-1-7">Privacy &amp; automated decision-making guide (APP 1.7)</a>{' '}
            on the Policai Register.
          </p>
        </aside>
      ) : null}

      <div className="workspace">
        <div className="workspace-main">
          <h2 className="sr-only">Signals</h2>
          {rows.length === 0 ? (
            <div className="empty-state">
              <p className="empty-title">Nothing matches</p>
              <p>{isResearch ? 'Try fewer filters or a broader search.' : 'No signals have been collected yet.'}</p>
              {isResearch ? <Link href="/#radar-feed">Clear search and filters</Link> : null}
            </div>
          ) : null}

          <RadarPagination state={state} pagination={pagination} />
          <div className="rows">
            {rows.map((row) => <SignalRow key={row.id} item={row} opportunity={row.opportunity_open} markOpportunity={!opp} today={today} />)}
          </div>
          <RadarPagination state={state} pagination={pagination} position="bottom" />

          {!isResearch ? (
            <details className="signal-disclosure">
              <summary>Explore the signal network <span>Sources, signals and collections · last 30 days</span></summary>
              <SignalNetwork pairs={networkPairs} signals={networkSignals} />
            </details>
          ) : null}
        </div>

        <section className="rail" aria-label="Deadlines and source health">
          <section className="rail-section">
            <h2>Upcoming deadlines</h2>
            <RailDeadlines rows={deadlines.slice(0, 5)} today={today} />
            <Link href="/deadlines" className="rail-more">
              All deadlines <ArrowRight />
            </Link>
          </section>

          <section className="rail-section">
            <h2>Collection status</h2>
            <p className={`signal signal-${sourceHeadline.tone}`}>
              <span className="signal-dot" />
              {sourceHeadline.label}
            </p>
            <p className="rail-note">{sourceHeadline.note}</p>
            <div className="meter">
              <span>Reporting</span>
              <span className="meter-track">
                <span className="meter-fill" style={{ width: `${reporting}%` }} />
              </span>
              <span className="meter-value">{reporting}%</span>
            </div>
            <Link href="/health" className="rail-more">
              Source health <ArrowRight />
            </Link>
          </section>
        </section>
      </div>
    </div>
  );
}
