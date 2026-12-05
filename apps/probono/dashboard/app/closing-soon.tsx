'use client';

import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { countdown, daysUntil, urgency } from '../lib/deadline-days';
import { filterClosingCards, type ClosingWindow } from '../lib/deadline-filter';
import { byWeek, month, utcDate, weekday } from '../lib/deadline-weeks';
import { formatDeadlineDate, type DeadlineCard } from '../lib/deadline-model';
import { AlsoReported, Checked, SecondaryDates, Subject } from './deadline-parts';
import { Search, X } from './icons';
import { useSearchShortcut } from './search-shortcut';

export function ClosingSoon({ rows, today }: { rows: DeadlineCard[]; today: string }) {
  const [query, setQuery] = useState('');
  const [within, setWithin] = useState<ClosingWindow>('all');
  const searchInputRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(searchInputRef);
  const deferredQuery = useDeferredValue(query);

  const visible = useMemo(
    () => filterClosingCards(rows, { query: deferredQuery, window: within, today }),
    [rows, deferredQuery, within, today],
  );

  if (!rows.length) {
    return (
      <div className="empty-state">
        <p className="empty-title">Nothing closing</p>
        <p>No open closing dates have been extracted from the sources yet.</p>
      </div>
    );
  }

  const narrowed = Boolean(deferredQuery.trim()) || within !== 'all';
  const clearAll = () => {
    setQuery('');
    setWithin('all');
  };

  return (
    <>
      <div className="closing-controls">
        <div className="closing-search-field">
          <label className="closing-search">
            <Search />
            <span className="sr-only">Search closing dates</span>
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Escape' || !query) return;
                e.preventDefault();
                e.stopPropagation();
                setQuery('');
              }}
              placeholder={`Search ${rows.length} closing dates by title, kind or source`}
            />
          </label>
          {query ? (
            <button
              type="button"
              className="closing-search-clear"
              aria-label="Clear deadline search"
              onClick={() => {
                setQuery('');
                searchInputRef.current?.focus();
              }}
            >
              <X />
            </button>
          ) : null}
        </div>
        <div className="closing-filters">
          <label>
            <span className="ctrl-label">Closing within</span>
            <select value={within} onChange={(e) => setWithin(e.target.value as ClosingWindow)}>
              <option value="all">All dates</option>
              <option value="14">Next 14 days</option>
              <option value="30">Next 30 days</option>
            </select>
          </label>
          {narrowed ? (
            <button type="button" className="button" onClick={clearAll}>
              Clear filters
            </button>
          ) : null}
          <span className="closing-count" aria-live="polite">
            {visible.length} of {rows.length}
          </span>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="empty-state" role="status">
          <p className="empty-title">No matches</p>
          <p>Try a broader search or a wider window.</p>
          <button type="button" className="button" onClick={clearAll}>
            Clear search and filters
          </button>
        </div>
      ) : (
        <ClosingTimeline rows={visible} today={today} />
      )}
    </>
  );
}

function ClosingTimeline({ rows, today }: { rows: DeadlineCard[]; today: string }) {
  const { weeks, later } = byWeek(rows, today);
  return (
    <>
      {[...weeks, later].map((w) =>
        w.rows.length ? (
          <section className="timeline-week" id={w.id} key={w.id} aria-labelledby={`${w.id}-heading`} tabIndex={-1}>
            <h3 id={`${w.id}-heading`}>{w.heading}</h3>
            {w.rows.map((r, n) => {
              const days = daysUntil(r.date, today);
              return (
                <article className="timeline-entry" key={`${r.key}-${n}`}>
                  <div className={`date-block ${urgency(days)}`} aria-hidden="true">
                    <span className="day">{utcDate(r.date).getUTCDate()}</span>
                    <span className="mon">{weekday(r.date)}</span>
                    <span className="mon mon-month">{month(r.date)}</span>
                  </div>
                  <div className="timeline-body">
                    <h4 className="timeline-subject">
                      <Subject row={r} />
                    </h4>
                    <p className="timeline-kind">
                      <span className="sr-only">{weekday(r.date)} {formatDeadlineDate(r.date, 'day')}: </span>
                      {r.label}
                      <span className="timeline-sep">{' · '}</span>
                      <span className={`timeline-countdown ${urgency(days)}`}>
                        <span className="sr-only">closes </span>
                        {countdown(days)}
                      </span>
                      <Checked row={r} />
                    </p>
                    <SecondaryDates dates={r.secondary} />
                    <AlsoReported row={r} />
                  </div>
                </article>
              );
            })}
          </section>
        ) : null,
      )}
    </>
  );
}