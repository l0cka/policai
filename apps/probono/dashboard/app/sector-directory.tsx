'use client';

import { useDeferredValue, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  JURISDICTIONS,
  TIERS,
  jurisdictionLabel,
  type Jurisdiction,
  type ScoredOrg,
  type TierKey,
} from '../lib/sector-data';
import {
  sectorDirectoryParamsFromUrl,
  sectorDirectoryUrlFromState,
  type SectorDirectoryState,
} from '../lib/sector-directory-url';
import { Search, X } from './icons';
import { useSearchShortcut } from './search-shortcut';

const PREVIEW_ROWS = 6;
const STATE_EVENT = 'probono-radar:sector-directory';

function subscribe(onStoreChange: () => void) {
  window.addEventListener('popstate', onStoreChange);
  window.addEventListener(STATE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener('popstate', onStoreChange);
    window.removeEventListener(STATE_EVENT, onStoreChange);
  };
}

const urlSnapshot = () => window.location.search;
const serverSnapshot = () => '';

function countBy<K>(orgs: ScoredOrg[], key: (org: ScoredOrg) => K) {
  const counts = new Map<K, number>();
  for (const org of orgs) counts.set(key(org), (counts.get(key(org)) ?? 0) + 1);
  return counts;
}

export default function SectorDirectory({
  orgs,
  monitoringAvailable,
}: {
  orgs: ScoredOrg[];
  monitoringAvailable: boolean;
}) {
  const queryString = useSyncExternalStore(subscribe, urlSnapshot, serverSnapshot);
  const urlState = useMemo(
    () => sectorDirectoryParamsFromUrl(new URLSearchParams(queryString)),
    [queryString],
  );
  const { q, jurisdiction, tier, onlyMonitored } = urlState;
  const [expanded, setExpanded] = useState<Set<TierKey>>(new Set());
  const [draftQ, setDraftQ] = useState('');
  const searchValue = draftQ.trim() === q ? draftQ : q;
  const deferredQ = useDeferredValue(searchValue.trim().toLowerCase());
  const searchInputRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(searchInputRef);

  const update = (patch: Partial<SectorDirectoryState>) => {
    const next = { ...urlState, ...patch };
    window.history.replaceState(
      window.history.state,
      '',
      sectorDirectoryUrlFromState(window.location.href, next),
    );
    window.dispatchEvent(new Event(STATE_EVENT));
  };

  const indexed = useMemo(
    () =>
      orgs.map((o) => ({
        org: o,
        hay: `${o.name} ${o.abbrev} ${o.role} ${o.jurisdiction}`.toLowerCase(),
      })),
    [orgs],
  );

  const visible = useMemo(
    () =>
      indexed
        .filter(({ org, hay }) => {
          if (deferredQ && !hay.includes(deferredQ)) return false;
          if (jurisdiction && org.jurisdiction !== jurisdiction) return false;
          if (tier && org.tier !== tier) return false;
          if (onlyMonitored && !org.monitored) return false;
          return true;
        })
        .map(({ org }) => org),
    [indexed, deferredQ, jurisdiction, tier, onlyMonitored],
  );

  const monitoredTotal = useMemo(() => orgs.filter((o) => o.monitored).length, [orgs]);
  const tierCounts = useMemo(() => countBy(orgs, (o) => o.tier), [orgs]);
  const jurCounts = useMemo(() => countBy(orgs, (o) => o.jurisdiction), [orgs]);

  const grouped = useMemo(() => {
    const m = new Map<TierKey, ScoredOrg[]>();
    for (const o of visible) {
      const bucket = m.get(o.tier);
      if (bucket) bucket.push(o);
      else m.set(o.tier, [o]);
    }
    for (const rows of m.values()) {
      rows.sort((a, b) => {
        const ja = JURISDICTIONS.indexOf(a.jurisdiction);
        const jb = JURISDICTIONS.indexOf(b.jurisdiction);
        return ja - jb || a.name.localeCompare(b.name);
      });
    }
    return m;
  }, [visible]);

  const narrowed = Boolean(deferredQ || jurisdiction || tier || onlyMonitored);

  const clearAll = () => {
    update({ q: '', jurisdiction: '', tier: '', onlyMonitored: false });
  };

  return (
    <>
      <div className="sector-directory-controls">
        <div className="sector-search-field">
          <label className="sector-search">
            <Search />
            <span className="sr-only">Search the sector</span>
            <input
              ref={searchInputRef}
              type="search"
              value={searchValue}
              onChange={(e) => {
                setDraftQ(e.target.value);
                update({ q: e.target.value });
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Escape' || !searchValue) return;
                e.preventDefault();
                e.stopPropagation();
                setDraftQ('');
                update({ q: '' });
              }}
              placeholder={`Search ${orgs.length} organisations by name, acronym or what they do`}
            />
          </label>
          {searchValue ? (
            <button
              type="button"
              className="sector-search-clear"
              aria-label="Clear directory search"
              onClick={() => {
                setDraftQ('');
                update({ q: '' });
                searchInputRef.current?.focus();
              }}
            >
              <X />
            </button>
          ) : null}
        </div>
        <div className="sector-directory-filters">
          <label>
            <span className="ctrl-label">Where</span>
            <select
              value={jurisdiction}
              onChange={(e) => update({ jurisdiction: e.target.value as Jurisdiction | '' })}
            >
              <option value="">Everywhere</option>
              {JURISDICTIONS.map((j) => (
                <option key={j} value={j}>
                  {jurisdictionLabel(j)} ({jurCounts.get(j) ?? 0})
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="ctrl-label">Kind</span>
            <select value={tier} onChange={(e) => update({ tier: e.target.value as TierKey | '' })}>
              <option value="">All kinds</option>
              {TIERS.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label} ({tierCounts.get(t.key) ?? 0})
                </option>
              ))}
            </select>
          </label>
          {monitoringAvailable ? (
            <button
              type="button"
              className="sector-radar-toggle"
              aria-pressed={onlyMonitored}
              onClick={() => update({ onlyMonitored: !onlyMonitored })}
            >
              <span className="radar-dot" aria-hidden="true">●</span>
              On the radar ({monitoredTotal})
            </button>
          ) : null}
          <span className="sector-count" aria-live="polite">
            {visible.length} of {orgs.length}
          </span>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="empty-state" role="status">
          <p className="empty-title">Nothing matches</p>
          <p>Try a broader search or fewer filters.</p>
          <button type="button" className="button" onClick={clearAll}>
            Clear search and filters
          </button>
        </div>
      ) : null}

      {TIERS.map((t) => {
        const rows = grouped.get(t.key);
        if (!rows?.length) return null;
        const whole = narrowed || expanded.has(t.key) || rows.length <= PREVIEW_ROWS + 2;
        const shown = whole ? rows : rows.slice(0, PREVIEW_ROWS);
        const mon = rows.filter((r) => r.monitored).length;
        return (
          <section className="sector-tier" key={t.key} aria-label={t.label}>
            <h3 className="list-heading">
              {t.label}
              <span className="list-count">{rows.length}</span>
            </h3>
            <p className="sector-tier-blurb">
              {t.blurb}
              {monitoringAvailable ? ` ${mon} of ${rows.length} on the radar.` : ''}
              {t.key === 'court' || t.key === 'tech_justice' ? (
                <>
                  {' '}
                  <a href="https://policai.org/courts" className="sector-tier-crosslink">
                    Australian court AI practice notes on Policai ↗
                  </a>
                </>
              ) : null}
            </p>
            <ul className="sector-orgs">
              {shown.map((o) => (
                <li className="sector-org" key={`${o.tier}-${o.name}`}>
                  <details>
                    <summary>
                      <span className="sector-org-name">
                        {o.name}
                        {o.abbrev ? <span className="sector-abbr">{o.abbrev}</span> : null}
                        {monitoringAvailable && o.monitored ? (
                          <span className="radar-dot" title="Monitored on Policai A2J — open row for radar signals">
                            ●<span className="sr-only">Already a Policai A2J source</span>
                          </span>
                        ) : null}
                      </span>
                      <span className="sector-org-jur">{jurisdictionLabel(o.jurisdiction)}</span>
                      <span className="sector-role">{o.role}</span>
                    </summary>
                    <div className="sector-org-body">
                      {o.funded_by ? (
                        <p className="sector-funded">
                          <span>Funded by</span> {o.funded_by}
                        </p>
                      ) : null}
                      <div className="sector-org-links">
                        {monitoringAvailable && o.monitored ? (
                          <Link href={`/?q=${encodeURIComponent(o.name)}#radar-feed`}>
                            View radar signals →
                          </Link>
                        ) : null}
                        {o.url ? (
                          <a href={o.url} target="_blank" rel="noopener noreferrer">
                            Organisation site ↗
                          </a>
                        ) : null}
                      </div>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
            {whole ? null : (
              <button
                type="button"
                className="sector-tier-more"
                onClick={() => setExpanded((s) => new Set(s).add(t.key))}
              >
                Show all {rows.length}
              </button>
            )}
          </section>
        );
      })}
    </>
  );
}
