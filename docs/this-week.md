# This week

Both applications have a read-only `/this-week` route and a primary navigation
entry on desktop and mobile. They use existing publication rules and data stores;
no collection, editorial approval, email delivery or schema change is performed.

## Policai

`src/lib/this-week.ts` builds the weekly briefing across the seven elapsed days
ending at `collectionAnchor(meta)`, which is `lastUsableAt ?? lastCollectedAt`
(the latest run that was not `failed`). The page shows that exact historical
window and warns when the anchor is more than 36 hours old
(`COLLECTION_STALE_MS`, shared with the header status). The warning names
the anchor: "The latest usable collection is from <date>" when `lastUsableAt`
is set, so it stays true beside a newer "Last collected" stamp from a failed
run, and "The latest collection is from <date>" before any usable run. Without a
usable anchor it reports coverage unavailable, not a quiet week. Detection date
is not presented as the date of a substantive policy change.

The server route reads `getPolicies()`, `getDevelopments()`, and `getArticles()`
with their default public access. That preserves withholding, stale-verification
projection and related-record filtering. Selection helpers are not replacements
for these gates.

`#activity` ("This week's activity") merges three verified public streams into
one newest-first briefing (`buildWeeklyActivityStream`):

- Published analysis (`selectWeeklyArticles`), matched by `publishedAt` Sydney
  calendar day inside the window.
- Verified, non-dismissed developments (`selectWeeklyDevelopments`), matched by
  `detectedAt` inside the window and shown as "Development" in the kind column.
- Dated, sourced legislative lifecycle stages (`stagesBetween` in
  `src/lib/legislation/overview.ts`) for tracked bills, Acts and instruments in
  the register whose stage date falls inside the same seven-day window.

When nothing confirmed fell inside the window, `selectRecentActivityFallback`
surfaces the most recent confirmed articles and developments from before the
window, clearly labelled as older than the window. Unconfirmed leads remain off
`/this-week` and are linked via `/developments?view=radar`.

`#coming-up` ("Coming up") uses today's Sydney date, independently of collection
freshness, and splits dates with `splitUpcomingDeadlines()` into **Deadlines**
(with `upcomingDateCountdown()` day counts and urgency highlight within 14 days)
and **Commencements**. The page is prerendered (`export const revalidate = 3600`),
so "today" is the build's date; the `policai` Worker rebuilds `main` every night
at 00:05 Sydney time (`scheduled` in `worker.mjs`, through a Workers Builds deploy
hook) so it never lags by more than the day. It includes verified proposed,
active and amended policies with effective or commenced dates, or a deadline
date, today or later. Current month/year-only dates remain visible with their
original precision and an exact-day warning. Impossible dates and duplicate
entries are excluded. Calendar dates use the register's normalized YYYY-MM-DD
storage with separate precision metadata.

### Relationship with `/developments`

`/this-week` and `/developments` share the list row
(`src/components/list-row.tsx`, described in
[design-direction.md](./design-direction.md#other-pages)) with Timeline, Courts
and Legislation, but serve distinct roles:

- `/this-week` is the curated weekly briefing (confirmed activity across
  analysis, developments and parliamentary stages, plus upcoming dates).
- `/developments` (`src/components/developments-browser.tsx`) is the searchable,
  month-grouped developments log separating **Confirmed** updates from automated
  **Collector radar** leads (`?view=radar`), with stream/jurisdiction filters
  and `#id` hash reveal that focuses the revealed row. A collector radar lead
  moves to Confirmed when an editor promotes its staged `source-reviews.json`
  item into the policy register
  or timeline (or is dismissed if out of scope).

### Deadlines

Deadlines are ordinary `Policy.dates` entries whose type is in
`DEADLINE_DATE_TYPES` (`src/types/index.ts`):

| Type | Display name | Use for |
|---|---|---|
| `consultation_closed` | Consultation closed | Submissions to a consultation or inquiry close |
| `compliance_due` | Compliance due | Regulated entities must meet an obligation (end of a transition period, a reporting or registration date) |
| `scheduled_review` | Scheduled review | The instrument names a date by which it will be reviewed |

There is no separate deadlines array. `npm run validate:data` applies the usual
date rules (known type, one entry per type, required precision, month/year
anchors on the first day, source evidence on verified records) and rejects a
deadline as the primary date, because the primary date backs `effectiveDate`
and the register key date.

The homepage `src/app/page.tsx` splits the same selection with
`splitUpcomingDeadlines()`. Deadlines render in the server-rendered "Upcoming
deadlines" rail (`src/components/upcoming-deadlines-rail.tsx`); commencements
stay in "Coming up", so no date appears twice. The rail stays visible with an
empty state when no deadline is recorded. It links each item to its policy page
and shows month/year dates as a month or year, with no day count. Below 1024px
the rail sits under the list, so the page also passes `deadlinesDueSoon()` to
`PolicyBrowser`, which shows one line above the list: the number of deadlines
within 14 days and the soonest date, linking to `/this-week#coming-up`. Only
day-precise deadlines count, since a month or year date has no day count, and
the line is absent when none falls within 14 days. Policy pages
list deadline dates under "Deadlines" in the "At a glance" panel, not under
"Policy changes".

Adding deadline values is an editorial step: record the date with its source
evidence like any other verified date.

Because the route is prerendered (`export const revalidate = 3600`), deadlines
advance through the nightly 00:05 Sydney Workers rebuild even when collection
stalls. No canonical JSON is modified. The page does not generate legal
significance claims or summaries beyond the existing records.

## A2J

`lib/this-week-data.ts` coordinates read queries, while `app/this-week/page.tsx`
renders the brief. It reuses shared stream labels, radar opportunity selection,
safe source URLs and deadline helpers.

- Potential opportunities use the radar's existing open-opportunity predicate,
  without an age cutoff. The first page has at most 25 rows, with a total and a
  link to the paginated opportunities feed. A missing deadline is not proof that
  an opportunity is open; the page says availability must be checked.
- Approaching deadlines show up to five future/current action dates, soonest
  first, with a link to all deadlines.
- Recent sector signals use `lib/weekly-query.ts`: relevant items from the last
  168 hours, inclusive of both endpoints and excluding future dates. Publication
  date takes precedence over collection date. The query is parameterized and
  ordered by date then ID, with at most 12 rows and the full matching count.
  Using hours rather than calendar-day intervals preserves the displayed window
  through Sydney daylight-saving transitions.

The brief calls these machine-selected leads, not verified advice or inherently
significant legal developments. Empty sections remain visible. Coverage and
full-feed links support checking beyond the brief.

## Checks

```sh
npm run check
npm --prefix apps/probono/dashboard test
npm --prefix apps/probono/dashboard run typecheck
npm --prefix apps/probono/dashboard run build
```

Root tests cover selection, date boundaries/precision, stale collection and
missing anchors. The SQL integration test executes the actual weekly query on a
disposable in-memory database, including exclusions, total-vs-limit, tie order,
empty results and daylight saving:

```sh
cd apps/probono/dashboard
FIXTURE_DEPENDENCIES="$TMPDIR/a2j-editorial-test" \
  node --experimental-strip-types test/weekly-query.integration.mjs
```

Use the scratch PGlite dependency setup and production-preview instructions in
`apps/probono/dashboard/EDITORIAL.md`. Start the fixture with `FIXTURE_WEEKLY=1`
for `scripts/verify-this-week.mjs`, then run from the root with `EVIDENCE_DIR` set.
Start Policai on loopback port 8898 and A2J on 8896 against the in-memory socket at
8897. The browser suite verifies content, continuation links, navigation, themes
and four viewport widths; it retains axe incomplete results, not only violations.
`FIXTURE_EMPTY=1` provides an empty archive for manual/browser empty-state checks.
Restart the fixture without either flag before the existing editorial browser
suite, which expects four standard records. Never point fixture setup at live
PostgreSQL or copy production credentials. Stop previews after verification.
