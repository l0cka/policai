# UI, Design Tokens, and Interactive Views Reference

This reference covers shared design tokens, Policai stylesheet rules, header
and theme conventions, tab lists, the `/coverage` map, and `/policies/[id]`
related instruments. For visual identity see [design-direction.md](./design-direction.md)
and [ui-editorial-index.md](./ui-editorial-index.md); for register and A2J
research interface contracts see
[research-interface.md](./research-interface.md).

## Shared design tokens

`design/tokens.css` is the single source for values shared across all three
sites (Policai, Policai A2J, and Policai Audit): type scale (`--type-*`), font
roles (`--font-sans`, `--font-display`, `--font-mono`), spacing (`--space-*`,
`--touch-target`), radii (`--radius`, `--radius-control`, `--radius-surface`,
`--radius-pill`), focus ring (`--focus-ring-*`), core, status, selected-control
(`--selected-*`) and row-hover colours, rules, shadows and motion. Each
Cloudflare Workers build sees only its own app directory (`apps/probono/dashboard`
for A2J, `apps/audit` for Audit), so apps do not import across boundaries.
`node scripts/sync-design-tokens.mjs` writes byte-identical copies to
`src/app/design-tokens.css`, `apps/probono/dashboard/app/design-tokens.css`, and
`apps/audit/src/app/design-tokens.css`; all three apps import their copy from
`globals.css`. Never edit a copy. `src/lib/design-tokens-sync.test.ts` (in
`npm run test`, so `npm run check`) fails when any of the three copies drifts.
Keep app-only values (Policai's `--jd-*`, A2J's `--s-*` stream colours) in each
app's `globals.css`, and don't redeclare a shared token there. The shared
file also carries `--chrome` (sidebar and page ground) and `--font-reading`
(long-form body). Each app sets `--font-inter` itself with `next/font/local`,
because each build sees only its own directory.
When an app-only token has the same value as a shared one, write it as an alias
(`--destructive: var(--alarm)`), not a second copy of the hex pair.

In Policai's stylesheets (`src/app/globals.css`,
`src/app/coverage/coverage.css`) a font size, radius or tracking value that
equals a token is written as the token. Two values stay literal on purpose:
`.coverage-clear` keeps `2.75rem` because `coverage-css.test.ts` pins it, and a
`min-height` that sets a row height, not a hit target, does not use
`--touch-target`. The sticky phone bar and the focus clearance it needs
(`--scroll-clear-top`, WCAG 2.4.11) are set in the `html` rule of `@layer base`. Tailwind's `rounded-md` reads `--radius-surface` through
the `@theme` block, and `rounded-lg` reads `--radius`; the other radius
utilities use Tailwind's defaults. `.label` and `.label-caps` (`@layer
components`) are the sentence-case label at `--type-small`, weight 500. A coverage cell's keyboard focus uses
the focus-ring width and colour with a 1px offset, so the ring stays inside
the cell grid; the selected cell keeps its own outline.

`src/lib/design-tokens-unused.test.ts` (also in `npm run test`) fails when a
custom property declared in root Policai (`src`), A2J
(`apps/probono/dashboard`), or Policai Audit (`apps/audit/src`) CSS is never
read. Each app is checked against its own files, and a shared token from
`design/tokens.css` passes when any of the three apps reads it. A property
counts as read when:

- a rule reads it with `var()`, or another property that is itself read does;
- a script names it, or builds it from a template (`var(--jd-${id})`);
- it is a `@theme` variable and a Tailwind class uses it (the `card` colour
  by `bg-card`, the `md` radius by `rounded-md`);
- it is a `--tw-prose-*` variable and the `prose` class is rendered.

Delete a property the test reports, or its `@theme` mapping; there is no
allowlist (`NOT_YET_ADOPTED` has been removed). Its fixtures use made-up token
names on purpose: Tailwind scans test files and Markdown for class and
variable names, so a real theme name there adds CSS to the build.

## Header, Client Boundary, and Theme Init

- **Header collection strip:** The header strip shows `meta.lastCollectedAt`
  through `collectionStripProps` and `formatCollectedAt` in
  `src/lib/collection-strip.ts` (a plain module, so the server layout may call
  them), pinned to `Australia/Sydney`. It never shows `lastHealthyAt`, which
  would date the strip to the last fully healthy run. Its label comes from
  `collectionStatusLabel` and never prints the health value: "Sources
  reached", "N of M sources unreachable", or, first in priority, "Last
  collected <date>" once `isCollectionStale` finds the stamp more than 36
  hours old (`COLLECTION_STALE_MS`, which `/this-week` shares). The date is
  absolute; no relative age is rendered. The server renders the verdict for
  `renderedAt`, the time the layout was built, and `Header` re-reads it
  against the reader's clock after hydration and when the tab becomes
  visible, so a prerendered page cannot keep a fresh label through a stalled
  collector. `collectionTone` sets the colour: green when every due source
  was reached, muted grey when a degraded run missed under a tenth of its due
  sources (`SOURCE_WARNING_SHARE`), and amber for a wider outage, a failed
  run or a stale stamp. A handful of unreachable feeds is normal operation,
  so it does not put a warning on every page; the count stays in the label
  and the link still goes to `/status`. Below `sm` the green and grey labels
  are hidden; an amber label stays visible and may wrap to two lines.
  `formatCollectedAt` falls back when the stamp is missing or unparseable,
  and such a stamp is never stale.
- **Client-boundary rule:** A server module (one without `'use client'`)
  imports only components from a `'use client'` module. Any other value it
  imports, such as a string or a function, becomes a client reference in the
  RSC payload, which the browser resolves only after that module's chunk
  loads. Put shared values in a plain module instead.
  `src/app/client-boundary.test.ts` enforces this. A client reference inside
  `<head>` that suspends during hydration makes React replay the `<head>`
  singleton and lose its place in the document, and the load fails with
  React #418.
- **Theme init:** `src/components/layout/theme-init.ts` holds the storage key
  and the static init script. The root layout renders the script in `<head>`
  so a stored light or dark choice applies before first paint, with no flash
  of the system theme. `<html data-theme>` is the single source of truth: the
  script sets it, `ThemeToggle` reads it through `useSyncExternalStore` and
  its selection updates it, so every toggle on the page agrees. The server
  renders the system option because it cannot know the stored choice. Storage
  can be unavailable (private mode, blocked cookies); the choice then applies
  to the current page view only.
- **Scroll to top:** `src/components/ui/back-to-top.tsx` shows a fixed
  "Scroll to top" button once the page is past 300px, with a passive scroll
  listener. Activating it focuses `#main-content` (the root layout's `<main>`
  carries `tabindex="-1"`, so it is a focus target but not a tab stop) with
  `preventScroll`, then scrolls with `behavior: 'smooth'` unless
  `prefers-reduced-motion: reduce` matches, in which case it jumps instantly.
  The focus move keeps keyboard and screen-reader users on the page after the
  button unmounts; `back-to-top.test.tsx` pins the threshold, the listener
  cleanup, the focus call and both scroll behaviors.
- **Reduced-motion-aware scrolling:** `src/lib/scroll.ts`
  (`smoothScrollBehavior`) is the single source of the `behavior` value for
  programmatic scrolling: `'smooth'` normally, `'auto'` when
  `prefers-reduced-motion: reduce` matches. BackToTop, the register search
  submit (which scrolls `#policy-register` into view) and the policy detail
  clause deep links all read it, so no scroll path animates for a user who
  asked for reduced motion; `scroll.test.ts` pins both branches and each
  consumer suite pins its wiring.
- **Reduced-motion animation guards:** the `prefers-reduced-motion: reduce`
  block in `src/app/globals.css` disables every CSS animation the root
  stylesheet declares: the clause-arrival flash (`.clause-arrival-flash`),
  the infinite pulse on the healthy collection-health dot
  (`.pulse-live::after`, which stays a static same-colour dot) and the header
  dropdown entrance (`.dropdown-in`, which appears without the slide).
  `globals-motion.test.ts` parses the stylesheet and fails on any
  `animation:` declaration whose selector is missing from the guard block,
  so new animations must be guarded when they land.
- **Rule-finder view focus:** `/rule-finder` swaps the whole question wizard
  for the results view in place (last answer, "Skip to results" or a
  practitioner preset) and back ("Start again"), so the control that
  triggered the swap unmounts. Both view headings (`#finder-question`,
  `#finder-results`) carry `tabindex="-1"`, and a mode-change effect in
  `src/components/rule-finder.tsx` focuses the incoming view's heading with
  `preventScroll` and scrolls it into view with `block: 'nearest'`, so
  keyboard and screen-reader users keep their place across every transition.
  The first render never moves focus, so a shared `?who=…&where=…` link
  loads without stealing it; `page.test.tsx` pins the three focus moves, the
  no-steal on load and Next.js history-state retention across query writes.
- **In-page jump targets:** The "On this page" navs on `/this-week`,
  `/legislation`, `/guides/[slug]` and `/methodology` link to section and
  heading ids, and every target carries `tabindex="-1"` (the two `/this-week`
  sections directly, the `/legislation` `Section` component, the guide and
  methodology `<h2>`s). Fragment navigation then moves keyboard and
  screen-reader focus to the target, so a jump lands the reader inside the
  section instead of leaving them tabbing from the page top; the targets are
  focus destinations but never tab stops. No JavaScript is involved — all
  four pages stay server-rendered — and each page suite pins every hash link
  in its nav to a focusable target.

## Tab lists

`src/components/tab-list.tsx` (`TabList`, `tabPanelId`, `TabItem`) is the one
implementation of the ARIA tabs pattern in root Policai. The policy detail
sections (`src/app/policies/[id]/policy-detail-tabs.tsx`) and the developments
browser (`src/components/developments-browser.tsx`) render it; both own their
selection state and their panels, and `TabList` owns the widget:
`role="tablist"`/`role="tab"` with `aria-selected`, a roving `tabindex` with
one tab stop, ArrowLeft/ArrowRight that wrap, Home and End, and
`aria-controls` wiring to a `role="tabpanel"` whose `id` is
`tabPanelId(baseId, id)` and whose `aria-labelledby` points back at the tab.
The caller passes a `baseId` from `useId()` so several tab lists can share a
page. Keyboard selection moves focus to the newly selected tab; the global
`:focus-visible` ring in `src/app/globals.css` supplies the focus style, so
the component adds none. Do not hand-roll tablist markup or keyboard
handling in a page component; extend `TabList` instead.

The policy detail tabs keep their selection in the URL (`?tab=`), the same
`useSyncExternalStore` pattern the developments browser uses for `?view=`: the
snapshot covers `location.search` plus `location.hash`, a selection replaces
the current history entry while retaining Next.js history state, unrelated
query parameters survive the write, and a parameter at the default tab is
omitted, so a chosen section is shareable and restored by Back/Forward. An
unknown `tab` value falls back to Overview, so the tablist never holds a value
without a matching panel. A `#chunk-` clause deep link still overrides the
query tab and focuses the target clause; clicking any tab releases the hash
through the same write, so the override can never fight an explicit selection.
`policy-detail-tabs.test.tsx` pins the URL hydration, the invalid-value
fallback, the write with unrelated-parameter preservation and default omission,
the Back/Forward re-sync, and the hash override-and-release behaviour.

The popover menus on the policy detail page — the "More" action menu and the
"Developer / RAG" export menu on the Clauses tab — and the register's filter
disclosures also close on an outside click, through the shared
`useDismissDetailsOnOutsideClick` hook
(`src/hooks/use-dismiss-details-on-outside-click.ts`). The hook takes a ref to
a `<details>` element or to a container holding them — the policy detail page
wires its two menus, `PolicyBrowser` wires the filter group once — and a
document-level `click` listener closes every open menu the click landed
outside, so interactions inside a menu (copy, download, the nested disclosure,
ticking filter checkboxes) keep it open while a tap on empty space dismisses
it: the native dismissal gesture `<details>` does not provide on touch
devices, where an open overlay would otherwise stay over the content.
`policy-detail-tabs.test.tsx` and `policy-browser.test.tsx` pin both
directions.

## Coverage map

`/coverage` answers "who has an instrument on this subject, and where is
there nothing?" as a table of themes (rows) by jurisdiction (columns). The
nav calls it Coverage map, a view of the Register
(`src/lib/site-nav.ts`). `/network` and any query string on it
redirect there with a 308 (`next.config.ts`). `/api/network` is unchanged
and still serves `buildNetworkData` nodes and edges.

- **Data:** `buildCoverageData(policies, THEMES)` in `src/lib/coverage-data.ts`
  is pure. It counts the public register read (`getPolicies()`: verified,
  non-trashed, non-withheld) per `policy.themes` entry and jurisdiction, and
  per `policy.type` for the "By instrument type" axis on the same code path.
  Each cell holds record ids. Columns follow `COVERAGE_JURISDICTIONS`
  (Federal, NSW, Vic, Qld, SA, WA, Tas, ACT, NT). Rows are sorted by total,
  then label. A theme is charted when it has `COVERAGE_MIN_RECORDS` records.
  The value is 1, so every theme in the controlled vocabulary with a public
  record is a row: `validate:data` requires two non-trashed register records
  per theme (fewer than two public records is only a warning), and a hidden
  theme cannot show where coverage is missing. Raise the threshold if the
  vocabulary grows past what one table can show; uncharted themes are then
  counted in the footnote.
- **Rendering:** the route is prerendered (`revalidate = 3600`, no `dynamic`
  export). It never reads `searchParams` on the server: `CoverageMap` reads
  the selection from the query string in the browser. The build reads
  `policies.json` through the public `getPolicies()` projection and builds
  the matrix in one pass over the public records.
  `src/app/coverage/page.test.tsx` guards the export, asserts SSR table HTML,
  and asserts that withheld, unverified and trashed records never reach a
  cell or a drill-down list.
- **Copy:** every count and sentence on the page (standfirst, footnote, empty
  state) comes from `coverageStandfirst`, `coverageFootnote` and
  `coverageEmptySentence`. Do not type numbers into the page. The footnote
  agrees in number for 0, 1, 2 and many themes; its cases are a table in
  `coverage-data.test.ts`. An empty register must read "None of the N themes
  … has a verified record yet". Clauses join with "; ", so an empty chart
  with both below-threshold and unused themes does not run "and" between
  the two groups.
- **URL:** `?theme=<key>&j=<jurisdiction>` selects a cell, `theme` alone a row,
  `j` alone a column, and `by=type` (with `type=<key>`) switches the axis.
  Unknown values are ignored. Opening and closing use `replaceState`; moving
  from one selection to another uses `pushState`, so Back restores it. Both
  retain Next.js history state, like the register, timeline, courts and
  developments browsers (`coverage-map.test.tsx`). `/coverage` is in
  `sitemap.ts` (`sitemap.test.ts`).
- **Markup:** one server-rendered `<table>` from the client component
  `CoverageMap` (`src/components/coverage-map.tsx`). Count cells are buttons
  in a roving-tabindex grid: one tab stop, arrows, Home and End, Enter or
  Space to open the drill-down row under the selection, Escape or "Clear
  selection" to close it and return focus. Below 768px the same rows are
  restyled as CSS grid strips. Changing `display` on table elements drops
  their table semantics in some browsers, so every table element carries its
  explicit ARIA role (`table`, `rowgroup`, `row`, `columnheader`,
  `rowheader`, `cell`). A selection loaded from the URL scrolls the
  drill-down row (the `<tr class="coverage-drill-row">`, not the inner
  `.coverage-drill` panel) into view, and the same load moves focus to the
  `.coverage-drill` panel (`tabindex="-1"`, focused with
  `preventScroll: true` before the scroll) so keyboard and screen-reader
  users land on the record list instead of the top of the page. A
  `scroll-margin-top` only on the
  panel leaves shared phone links under the sticky header and column strip.
  The browser adds the row's `scroll-margin-top` to the document's
  `scroll-padding-top` (`--scroll-clear-top` in `globals.css`: `6.5rem`, and
  `9rem` from `min-width: 40rem`), so the margin is the clearance wanted, the
  site header height (`--coverage-sticky-top`) plus, below 768px, the sticky
  column strip (`--coverage-strip-height`) plus `--space-2`, minus
  `--scroll-clear-top`.
  `CoverageMap` measures both heights before it scrolls and again when either
  element resizes (`ResizeObserver` with `box: 'border-box'`, so a
  border or padding change on either sticky element is observed). Below
  768px the drill-down head stacks "Clear selection" under the heading, so
  the fixed "Scroll to top" button at the bottom right never covers it.
  From 768px the clear control stays in the head row and uses padding so
  its hit target clears that button. `coverage-css.test.ts` evaluates those
  CSS rules, so a change to the margin, the scroll-padding or the head
  layout fails CI, and asserts that padding plus margin still equals header
  (+ strip below 768px) + `--space-2`, and pins the stacked head and
  clear-button hit target; `coverage-map.test.tsx` pins what `CoverageMap`
  observes and that the observer uses `border-box`.
  `scripts/verify-coverage.mjs` is not in CI. It checks on phone and
  desktop, light and dark, that the drill-down heading clears both after a
  deep link and a click, sits within 48px of the strip on a phone, and (at
  430x932 and 768x1024) that "Clear selection" is clear of "Scroll to top":
  `POLICAI_VERIFY_URL=http://127.0.0.1:<port> POLICAI_EVIDENCE_DIR=<dir>
  node scripts/verify-coverage.mjs` against a loopback production build.
- **Styling:** `src/app/coverage/coverage.css`. The four cell levels are
  `color-mix()` of `--primary` into `--background`, local to the page.

## Related instruments

`/policies/[id]` lists the instruments related to a record under its summary.
`relatedInstruments(policy, publicPolicies)` in `src/lib/related-policies.ts`
is pure. It runs `buildNetworkData` over the public read (`getPolicies()`)
and takes `getNetworkConnections` for the record: two shared themes in one
jurisdiction, three across jurisdictions. A record with no connection renders
no heading.

- **Order:** a superseding or superseded record first ("Superseded by" or
  "Supersedes", in `--status-repealed`), then neighbours by shared-theme
  count, descending. Ties go to a record in the viewed record's jurisdiction,
  then the newest primary date, then the title in `en-AU` order. A superseded
  record appears once. `related-policies.test.ts` pins every tie-breaker.
- **Shares line:** the shared themes in the viewed record's theme order.
- **Expander:** `expandable-list.tsx` renders the toggle only when the total
  exceeds `RELATED_VISIBLE_LIMIT` (8). The button carries `type="button"`,
  `aria-expanded`, and `aria-controls` pointing at the list's `useId`, its
  accessible name alternates between `Show all N related` and `Show fewer`,
  and collapsing removes the remaining items from the DOM rather than hiding
  them. `expandable-list.test.tsx` pins these contracts, including the
  server-rendered collapsed state.
- **Counts:** the page computes the list and the "Show all N related" total
  from the data, so they move with the theme vocabulary.
- **Rendering:** the server renders every item and the first eight are in
  the HTML. Only `src/components/related/expandable-list.tsx` is a client
  component (the expander). Do not re-add a `loading.{tsx,ts,jsx,js}` in
  `src/app/policies/[id]/` or any parent segment up to `src/app`. React
  outlines a Suspense boundary that large into hidden segments that a script
  reveals, so without JavaScript the page stays on its skeleton and shows
  6 of the 8 items. Trade-off: a first uncached client navigation keeps the
  previous page until the server renders (about 40 to 80 ms; no pending cue).
  `no-route-boundary.test.ts` guards the route and its parents, and
  `scripts/verify-related.mjs` checks the rendered page with and without
  JavaScript, light and dark, at 1440x900 and 390x844 (it is not in CI):
  `POLICAI_VERIFY_URL=http://127.0.0.1:<port> POLICAI_EVIDENCE_DIR=<dir>
  node scripts/verify-related.mjs` against a loopback production build.

## Copy-to-clipboard

`/policies/[id]` offers "Copy text", "Copy link", and the citation block
copies its lines. All of them copy through `copyTextToClipboard` in
`src/lib/clipboard.ts`: it tries `navigator.clipboard.writeText` and, when the
API is missing or rejects (for example on an insecure origin or a denied
permission), falls back to a hidden textarea plus `document.execCommand('copy')`
and returns whether either path succeeded. The fallback moves focus to the
temporary textarea, so `copyViaSelection` captures `document.activeElement`
before appending it and restores focus afterwards; keyboard and screen-reader
users stay on the copy button they activated instead of being dropped on
`<body>`, which matters because the fallback is the common path on Firefox and
any non-HTTPS origin.

`useCopyStatus` in `src/hooks/use-copy-status.ts` holds the button state for
every copy button: `idle`, `copied`, or `failed`, resetting to `idle` after
1800 ms and clearing its timer on unmount. The visible status text sits in an
`aria-live="polite"` region so screen readers hear the outcome. `copy-text-button.tsx`
owns that region; `policy-detail-tabs.tsx` and `register-passkey.tsx` render
plain labels. Both tests are behaviour tests: `clipboard.test.ts` pins the
fallback order and the focus restore, and `copy-text-button.test.tsx` pins the
live-region announcement and the failed state.

`copy-view-link-button.tsx` extends the pattern to filtered research views: it
copies `window.location.href` read at click time (the URL mutates as filters
change, and `window` is absent during SSR), and appears only where the current
view carries URL state — beside the count in the shared `FilterBar` (`/timeline`,
`/courts`, `/developments`), in the register filter row beside "Clear search and
filters" (`/policies`), beside Reset on `/search`, in the rule-finder
results action row (`/rule-finder`), whose `?who=&where=&use=` query is the
whole answer state a shared link needs, and in the coverage map controls row
beside the legend (`/coverage`), whose `?by=`, `?theme=`/`?type=` and `?j=`
query is the whole drill state a shared link needs. A plain page keeps its
address bar as the shareable URL, so the button stays hidden until a filter,
search term, or staged facet makes the URL worth sharing.

## Timeline browser filters

`/timeline` (`src/components/timeline-browser.tsx`) narrows events with three
`FilterSelect` controls inside the shared `FilterBar`: year, jurisdiction and
event type. The year options are derived from the loaded events (via
`parseCalendarDateForDisplay(...).getFullYear()`), sorted newest first, so the
control only ever offers years that exist in the data. Year filtering and the
"years covered" metric both read the same parse, so a date string that does
not match the `YYYY-MM-DD` prefix pattern falls back to `new Date(value)`
consistently. All three filters combine with AND, the live-region count in
`FilterBar` updates as they change, and "Clear filters" resets all three.

The three filters live in the URL (`?year=`, `?jurisdiction=`, `?type=`) so a
filtered timeline can be shared, bookmarked and restored by Back/Forward, the
same pattern the register and courts browsers use: `useSyncExternalStore` over
`window.location.search`, a stable empty snapshot for server rendering, and
filter changes that replace the current history entry while retaining Next.js
history state. Incoming values are validated against the data and the known
vocabularies — a year must be a four-digit year present among the loaded
events, a jurisdiction must be a `JURISDICTION_NAMES` key, a type must be one
of `POLICY_LIFECYCLE_TIMELINE_EVENT_TYPES` — and anything else falls back to
`all`, so the selects never hold a value without a matching option. "Clear
filters" removes all three parameters.

When two or more filters are active and the result is empty,
`suggestTimelineRecoveries` (`src/lib/timeline-filters.ts`) offers one
removal per active filter whose relaxed match recovers events, ranked by the
recovered count (ties keep the year → jurisdiction → type order) and rendered
as chips in the timeline's empty state. The match predicate
`timelineEventMatchesFilters` is shared with the displayed filter, so the
suggested counts can never drift from what the selects show. Clicking a chip
removes only that one filter through the same URL write path, and the
recovered events appear immediately; focus then moves to the shared
`FilterBar` results count (`#filter-results`), which stays mounted across
both the zero-result and recovered states, so keyboard and screen-reader
users keep their place when the chip unmounts. `Clear filters` makes the
same focus move for the same reason. No chips appear when a single filter is
active or when removing any one of them recovers nothing.
`timeline-browser.test.tsx` pins the option list, the combined narrowing, the
single clear control, URL hydration, invalid-value fallback, URL writes,
popstate re-sync, chip ranking, single-filter removal and the no-chips cases.

## Developments browser filters

`/developments` (`src/components/developments-browser.tsx`) keeps its whole
view state in the URL: `?q=` (free-text search over title, summary and source),
`?jurisdiction=`, `?stream=` and `?view=` (the Confirmed / Collector radar tab),
so a filtered or tabbed developments log is shareable and survives Back/Forward
— the same `useSyncExternalStore` pattern as the timeline browser, with the
snapshot covering both `location.search` and `location.hash` because the page
also serves `#<id>` deep links from the feeds and articles. `splitState` owns
the boundary between the two halves: `URLSearchParams` parses only the query
half and `decodeHashId` reads only the hash half, so a shared `?q=senate#id`
link filters on `senate` rather than on `senate#id`, and an unknown hash never
silently drops the filters beside it. A parameter at its
default is omitted (no `view` on the data-derived default tab, no `q` when the
search is empty), unrelated query parameters are preserved, and writes retain
Next.js history state. Incoming `jurisdiction` and `stream` values are validated
against `JURISDICTION_NAMES` and `DEVELOPMENT_STREAMS`, an unknown `view` falls
back to the data-derived default, and anything invalid simply renders unfiltered
rather than sticking a value without a matching option. A `#<id>` hash that
matches a development overrides the query filters, switches to that item's tab
and focuses the revealed row (the #937/#938 focus-before-scroll behaviour).
`developments-browser.test.tsx` pins URL hydration, invalid-value fallback,
combined filter narrowing, unrelated-parameter preservation, history-state
retention, Back/Forward re-sync, the default-omitted `view` parameter, and
filter parsing when the URL carries both a query and a hash.

## Developments filter recovery

When a search plus jurisdiction plus stream combination leaves zero
developments on the active tab, `suggestDevelopmentsRecoveries`
(`src/lib/developments-filters.ts`) computes, for each active filter, how
many items a single removal would recover and renders one pill chip per
removal that recovers more than zero: `Clear search`, `Show all
jurisdictions`, `Show all streams`, each labelled with its recovered count
(`(1 development)` / `(N developments)`). Chips are sorted by recovered
count descending, then by a fixed stability order (search → jurisdiction →
stream) so equal counts never reshuffle between renders. The match
predicate `developmentMatchesFilters` is shared with the displayed filter,
so a chip's count can never disagree with what clicking it shows, and
counts are computed against the active tab's items, so a chip never
promises items hidden behind the other tab. Clicking a chip clears only
that filter through the same URL write path and keeps the other active
filters; the full `Clear search and filters` reset stays below the chips.
Chips and both clear controls move focus to the shared `FilterBar` results
count (`#filter-results`) so the click never strands focus on an unmounted
element. No chips appear when a single filter is active or when removing any one of
them recovers nothing. `developments-browser.test.tsx` pins the chip counts
and ordering, single-filter click recovery with the URL updated, per-tab
counting, and the absence of chips with a single active filter or when no
removal recovers anything.

## Register record preview

The policy register's record preview pane (`src/components/policy-preview.tsx`)
opens from a row's Preview button (`[data-preview-for="<id>"]`) and moves focus
to the pane on open. Pressing `Escape` while focus is anywhere inside the pane
closes it — the same guard-and-`preventDefault()` pattern as the coverage map's
selection — and `PolicyBrowser`'s `closePreview` returns focus to the row's
Preview button, so keyboard users are never stranded when the pane unmounts;
the Close button remains the pointer path to the same handler. The handler is
scoped to the pane's `<section>`, so `Escape` with the preview closed does not
touch other controls (the filter disclosures keep their own Escape behaviour).
`policy-browser.test.tsx` pins Escape closing the pane from the pane itself and
from a nested control, focus returning to the opener, the Close button working,
and Escape with the preview closed leaving the search field alone.

## Keyboard search shortcut

`useSearchShortcut` (`src/hooks/use-search-shortcut.ts`) focuses a page's
search input for the two standard research-tool chords: a bare `/`, and
`Ctrl`/`Cmd`+`K`. Both ignore `Alt` combinations (so browser and editor
chords still work), in-progress IME composition, keys typed inside an
`input`, `textarea`, `select` or contenteditable region, and presses whose
target sits inside an open `role="dialog"` — the keys keep typing normally
everywhere else, and the hook calls `preventDefault()` only when it actually
moves focus. The home register used to carry its own separate unguarded
`Ctrl K` listener; that was removed and the shared hook is the single owner
of both chords.

Every search surface wires the hook to its input: the home register, the
shared `FilterSearch` (used by `/courts` and `/developments`), `/search`
(`clause-search.tsx`, whose staged-facet focus in #933 reuses the same ref)
and the rule finder's use-case input, so `Ctrl`/`Cmd`+`K` now works on all
of them with the same guards. The register keeps its `Ctrl K` key hint and
`FilterSearch` renders a visible `/` hint at the input's right edge on `sm+`
screens; both are `aria-hidden`, so the shortcuts are discoverable without
announcing anything to screen readers.

`use-search-shortcut.test.tsx` pins the focus move for both chords, the
editable-field, contenteditable, dialog and modifier-key guards, the
unmounted-input no-op and listener cleanup; `filter-bar.test.tsx` pins the
shared control's wiring and its `/` hint.

## Analysis format filter

`/analysis` filters its published pieces by format with link pills
(`src/components/analysis-type-filter.tsx`). `AnalysisPage` computes one count
per format server-side (`typeCounts`, zero-filled for every format in
`ARTICLE_TYPES`) and passes it with `totalCount`; each pill renders its count
in `tabular-nums` (`aria-hidden`, because the link's accessible name stays the
plain format label) and zero-count pills omit the number. A live region below
the nav announces `Showing <visible> of <total> pieces · <format>` on every
format change, so screen-reader users hear the effect of a filter switch even
though the list itself is filtered by the injected `display:none` style rule.
An unpublished format keeps the `No published <format> yet` state and is
announced as `Showing 0 of N pieces`; an unknown `?type=` value is ignored and
reads as `all formats`. `analysis-type-filter.test.tsx` and
`analysis/page.test.tsx` pin the counts, the live-region text (plural and
singular), the empty-format state and the unknown-value fallback.

## Filter search clear and Escape

The shared `FilterSearch` control (`src/components/filter-bar.tsx`, used by
`/courts` and `/developments`) gives every consumer an explicit accessible
clear path instead of relying on the browser-specific native
`<input type="search">` widget. While the field holds text, a 24×24
`Clear search` button (the shared `X` icon, `aria-label="Clear search"`,
global `:focus-visible` ring) sits at the input's right edge and the
decorative `/` hint yields that space; the input's right padding widens so
typed text never overlaps the button. Clicking the button calls
`onChange('')` and moves focus back to the input.

Pressing `Escape` while the input is focused and non-empty clears the field
and calls `preventDefault()` and `stopPropagation()`, so the header's
mobile-menu Escape handler does not fire at the same time; with an empty
field `Escape` passes through untouched so the menu still closes.
`filter-bar.test.tsx` pins the button's visibility toggle, the hint swap,
clear-plus-focus-return on click, and both Escape states.

## Court guidance filter recovery

On `/courts`, a search plus jurisdiction plus audience combination can leave
zero instruments, and the shared `NoResultsState` alone offered only the full
`Clear filters` reset. When at least two of the three filters (`q`,
`jurisdiction`, `audience`) are active and the result list is empty,
`suggestCourtRecoveries` (`src/components/courts-browser.tsx`) computes, for
each active filter, how many instruments a single removal would recover and
renders one pill chip per removal that recovers more than zero:
`Clear search`, `Show all jurisdictions`, `Show all audiences`, each labelled
with its recovered count (`(1 instrument)` / `(N instruments)`). Chips are
sorted by recovered count descending, then by a fixed stability order
(audience, jurisdiction, search) so equal counts never reshuffle between
renders. The chips share `courtNoteMatchesFilters` with the displayed filter,
so a chip's count can never disagree with what clicking it shows. Clicking a
chip clears only that filter through `updateCourtUrl` and keeps the other
active filters; the chip and `Clear filters` both move focus to the shared
`FilterBar` results count (`#filter-results`), which stays mounted across
both result states. The coverage-gap branch (jurisdiction with no verified
instruments) is untouched and shows no chips. `courts-browser.test.tsx` pins
the chip computation and ordering, single-filter click recovery with the
other filters intact, the empty-state-only fallback when no removal recovers
anything, and the absence of chips with a single active filter.

## Court requirements fetch retry

The verified requirement text for an expanded `/courts` note loads on demand
from `/courts/requirements.json` behind a one-shot guard, so the fetch runs at
most once per page view. If that request fails (transient `500`, network
error), the guard resets and the expanded panel's error message carries a
**Try again** button that re-runs the fetch; on success the requirement list
replaces the message. There is no automatic retry — retry happens only via the
button or a fresh expand/search transition. `courts-browser.test.tsx` pins the
failed-then-retry path.

## Clause search filter recovery

On `/search`, a query combined with any facet can return zero clauses. The
zero-result `EmptyState` now pairs with a recovery row (`role="group"`,
`aria-label="Recover clauses by removing a filter"`) that renders one pill chip
per active filter — `Show all jurisdictions`, `Show all legal force`, `Show all
clause kinds`, `Show all instrument types`, in that order — whenever at least one
facet is active. Because clause search runs through the rate-limited
`/api/search/clauses` endpoint rather than a full local dataset, the chips carry
no recovered counts (the register, timeline and courts chips do, since their
data is in memory); each chip instead clears only its own filter through
`handleRecover` and re-runs the same submitted query, so the shareable URL drops
just that facet and the remaining filters stay applied; focus then moves to the
results count (`#clause-results`), which is rendered in both result states, so
the click never strands focus on the unmounted chip. A query-only zero result
shows no chips. `clause-search.test.tsx` pins the chip rendering, the
single-filter click clearing that facet while keeping the others, the URL
honesty after a click, and the absence of chips with no active filters.

## Rule finder zero-result recovery

On `/rule-finder`, an answers combination can match no reviewed rule. The zero
result now explains itself (`No reviewed rule in the register names your
answers yet.`) and, when broadening the answers would recover rules, offers
ranked recovery chips (`role="group"`, `aria-label="Recover rules by broadening
your answers"`): `Include every state and territory`, `Show rules for every
audience`, and `Broaden both your answers`. `suggestFinderRecoveries`
(`src/lib/rule-finder/questions.ts`) runs `findRules` for each candidate answer
set, keeps only chips that recover at least one rule, drops the combined chip
unless it beats every single-axis chip, and sorts by recovered count. Each chip
shows its count (`(2 more rules)`), and clicking it writes the candidate answers
through `encodeAnswers`, so the shareable URL stays honest about what it shows;
focus then moves to the results heading. When no broadening recovers anything,
the panel says so instead and points at `Start again`. `questions.test.ts` pins
the helper's ranking, the combined-chip rule and both empty cases;
`page.test.tsx` pins the chip rendering, the URL and focus after a click, and
the unrecoverable fallback.

## Following OPML export

`/following` lets readers carry their followed feeds away in one click.
`buildFollowsOpml(feeds, origin)` (`src/lib/feeds.ts`) renders OPML 2.0 from
the feeds derived from each followed jurisdiction and theme (a policy follow
has no feed). Every outline repeats the row label as its `text` and `title`,
sets `type="rss"`, and points `xmlUrl` at the absolute Atom feed path and
`htmlUrl` at the site page it belongs to (`/developments?jurisdiction=…` or
`/coverage?theme=…`, now carried on `FollowFeed.home` by `feedForFollow`).
All attributes go through `escapeXml`, and an empty follow set still yields a
valid `<opml version="2.0">` document with an empty body.

`FollowingFeeds` shows a `Download OPML` button only when two or more feeds
exist; clicking it downloads `policai-following.opml` as
`application/xml;charset=utf-8` through a Blob URL and revokes the object URL
after the click. `feeds.test.ts` pins the OPML structure, escaping and empty
document; `follow-control.test.tsx` pins the button visibility and the
download wiring.

## Superseded record banner

The `/policies/[id]` banner for a superseded or closed record renders as
`role="status"` (`src/app/policies/[id]/policy-detail-tabs.tsx`), so assistive
tech announces the record's terminal state on arrival. When the superseded
record's `supersededBy` resolves to a publicly visible successor, `page.tsx`
resolves it inside `getPolicies()` — the public projection, which already
strips `supersededBy` while the successor is withheld
([trust-model.md](./trust-model.md)) — and passes that record's `{ id, title }`
down; the banner then reads "This instrument has been superseded by
`<title>` and is retained for the historical record." with a direct link to
`/policies/<id>`, so readers reach the replacement without hunting through
Related Instruments. When `supersededBy` is absent or names nothing in the
public projection, the banner falls back to the plain historical-record
sentence and never names a non-public record. Both test files pin the linked
state, the plain fallback, the closed-record sentence and the no-banner state
for active records.

## Clause arrival highlight

Every clause row in the `/policies/[id]` Clauses tab reserves a 3px left
border track (`src/app/policies/[id]/policy-detail-tabs.tsx`), matching the
accent track on `/search` clause results that deep-link into the page. The
targeted clause — reached by a `#chunk-…` deep link, an outline click or a
hashchange — paints that track `--primary` (the current-selection accent in
[design-direction.md](./design-direction.md)), keeps the `--row-hover` tint
and rounds its corners; every other row keeps a transparent track, so moving
the target between clauses changes colour only and never reflows the list.
The accent is a shape cue as well as a colour cue, so the arrival reads
without relying on colour perception alone. The focus and scroll behaviour on
arrival is pinned above (reduced-motion-aware scrolling).

On arrival the targeted clause also flashes: `.clause-arrival-flash`
(`src/app/globals.css`) runs a 1.6s animation from a 20% `--primary`
`color-mix` wash back into the persistent row tint (no fill mode, so the
tint remains when the animation ends). The flash timer is replaced when a
`hashchange` retargets another anchor and cancelled on unmount, and
`prefers-reduced-motion: reduce` disables the animation outright — the static
accent then carries the arrival cue on its own.

`policy-detail-tabs.test.tsx` additionally pins the accent on the deep-linked
clause, the transparent track on the others, the accent moving with
hashchange, the flash appearing on arrival and moving with hashchange, and
the flash settling back into the persistent accent after its duration.

## Route error boundary

`src/app/error.tsx` catches unexpected render errors in every route segment and
renders a branded recovery page inside the root layout, replacing the default
error screen for client-side failures. It reuses the `not-found.tsx` idiom
(`page-eyebrow`, `page-title`, container and rule spacing), wraps the page in
`role="alert"` so the content swap is announced, and moves focus to the heading
on mount so keyboard users keep their place after the crashed subtree is
removed. Two recovery paths: a primary `Button` calling Next's stable `retry`
prop, which re-renders the failed segment — filters survive because the
URL-state browsers read them from the address bar — and an outline `Button`
linking back to the register. The thrown value is deliberately never rendered:
server errors arrive genericised with a `digest`, and client messages can leak
internals, so the page stays editorial. `src/app/error.test.tsx`
pins the alert region, both recovery paths, the retry call, the heading focus
and the no-leak rule.

Root-layout failures are rarer and escape the route boundary, so
`src/app/global-error.tsx` catches them and replaces the entire document: it
renders its own `<html>` and `<body>` because it does not receive the global
styles. That makes it self-contained — a `recoveryStyles` block restates the
design tokens it needs (`light-dark()` colours, the theme pins, and a
`pointer: coarse` touch-target bump), the `themeInitScript` from
`components/layout/theme-init` applies the saved `data-theme` before first
paint, and the React `<title>` replaces the metadata export that this file
cannot use. Recovery mirrors `error.tsx`: `role="alert"`, focus moved to the
heading on mount, a native `button` calling `retry` and an outline link back to
the register. `src/app/global-error.test.tsx` pins the alert region, both
recovery paths, the heading focus, the no-leak rule, and the theme-init script.
