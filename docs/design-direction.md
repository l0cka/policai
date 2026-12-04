# Design direction

Policai is an app shell around a register. Since the 2026-12 redesign every site uses a neutral grey palette with one green accent, Inter for every interface role, a left sidebar for navigation, and a content panel that sits on the chrome. Dark and light are equal themes. This replaced the editorial-index identity (warm paper, Georgia titles, mono small-caps labels) that the 2026-10-16 review (`~/Reports/2026-10-16-policai-design-review/`) had confirmed; Daniel chose the app direction on 2026-12-03 from three prototypes.

All three sites (root Policai, Policai A2J in `apps/probono/dashboard`, Policai Audit in `apps/audit`) read the palette, font roles and heading sizes from `design/tokens.css` (see [ui-reference.md](./ui-reference.md#shared-design-tokens)).

## Principles

- **A tool first.** Pages people scan (register, developments, courts) are dense: 13 to 15px interface type, 36px navigation rows, hairline borders, no decorative rules.
- **One typeface.** Inter carries titles, interface text and metadata. Weight and size make the hierarchy: 600 for titles, 500 for labels, 400 for text. Labels are sentence case; nothing is set in uppercase or tracked-out mono.
- **Long-form keeps a reading face.** The body of an analysis piece uses `--font-reading` (Georgia) at a 66-character measure. Its headings and chrome use Inter.
- **Neutral surfaces, one accent.** `--chrome` is the sidebar and page ground, `--background` the content panel, `--card` a raised surface. Green (`--primary`) marks the primary action, links and the current selection. Status colours stay for status and jurisdiction colours for jurisdictions.
- **Images support the text.** A lead image never pushes the first paragraph below the fold at 1440 x 900 or 390 x 844.

## Shell

From 1024px a fixed 15rem sidebar (`Header.tsx`, `aside[aria-label="Site"]`) opens with the wordmark and the site switcher, then names every page under three plain group labels: Register (Records with the public record count, Timeline, Coverage map, Rule finder, Clause search, Following), Updates (This week, Developments) and Collections (Legislation, Courts, Analysis). Group labels are not links, so each page has exactly one entry and the current page carries `aria-current="page"`; a page inside a listed route (a record under Records, an article under Analysis, Refusing sites and Reuse terms under Source status) marks its parent with `aria-current="true"`. At the bottom sit Source status and Methodology, then the theme toggle. The Source status entry shows a dot in the collection tone and adds its label only when the tone is caution ([ui-reference.md](./ui-reference.md#header-client-boundary-and-theme-init)). Option C on the 2026-12-04 canvas (`~/Reports/2026-12-04-policai-ui-review/mockups/Main.dc.html`) is the reference.

The site switcher (`SiteSwitcher.tsx`) is identical on Policai, Policai A2J and Policai Audit: a `nav` with `aria-label="Policai sites"` directly under the wordmark, three equal segments labelled Register, A2J and Audit linking to `https://policai.org`, `https://a2j.policai.org` and `https://audit.policai.org`. The track is `var(--border)` (`bg-border`), because `--muted` is nearly the same grey as `--chrome` in light mode and the track would vanish; radius 8px (`rounded-lg`), padding 2px. Segments are 30px tall (44px on coarse pointers), radius 6px (`rounded-md`), weight 500; the current site has `aria-current="true"` and the `--background` fill. The switcher also opens the phone menu. It replaced the outbound A2J link that used to sit in the sidebar.

From 1024px the footer keeps the legal text and only the links the sidebar lacks (RSS, Refusing sites, Reuse terms, API, GitHub, Feedback) and drops its own theme toggle; this holds on all three sites. Below 1024px the footer lists every page. The content panel is inset by 0.5rem with a border and a 10px radius. Below 1024px the sidebar is replaced by a 3.5rem sticky bar (`[data-site-header]`) with a menu button, and `SectionNav` shows the pages of the current group as a tab strip, with the same names as the sidebar (About pages form their own group: Methodology, Source status, Refusing sites, Reuse terms). `src/lib/site-nav.ts` is the single source for the sidebar, the menu, the tab strip and the footer.

## Constraints

- No runtime external font fetches and no external images. Inter is self-hosted: `next/font/local` in `src/app/layout.tsx` reads the Latin variable file from the `@fontsource-variable/inter` package at build time. Images follow [editorial-policy.md](./editorial-policy.md#images).
- Values all three apps share go in `design/tokens.css`, then `node scripts/sync-design-tokens.mjs`. A value only one app needs stays in that app's `globals.css`.
- Light and dark must both pass: AA contrast, no horizontal scroll at 390 px, long titles wrap.

## Register home

The page opens with a sticky bar: the title, the result count, search, sort and the list or table toggle. A second row holds the four filter disclosures and the active filter chips. Below it the list is single-line 44px rows: status dot, title with the first agency in muted text, type and jurisdiction chips, key date and an icon link to the official source. Under 768px a row is two lines and the chips move under the title. The status dot carries the status as its accessible name; proposed and not-yet-in-effect records use a dashed ring, so status does not rest on hue alone.

From 1280px the right column is flush to the list with a hairline between them. With nothing selected it shows the latest analysis piece, upcoming deadlines, coming-up dates, the six themes with the most records (each with its count) and a link to the coverage map. Clicking a row, or its Preview button (visible on keyboard focus), swaps that column for the record preview (`policy-preview.tsx`): summary, every recorded date, jurisdiction, type, agency, themes and source state, with links to the record and the official source. Preview state is local, not part of the URL. A row whose record is past its review interval shows "Review due" beside the title ([trust-model.md](./trust-model.md)); verified rows carry no label. In table view the list takes the full width and the overview sits under it. Below 1280px there is no preview and the overview sits under the list. Below 1024px a deadline line sits above the list when a deadline falls within 14 days (option A on the 2026-12-04 phone canvas): the count and the soonest date, linking to This week ([this-week.md](./this-week.md#policai)).

The register home has no analysis carousel; one link to the latest piece replaced it on 2026-12-03.

## Record page

`/policies/[id]` has a sticky breadcrumb bar, a reading column (title, summary, actions, tabs, related sections) and, from 1280px, a flush properties column ("At a glance") in place of the earlier card.

## Other pages

Every other page opens with `PageIntro` (`src/components/layout/PageIntro.tsx`): a slim bar with a 15px title, muted inline counts from `MetricStrip`, actions on the right, a one-paragraph description and a hairline. `FilterBar` is a strip of 32px controls with the result count on the right. Group headers are tinted 36px rows. This week, Developments, Timeline, Courts and Legislation share one row, `ListRow` (`src/components/list-row.tsx`), built from options A and B on the 2026-12-04 rows canvas. From 1280px it is one 44px line in fixed columns: status dot, title, summary in muted text, kind, jurisdiction and the short date. From 768px to 1279px it is two lines (at 1024px the sidebar leaves too little width for a readable title on one line), with the summary under the title and kind over jurisdiction in one column. Below 768px the title wraps on the first line beside the date, and the second line carries kind, jurisdiction and as much of the summary as fits; the summary is hidden when fewer than 9rem remain (a container query on its cell). The title's link or button covers the whole row; secondary links (Source, In register) sit above it so they stay clickable. A row's action is a link, an external link, a button (Timeline opens its dialog) or a disclosure (Courts opens its panel inside the row). From 1280px an external title carries an arrow and a disclosure a chevron; below that the icons are dropped, because Chromium may wrap an inline icon onto a line of its own. Each page fills the columns as follows: This week puts Analysis, Development or the instrument type in kind; Developments puts the source name before the summary and the stream in kind; Timeline puts the event type in kind and colours the dot to match its legend; Courts puts the court in the summary and the instrument label in kind, with the date type as the date's tooltip; Legislation puts the stage and its note in the summary, chamber progress, instrument type or stage in kind, and a Source link at the end of the summary. Report pages (status, refusals, reuse, methodology) use `PageSection`.

Rows mark the exception, not the rule. `ListRow` takes a required `review` value, so every caller decides it: `reviewLabel()` turns a verification status into nothing for verified, "Review due" for stale and "Needs review" otherwise, and Developments passes "Awaiting review" for a collector radar lead. The label sits beside the title in caution text. A status pill appears on Courts only when an instrument is not plainly active (proposed, amended, repealed or not yet in effect), and This week marks a deadline within 14 days with its countdown and a month or year date with "Exact day not recorded". An item that is not verified is always labelled ([trust-model.md](./trust-model.md)). Chips are pills (`rounded-full`) for status, category and count alike. A jurisdiction is written as its name with no coloured dot inside a chip or column; the leading dot on a row carries status (a dashed ring for proposed, not yet in effect or a radar lead) or, on the Timeline, event type, and names it for screen readers. The Timeline legend lists every event type present in the data, and a milestone is a ring so it does not read as "Introduced". Rows use the short date ("5 Nov 2026"); prose uses the long form; neither shows an ISO date or a leading-zero day. `CourtsAnalysis` is a server component so the file-backed article helpers stay off the client.

## Policai Audit and Policai A2J

Audit's marketing pages (`/`, `/demo`, `/pack`, `/login`) keep their structure in the shared type and palette under `apps/audit/src/app/(site)`. Its workspace pages under `(workspace)` use the same sidebar shell as the root site (`WorkspaceNav.tsx`), a page bar (`PageBar.tsx`) and dense tracker rows with the detail drawer as a properties column. A2J uses the same shell around the radar feed.

## Share image and icon

`src/app/opengraph-image.tsx` and `src/app/icon.svg` cannot read CSS variables. They hard-code the dark `--chrome`, `--foreground` and `--primary` values; change them with the tokens.

## Review method

Playwright at 1440 x 900 and 390 x 844, light and dark, through the project `verify` skill (`.claude/skills/verify`) against a loopback production build. Console errors, failed requests and horizontal overflow fail a snapshot.
