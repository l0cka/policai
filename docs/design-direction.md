# Design direction

Policai is an app shell around a register. Since the 2026-12 redesign the root site (`policai.org`) uses a neutral grey palette with one green accent, Inter for every interface role, a left sidebar for navigation, and a content panel that sits on the chrome. Dark and light are equal themes. This replaced the editorial-index identity (warm paper, Georgia titles, mono small-caps labels) that the 2026-10-16 review (`~/Reports/2026-10-16-policai-design-review/`) had confirmed; Daniel chose the app direction on 2026-12-03 from three prototypes.

Policai A2J and Policai Audit keep the editorial identity. They read the shared values in `design/tokens.css`; root Policai overrides colour, font roles and heading sizes in the `:root` block of `src/app/globals.css` (see [ui-reference.md](./ui-reference.md#shared-design-tokens)).

## Principles

- **A tool first.** Pages people scan (register, developments, courts) are dense: 13 to 15px interface type, 36px navigation rows, hairline borders, no decorative rules.
- **One typeface.** Inter carries titles, interface text and metadata. Weight and size make the hierarchy: 600 for titles, 500 for labels, 400 for text. Labels are sentence case; nothing is set in uppercase or tracked-out mono.
- **Long-form keeps a reading face.** The body of an analysis piece uses `--font-reading` (Georgia) at a 66-character measure. Its headings and chrome use Inter.
- **Neutral surfaces, one accent.** `--chrome` is the sidebar and page ground, `--background` the content panel, `--card` a raised surface. Green (`--primary`) marks the primary action, links and the current selection. Status colours stay for status and jurisdiction colours for jurisdictions.
- **Images support the text.** A lead image never pushes the first paragraph below the fold at 1440 x 900 or 390 x 844.

## Shell

From 1024px a fixed 15rem sidebar (`Header.tsx`, `aside[aria-label="Site"]`) lists each section with its other views under it, then About, A2J, source status and the theme toggle. The content panel is inset by 0.5rem with a border and a 10px radius. Below 1024px the sidebar is replaced by a 3.5rem sticky bar (`[data-site-header]`) with a menu button, and `SectionNav` shows the current section's views as a tab strip. `src/lib/site-nav.ts` is the single source for both.

## Constraints

- No runtime external font fetches and no external images. Inter is self-hosted: `next/font/local` in `src/app/layout.tsx` reads the Latin variable file from the `@fontsource-variable/inter` package at build time. Images follow [editorial-policy.md](./editorial-policy.md#images).
- Values all three apps share go in `design/tokens.css`, then `node scripts/sync-design-tokens.mjs`. A value only one app needs stays in that app's `globals.css`.
- Light and dark must both pass: AA contrast, no horizontal scroll at 390 px, long titles wrap.

## Register home

The register list is two-line rows: title, then jurisdiction, type, source state and the official-source link, with status and key date on the right. The summary is not in the row. From 1280px a row's Preview button opens the record in the right column (`policy-preview.tsx`): summary, every recorded date, jurisdiction, type, agency, themes and source state, with links to the record and the official source. The preview replaces the overview rail (jurisdictions, themes, deadlines, coming up) until it is closed. It is local state, not part of the URL, and below 1280px the button is not rendered visible, so the title link is the only way into a record there. The analysis carousel above the list is a compact strip with a thumbnail.

## Share image and icon

`src/app/opengraph-image.tsx` and `src/app/icon.svg` cannot read CSS variables. They hard-code the dark `--chrome`, `--foreground` and `--primary` values; change them with the tokens.

## Review method

Playwright at 1440 x 900 and 390 x 844, light and dark, through the project `verify` skill (`.claude/skills/verify`) against a loopback production build. Console errors, failed requests and horizontal overflow fail a snapshot.
