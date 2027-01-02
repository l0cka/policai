# A2J design rules

Policai A2J follows the app direction in
[`docs/design-direction.md`](../../../docs/design-direction.md): a sidebar shell,
neutral surfaces, one green accent and Inter for every interface role. It shares
tokens with Policai, not code or data. Inter is self-hosted: `next/font/local` in
`app/layout.tsx` reads the Latin variable file from the
`@fontsource-variable/inter` package at build time and sets `--font-inter`, which
the shared `--font-sans` reads. Nothing is set in uppercase or tracked mono; weight
and size carry the hierarchy (600 titles, 500 labels, 400 text).

`app/globals.css` is the dashboard's only stylesheet. It imports the shared
tokens from `app/design-tokens.css` and declares A2J-only values after them:
`--sidebar-width`, `--topbar-height`, `--control-height`, the stream colours
`--s-*` and the sector category colours `--cat-*`. Stream colours are data
colours: they fill the dot on a row and on its filter, and the row also names
its stream in words, so colour is never the only cue.

## Shell

- **Sidebar.** From 1024px a fixed 15rem sidebar on `--chrome`
  (`aside[aria-label="Site"]`, `app/nav.tsx`) holds the wordmark, the site
  switcher, the Radar (Feed, This week, Deadlines) and Reference (Sector,
  Source health) groups, the status link and the theme toggle. Group names are
  plain labels; each page is a named item indented under its group. The content
  sits in `.panel` on `--background`, inset 0.5rem with a border and a 10px
  radius, as on Policai.
- **Site switcher.** Directly under the wordmark, and at the top of the phone
  menu, `nav[aria-label="Policai sites"]` holds three equal segments: Register
  (`https://policai.org`), A2J (`https://a2j.policai.org`) and Audit
  (`https://audit.policai.org`). The same switcher sits on all three sites. The
  track is `--border` (the nearest chrome-contrast token; `--muted` is almost
  the `--chrome` colour in light), 8px radius and 2px padding. Segments are
  30px tall with a 6px radius and weight 500, 44px on coarse pointers and in
  the phone menu. The current site carries `aria-current="true"` and the
  `--background` fill. It replaces the earlier "Policai register" link.
- **Top bar.** Below 1024px a 3rem sticky `.topbar` replaces the sidebar, with
  the wordmark and the status link.
- **Phone bar.** Below 1024px a bar fixed to the foot of the screen
  (`.phone-bar`, `nav[aria-label="Sections"]`), as on Policai, holds Feed, This
  week, Deadlines, Sector and the menu button. `--phone-bar` is its height with
  the home indicator's inset; the body, scroll padding and "Scroll to top" all
  clear it. The menu sheet opens upwards from the bar over a scrim. It stays
  mounted and carries `hidden` while closed, so the button's `aria-controls`
  always names an element. Escape, a tap on the scrim and tabbing out of the
  sheet close it; Escape returns focus to the button.
- **Phone text.** Below 720px `--type-small`, `--type-meta` and `--type-ui` step
  up to 13, 15 and 16px and page titles to 22px. Search fields and selects are at
  least 16px on coarse pointers, because iOS Safari zooms into smaller ones.
- **Page bar.** Every page opens with `.page-bar`: a 15px/600 `h1`, a muted
  count or a `dl.bar-stats` of inline counts, and the page's controls on the
  right. Each `.stat` keeps `dt` before `dd` in the markup and shows the number
  first with `flex-direction: row-reverse`. Longer context sits under the bar in
  `.page-intro`.
- **Status link.** `headerStatus()` in `lib/health-data.ts` returns the words
  beside the dot: "Sources reached" when every active source returned on its
  last run, "N of M sources not reached" when some failed, are overdue or have
  never run, "No active sources", and "Status unavailable" when the database
  cannot be read. When the last successful run is more than 36 hours old,
  "Last collected <date>" (Sydney date) replaces the others. The layout renders
  per request, so the server decides staleness. The dot is `--trust` when
  healthy, muted grey (`data-state="minor"`) when under a tenth of active
  sources were not reached (`SOURCE_WARNING_SHARE`), and `--caution`
  otherwise. The link's accessible name starts with the
  visible words. In the top bar below 640px a healthy or minor label is hidden; below
  360px only the dot shows.
- **Theme toggle.** Three copies, each a radiogroup with its own name:
  "Colour theme, header" in the sidebar, "Colour theme, menu" in the menu sheet
  and "Colour theme" in the footer.
- **Links to Policai.** `policai.org` links, the switcher included, open in
  the same tab. Only GitHub opens a new tab.
- **Footer.** Inside the panel, a one-to-two grid from 1024px, with 6rem of
  bottom padding so the fixed "Scroll to top" button (`app/back-to-top.tsx`,
  shown after 300px of scroll) never covers a link. Below 1024px it lists every
  page. From 1024px it keeps the about text, the data date and only the links
  the sidebar lacks (Methodology and GitHub): groups marked `inSidebar` in
  `app/layout.tsx` and the footer theme toggle are hidden.
- **Scroll to top.** The fixed button in `app/back-to-top.tsx` appears after
  300px of scroll. Activating it focuses `#main-content` (`tabIndex={-1}` on
  `<main>` in `app/layout.tsx`) with `preventScroll: true` before scrolling to
  the top, so keyboard and screen-reader focus stays on the page when the
  button unmounts; the scroll is `auto` under `prefers-reduced-motion: reduce`
  and `smooth` otherwise. The button carries `data-print-hidden`, which the
  `@media print` block hides with the other chrome. `test/back-to-top.test.mjs`
  pins all of it.
- **Route errors.** `app/error.tsx` catches unexpected render errors in every
  segment and renders a branded recovery screen inside the shell, replacing the
  framework default. It reuses the page-bar idiom, wraps the bar and intro in
  `role="alert"` so the swap is announced, and moves focus to the heading on
  mount. Two recovery paths: a `Try again` button calling Next's `reset` prop,
  which re-renders the failed segment (search and filters survive because they
  live in the address bar), and a `Return to the feed` link. The thrown value is
  deliberately never rendered: server errors arrive genericised with a digest
  and client messages can leak internals. `test/error-boundary.test.mjs` pins
  the alert region, both recovery paths, the heading focus and the no-leak rule.
- **Titles and canonicals.** Titles read "Page · Policai A2J". The site answers
  on a2j.policai.org and on probono.policai.org from before the rename, so each
  page sets a canonical; `alternates.canonical: './'` resolves against
  `metadataBase` and the current path, so every page names itself rather than
  the home page. The favicon is `app/favicon.ico`, Policai's own mark.
- **Share image and map labels.** `app/opengraph-image.tsx` (and
  `twitter-image.tsx`, which re-exports it) and the label colours in
  `addOverlays()` in `app/sector-map-view.tsx` cannot read CSS variables. They
  hard-code the `--chrome`, `--foreground`, `--muted-foreground`, `--trust` and
  `--primary` values from `design/tokens.css`; change them with the tokens.

## Rows

- **Signals.** `app/signal-row.tsx` renders one row on the feed and on
  `/this-week`, in Policai's shared row order: stream dot, title (to the
  source, new tab), summary, stream, source and date. The summary is the blurb,
  or the opportunity reason on an opportunity. `.rows` is a size container.
  When it is at least 52rem wide the row is one 44px line with fixed columns
  (`0.5rem minmax(0, 5fr) minmax(0, 4fr) 6.5rem 9rem 6rem`); the summary,
  stream and source are muted text and truncate, and exception labels sit under
  the title so they never squeeze it out. Narrower (tablets and the feed beside
  the 1280px rail) it is two lines: the full title with the
  date on the right, then the source and one truncated line of summary with
  the stream on the right. Below 720px the title, labels and two lines of summary
  run the full width, then one line of stream, date and source, and the title's
  link covers the whole row. The stream is always written out, since the dot is
  colour only; an unknown stream reads "Unclassified".
- **Exception labels.** A row carries a label only when it differs from the
  list it sits in. "Opportunity" (caution, 500) follows the title of an open
  opportunity on the unfiltered feed; with the opportunities filter on, and in
  the opportunities section of `/this-week`, every row is one, so none is
  labelled (`markOpportunity`).
- **Feed.** The radar is GET forms and links only: search, stream, opportunity
  and screened-out filters, and pagination work without JavaScript. The page
  bar carries the search; the filter strip sits under it. Results come before
  the rail in the markup, so the visual order and the keyboard order match;
  from 1280px the rail is a 20rem column on the right. The signal network is a
  native disclosure under the list on the unfiltered feed only.
- **Phone deadline strip.** Below 1024px the rail sits under the list, so the
  unfiltered feed opens with one tinted line above the page bar when a closing
  date falls within 14 days (`dueSoon()` in `lib/due-soon.ts`, day-precision
  dates from today to today plus 14): the count, then the soonest date, its
  countdown and title, linking to `/deadlines`. With no such date, and on
  filtered or paginated views, there is no strip. The feed fetches every
  closing card once and gives the rail the first five.
- **Deadlines.** Closing dates group by week (Monday to Sunday) under the
  eight-week strip; each strip bar jumps to its week, the week section takes
  keyboard focus on arrival (`tabIndex={-1}` on every `#week-<date>` anchor),
  and week headings clear the sticky top bar. The closing list is a
  client-side layer (`app/closing-soon.tsx`) over the server-rendered rows:
  a keyword search over title, kind and also-reported-by sources, a closing
  window (all, 14 or 30 days) and a `Showing`-style `N of M` count in an
  `aria-live="polite"` region, with one-click clearing when a filter is
  active and a no-matches state. Without JavaScript the full list renders.
  The sector calendar and recently closed lists use the same row grammar
  without urgency colour, and keep the precision the source gave ("Sep 2026",
  never an invented day).
- **Sector.** The reference is file-backed and renders without Postgres in a
  local checkout; production still fails loudly if a configured database cannot
  be queried. The directory is two-line rows that open in place, and its search
  (`?q=`), jurisdiction (`?j=`), kind (`?tier=`) and radar-only (`?monitored=1`)
  filters own validated URL state (`lib/sector-directory-url.ts`): a filtered
  directory is shareable and survives reload and Back/Forward, invalid parameter
  values fall back to the unfiltered default, defaults stay out of the URL,
  unrelated parameters are preserved, and the `Showing N of M` count sits in an
  `aria-live="polite"` region. The search box keeps a local draft while typing,
  so multi-word queries and trailing spaces are not swallowed by the trimmed URL
  read; filtering itself uses the trimmed, deferred value.
- **Diagram and map.** The diagram scrolls inside its own frame rather than
  shrinking, so its labels stay readable and the page never scrolls sideways.
  Its type sizes are viewBox units against a 1440-unit width, and the SVG keeps
  a 1320px floor.
  MapLibre's canvas takes keyboard focus for panning, so the frame shows the
  focus ring. The attribution strip uses the theme surface so its links keep
  their contrast in dark mode. Signal-network ribbon width is data (the signal
  count on a shared scale), so it scales with the drawing; the residual source
  node is dashed because it aggregates many sources.

## Controls

- **Size.** Controls are 32 to 36px (`--control-height`) and grow to
  `--touch-target` (44px) on coarse pointers.
- **Search inputs.** The feed, sector directory and deadlines closing inputs
  share one rule for border, `--radius-control`, background and minimum
  height. Each input's own rule sets only its size and padding. Focus changes
  the border colour, and keyboard focus adds the shared outline; the `:focus`
  rule sets no outline. No input draws a `box-shadow` ring.
- **Search shortcuts.** Pressing `/` outside an editable element focuses the
  feed, sector or deadlines search input without typing the slash; the
  listener ignores modified keys, in-progress composition, editable targets
  and open dialogs. The sector search and the deadlines closing search both
  clear with Escape or their labelled clear button and return focus to the
  input. These are progressive layers on the JavaScript-free form, directory
  and deadline list.
- **Selected state.** The selected sector tab, the pressed relationship chip
  and the checked theme option use `--selected-bg`, `--selected-fg` and
  `--selected-border`. A selected filter or navigation item uses a neutral
  8% foreground fill. Status colours are for statuses.
  The provider category chips keep a tinted fill, because a solid fill would
  hide the Legal Aid dot.
- **Theme toggle keys.** Arrow keys move to the next or previous option and
  wrap. Home and End move to the first and last option. Selection follows
  focus.
- **Sector category colours.** The five `--cat-*` tokens in `globals.css` are
  the only source. The legend dots use them in CSS. `categoryMatch()` in
  `app/sector-map-view.tsx` resolves them through a probe element each time
  the map style loads, so the markers follow the theme. The probe sets
  `transition: none`: under `prefers-reduced-motion` every element has a
  0.01ms transition, and a reused probe would otherwise return the previous
  colour. Community Legal Centres use `--caution`, which meets AA on the
  light page. On touch screens small map chips keep their look and an
  invisible extension brings the hit area to 44px.
- **Missing map images.** The OpenFreeMap styles name icons their sprite does
  not hold. `setMissingStyleImageResolver` gives each a transparent 1px image,
  so MapLibre logs no warning. A `styleimagemissing` listener cannot do this:
  MapLibre 6 warns right after it fires the event.

## Theme init

`app/theme-init.ts` is a plain module that holds the theme storage key and the
static init script, a developer-authored string with no interpolated input. The
root layout renders it in `<head>`, so a stored light or dark choice applies
before first paint and the page never flashes the system theme. Every colour is
declared once with `light-dark()`; a stored choice sets `data-theme` on `<html>`,
which pins `color-scheme`, and with no choice the system preference applies. `app/theme-toggle.tsx` reads
the key from it. A server module imports only components from a `'use client'`
module: any other value becomes a client reference, and one inside `<head>` can
fail hydration with React #418. `test/client-boundary.test.mjs` (in
`npm run test`) enforces this for `app/`, `lib/` and `middleware.ts`.

## Checks

The root and dashboard remain independent packages. From repository root:

```sh
npm ci
npm run check
cd apps/probono/dashboard
npm ci
npm run typecheck
npm run build
```

### Safe browser fixture

Do not copy production environment files or connect these fixtures to production.
The fixture script creates an **in-memory** PostgreSQL-compatible PGlite instance
using the existing schema and visibly synthetic records. It binds only
`127.0.0.1:8897`; the preview binds only `127.0.0.1:8896`. Check those ports are free
first. No Docker, system service, canonical data or application DB adapter changes
are required. Stop the fixture and preview after testing.

Install fixture-only packages in a scratch npm directory (not this repository):

```sh
mkdir -p "$TMPDIR/a2j-editorial-test"
npm install --prefix "$TMPDIR/a2j-editorial-test" --no-audit --no-fund \
  @electric-sql/pglite@0.5.8 @electric-sql/pglite-socket@0.2.11
```

From `apps/probono/dashboard`, run in separate terminals:

```sh
FIXTURE_DEPENDENCIES="$TMPDIR/a2j-editorial-test" node test/editorial-fixture.mjs
```

After `npm run build`, prepare only the generated standalone artifact:

```sh
cp -a public .next/standalone/
cp -a .next/static .next/standalone/.next/
DATABASE_URL=postgresql://postgres@127.0.0.1:8897/postgres \
  HOSTNAME=127.0.0.1 PORT=8896 node .next/standalone/server.js
```

With Chromium installed and the root development dependencies present:

```sh
mkdir -p "$TMPDIR/a2j-editorial-evidence"
EVIDENCE_DIR="$TMPDIR/a2j-editorial-evidence" node test/editorial-browser.mjs
```

`CHROMIUM_BIN` can override `/usr/bin/chromium`. `TEST_BASE_URL` can override the
preview URL but must use `127.0.0.1`. The suite expects the synthetic fixture, not
live records. It checks filters/search/source links, deadline and collection
states, the sector map/system switch, mobile menu focus, native disclosure,
light/dark/system theme and keyboard interaction. It saves screenshots and full
axe violations **and incomplete results**. PGlite proves rendering and ordinary
queries, not production PostgreSQL concurrency or correctness of live records.

### Deadline accuracy fixture

`FIXTURE_DEADLINES=1` adds synthetic deadline rows: one consultation reported by an
official page and a law-firm write-up, a non-primary secondary date, a
month-precision date and a legacy "Applications open" row. `FIXTURE_PORT`
overrides the fixture port (default `8897`). With the preview pointed at that
fixture, `node test/deadlines-browser.mjs` checks that the duplicates merge into one
card with "Also reported by 1", the secondary date sits under its card, the month
date and the opening appear only in the calendar, and the feed rail and
`/this-week` use the same list. The display rules live in `lib/deadline-model.ts`
and are unit-tested by `test/deadline-model.test.mjs`.

## Evidence and integration boundary

Executed evidence: `/home/l0cka/Reports/2026-09-22-a2j-editorial-index/` for the
editorial index, and `/home/l0cka/Reports/2026-12-03-policai-redesign/a2j/` for
the 2026-12 app shell. This document does not imply a deployment or
accessibility certification.

Base: `c53d782724372ad7c7647fc24574170fb56af7b2`, fetched `origin/main`.
Development worktree: `/home/l0cka/Work/Argus/src/policai-a2j-editorial-index`.
Branch: `feat/a2j-editorial-index-02`. No commit, push, deploy or restart authority.

The editorial release originally excluded the parked `/this-week` work. The
feature is now integrated in source, preserving the mobile focus-restoration
behaviour. Its content rules, test fixtures and verification commands are in
[`docs/this-week.md`](../../../docs/this-week.md). This does not imply publication
or deployment. The original dirty home checkout remains preserved. Production
runtimes are release clones under `/var/lib`, not that home checkout. A push to
a production-tracked branch may trigger the guarded two-lane deployment timer;
source publication and deployment each require separate approval.
