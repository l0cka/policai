import Link from 'next/link';
import { STREAMS, isRegisterCrosslinkQuery, radarHref, type RadarState, type radarPage } from '../lib/radar-state';
import { ArrowRight, ArrowUpRight, Flag, Search } from './icons';
import { ScrollStrip } from './scroll-strip';
import { RadarSearchInput } from './radar-search-input';

const SEARCH_COPY = {
  landing: { id: 'hero-search', form: 'Search the radar', label: 'Search the radar', button: 'Search the radar' },
  research: { id: 'feed-search', form: 'Search radar results', label: 'Search signals, sources or topics', button: 'Search' },
};

export function RadarSearch({ state, research }: { state: RadarState; research: boolean }) {
  const copy = SEARCH_COPY[research ? 'research' : 'landing'];
  return (
    <form action="/#radar-feed" method="get" className="radar-search" role="search" aria-label={copy.form}>
      {state.stream ? <input type="hidden" name="stream" value={state.stream} /> : null}
      {state.opp ? <input type="hidden" name="opp" value="1" /> : null}
      {state.filtered ? <input type="hidden" name="filtered" value="1" /> : null}
      <label htmlFor={copy.id} className="sr-only">{copy.label}</label>
      <Search />
      <RadarSearchInput key={state.q ?? ''} id={copy.id} defaultValue={state.q ?? ''} />
      <button type="submit" className="button" aria-label={copy.button}>
        Search{research ? null : <span className="radar-search-more"> the radar</span>}
      </button>
    </form>
  );
}

export function RadarFilters({ state }: { state: RadarState }) {
  const filtered = Boolean(state.q || state.stream || state.opp || state.filtered);
  return (
    <div className="radar-controls">
      <ScrollStrip label="Radar filters">
        <Link href={radarHref(state, { stream: undefined })} className={!state.stream ? 'active' : ''} aria-current={!state.stream ? 'true' : undefined}>All</Link>
        {Object.keys(STREAMS).map((key) => (
          <Link key={key} href={radarHref(state, { stream: key })} className={state.stream === key ? 'active' : ''} aria-current={state.stream === key ? 'true' : undefined}>
            <span className="filter-dot" style={{ background: `var(--s-${key})` }} aria-hidden="true" />
            {STREAMS[key]}
          </Link>
        ))}
        <span className="filters-sep" aria-hidden="true" />
        <Link href={radarHref(state, { opp: state.opp ? undefined : '1' })} className={state.opp ? 'active' : ''} aria-current={state.opp ? 'true' : undefined}><Flag /> Opportunities</Link>
      </ScrollStrip>
      {filtered ? <div className="radar-context">
        <p>{state.filtered ? 'Screened-out items' : 'Relevant signals'}{state.stream ? ` · ${STREAMS[state.stream]}` : ''}{state.opp ? ' · Open opportunities' : ''}{state.q ? ` · “${state.q}”` : ''}</p>
        <div className="radar-context-actions">
          {state.q && isRegisterCrosslinkQuery(state.q) ? (
            <a href={`https://policai.org/search?q=${encodeURIComponent(state.q)}`}>
              Search “{state.q}” in Policai AI Register <ArrowUpRight />
            </a>
          ) : null}
          <Link href="/#radar-feed">Clear search and filters</Link>
        </div>
      </div> : null}
    </div>
  );
}

export function RadarPagination({ state, pagination, position = 'top' }: {
  state: RadarState;
  pagination: ReturnType<typeof radarPage>;
  position?: 'top' | 'bottom';
}) {
  const { page, pages, first, last, total } = pagination;
  if (total === 0 || (position === 'bottom' && pages === 1)) return null;
  return (
    <div className={`radar-pagination radar-pagination-${position}`}>
      <p>{total ? `${first}–${last} of ${total} signals` : '0 signals'}{pages > 1 ? ` · Page ${page} of ${pages}` : ''}</p>
      {pages > 1 ? <nav aria-label={`Radar pages (${position})`}>
        {page > 1 ? <Link href={radarHref(state, { page: page - 1 })}>Newer</Link> : <span aria-disabled="true">Newer</span>}
        {page < pages ? <Link href={radarHref(state, { page: page + 1 })}>Older <ArrowRight /></Link> : <span aria-disabled="true">Older</span>}
      </nav> : null}
    </div>
  );
}
