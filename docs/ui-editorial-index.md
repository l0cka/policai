# Editorial index (direction 02)

## Visual identity and layout contract

The visual identity is described in [design-direction.md](./design-direction.md): neutral surfaces, Inter, a sidebar shell and a lowercase Policai wordmark. `PolicaiLogo.tsx` embeds the companion-mark SVG paths using `currentColor` for both themes.

The register leads with search, multi-select filter disclosures and 25 two-line records per page, with a record preview beside the list from 1280px ([design-direction.md](./design-direction.md#register-home)) (`REGISTER_PAGE_SIZE` in `src/lib/policy-register.ts`). Below 1280px the overview rail drops under the pager, so the jurisdiction shortcuts render as toggle buttons directly under the search box, and the rail's duplicate copy is hidden. They sit above the filter disclosures and the removable chips so the row does not shift when a reader toggles one. Below 768px the row scrolls horizontally; from 768px it wraps, because a mouse wheel cannot scroll a row with a hidden scrollbar. From 1280px the rail shows them and the row is hidden, so exactly one copy is visible at any width. The theme links stay in the rail at every width. Jurisdiction shortcuts, removable filter chips, combined filters, sorting, table/list modes, pagination, full-record navigation and official-source links remain available. Search and sort/filter changes return to the first page without remounting focused table headers. Ctrl/Cmd+K focuses search. Escape closes a filter or navigation disclosure and restores focus. Theme radios support arrow keys, Home/End and one tab stop.

`src/app/page.tsx` reads records through the public data-service projection (`getPolicies()`), preserving verification, withholding, and public-only filtering. Automated developments remain a separate destination, explicitly distinguished from register records, and the sidebar's recent developments come only from the server-filtered verified subset. The shell, theme and typography apply across the register, detail, developments, courts, analysis, coverage, and methodology views.

## Browser verification

Run the editorial Playwright suite against a local loopback production build (never against live production):

```sh
npm run build
npm run start -- --hostname 127.0.0.1 --port 8894
# In a second terminal:
POLICAI_VERIFY_URL=http://127.0.0.1:8894 \
POLICAI_EVIDENCE_DIR="$TMPDIR/policai-editorial-evidence" \
node scripts/verify-editorial.mjs
```

Set `AXE_CORE_PATH` to a local `axe.min.js` copy to include WCAG 2 A/AA checks. The script rejects non-loopback hosts and checks public totals, verified-only records, search/filter/sort/pagination keyboard behaviour, responsive layouts (320px through 1440px), and light/dark theme persistence.
