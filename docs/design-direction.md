# Design direction

The register, policy pages, feeds, and `/analysis` share the editorial-index identity described in [ui-editorial-index.md](./ui-editorial-index.md): warm paper, forest ink, Georgia for titles, Arial for the interface, mono small caps for metadata, rules instead of shadows. The 2026-10-16 review (`~/Reports/2026-10-16-policai-design-review/`) confirmed that identity and identified reading-surface improvements for `/analysis` and policy pages, which were completed in the visual overhaul (PR #828, `ff064519`).

## Principles

- **A publication first, a dashboard second.** Pages people read for minutes (analysis pieces, policy summaries) get reading typography. Pages people scan (register, developments) keep the dense interface type.
- **One voice per role.** Georgia carries titles and section heads. Arial carries interface and short text. Long-form body text is the one place the roles may change, and only for written pieces.
- **Quiet chrome on reading pages.** Collection status, pills and repeated labels belong to the data surfaces. A written piece shows its type once, its title, its byline and its text.
- **Calm colour.** Forest, paper and ink carry the identity. A second hue (the lavender "Analysis" pill borrows `--status-amended`) needs a reason, and status colours stay for status.
- **Images support the text.** A lead image never pushes the first paragraph below the fold at 1440 x 900 or 390 x 844.

## Shipped visual overhaul (PR #828)

The four reading-surface items from the 2026-10-16 review are live on `main`:

1. **Article reading typography:** serif body, 66-character measure, Georgia section heads, and `.article-title` applied (`src/app/globals.css`, `src/app/analysis/[slug]/page.tsx`).
2. **Article header:** single type label, capped lead image, and quiet header chrome.
3. **Analysis index responsive layout:** full-width thumbnails on phones and clear text/image separation on desktop.
4. **Policy page summary:** structured, wider reading column.

## Constraints

- System fonts only, no web fonts and no external images. Images follow [editorial-policy.md](./editorial-policy.md#images).
- Token changes go in `design/tokens.css`, then `node scripts/sync-design-tokens.mjs`. Policai, Policai A2J (`apps/probono/dashboard`), and Policai Audit (`apps/audit`) all import synced copies of those tokens, so a token that only one app needs stays in that app's `globals.css`.
- Light and dark must both pass: AA contrast, no horizontal scroll at 390 px, long titles wrap.

## Review method

Playwright at 1440 x 900 and 390 x 844, light and dark, full-page and above-the-fold shots, console and response errors recorded. Replay with `scripts/verify-editorial.mjs` against a loopback production build.
