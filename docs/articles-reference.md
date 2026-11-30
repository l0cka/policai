# Articles, Figures, and Images Reference

This reference holds the technical specification for written analysis pieces in
`data/articles/<slug>.md`, fenced `figure` blocks, register charts, and
Creative Commons lead images. For editorial voice, formats, citations, and
review rules see [editorial-policy.md](./editorial-policy.md); for the trust
tier see [trust-model.md](./trust-model.md).

## Articles

Pieces are Markdown files with YAML frontmatter, parsed by `parseArticle` in
`src/lib/articles.ts` into `Article` (`src/types/index.ts`), a union on
`status`. Frontmatter goes through `parseFrontmatter` (`src/lib/frontmatter.ts`),
which accepts YAML only: any other fence language, such as `---js` or
`---json`, is a parse error and is never evaluated. Every gray-matter call
uses it. The rules for voice, formats and citations are in
[editorial-policy.md](./editorial-policy.md). The tier is described in
[trust-model.md](./trust-model.md).

- **Frontmatter:** `type` (`weekly_briefing | instrument_note | explainer`),
  `title`, `summary`, `status` (`draft | published | withdrawn`),
  `publishedAt`, `updatedAt`, `cites` (policy ids), `sources` (https URLs on
  official hosts) and `corrections` (`{ date, text }`). A withdrawn piece also
  needs `withdrawnAt` and `withdrawnReason`. Dates are `YYYY-MM-DD`. Any other
  key is an error.
- **Rendered from code:** the "Analysis" tier label, the "Policai" byline,
  the AI disclosure and the not-legal-advice notice (`ARTICLE_*` in
  `articles.ts`, verbatim from the editorial policy). Pieces do not carry
  them, so a published piece cannot lack them.
- **Reads:** `getArticles` (published only, filterable by `type` or
  `citing`) and `getArticleBySlug` (published or withdrawn) in
  `data-service.ts`. Drafts are never served. Each citation is classified
  against the public policy read: `current`, `review_due` or `not_public`.
  Anything other than `current` shows the "Source under review" banner. A
  `not_public` record is shown without its title or link.
  `POLICAI_ARTICLES_DIR` points reads at another directory, for previews
  with fixtures (`src/test/fixtures/articles/`).
- **Body links:** a link is on-site only when it starts with `/` or `#`, or
  is absolute, and resolves to `https://policai.org`. Protocol-relative
  (`//host/...`) and backslash (`/\host/...`) forms resolve to another host,
  so they count as external and must be listed in `sources`.

`npm run validate:data` (`validateArticles`) enforces these rules:

| Rule | Result |
| --- | --- |
| Frontmatter fails to parse, or a published piece has no `cites` | error |
| Withdrawn piece without `withdrawnAt` or `withdrawnReason` | error |
| Body link to `/policies/<id>` not in `cites`, or external link not in `sources` | error |
| Citation to a missing or trashed record | error |
| Added citation to a withheld, unverified or review-due record | error |
| Existing citation to a record that is now withheld, unverified or review-due | warning, banner shows |
| Published or withdrawn piece deleted, returned to draft, re-dated, or a withdrawn piece republished | error |
| An earlier correction changed or removed (corrections are append-only) | error |

Citations are checked one by one (`articleCitationReport` in
`validate-data.ts`), not per piece (PM, 2026-10-16). A citation is added when
the piece's `cites` on the base revision lacks it. Every citation of a new
piece, or of a piece that was a draft on the base, is added. An existing
citation never blocks an edit, so a correction or update can always be
appended to a piece whose source went under review. The base revision is
`GITHUB_BASE_SHA` when set (CI passes the PR base), otherwise the merge-base
of `HEAD` and `origin/main`. When `GITHUB_BASE_SHA` is set but cannot be
read, `validate:data` fails, so the transition rules never pass silently. When
it is unset and no merge-base can be read, every piece counts as new.

## Article figures

A piece may carry figures as fenced `figure` blocks in its body, written as
YAML. `parseArticleBody` in `src/lib/article-figures.ts` (called by
`parseArticle`) splits the body into prose and figure blocks
(`Article.blocks`), numbers figures per piece in document order and parses
each into `ArticleFigure`, a union on `kind`. Only a fence at column 0 that
opens with exactly ```` ```figure ```` is a figure. One inside another code
fence is example text. One that is indented, or inside a list or blockquote,
is a validation error, because Markdown would render it as a code block.
Reference-style link definitions are copied to every prose block, because
each block renders on its own.

Figure YAML and frontmatter are parsed by `parseYaml` in
`src/lib/frontmatter.ts` with the YAML core schema, so dates stay text and
must be real calendar dates: `2026-02-30` is an error, where the js-yaml
default schema would roll it to 2 March. A figure block is one YAML
document, so a `---` line inside it is an error instead of ending the block
early and dropping later fields. Matrix column names, matrix row headers
and timeline date-and-title pairs must not repeat, because they are React
keys.

| Field | Kinds | Rule |
| --- | --- | --- |
| `kind` | all | `timeline`, `matrix`, `flow` or `chart` |
| `title` | all | required, at most 100 characters; states the point |
| `alt` | all | required, at least 20 characters; rendered as the figure's description |
| `caption` | all | required |
| `cites` | timeline, matrix, flow | each id must also be in the piece's `cites`; a chart lists none |
| `sources` | all | each URL must also be in the piece's `sources` |
| `wide` | matrix, flow | breaks out to 880px at 1024px and wider |
| `asAt`, `entries` | timeline | data date; 2 to 7 entries of `date` (`YYYY-MM-DD`, `YYYY-MM` or `YYYY`), `title`, optional `detail`, in date order. An entry dated after `asAt` shows as not yet in effect |
| `columns`, `rows` | matrix | 2 to 5 columns; 2 to 9 rows, each a list with one cell per column. The first cell is the row header. A cell is text, `~` (rendered "Not stated") or `{ text, emphasis: true }`, at most one emphasis per row |
| `steps`, `branch` | flow | 3 to 6 steps counting the branch. A step is `text`, optional `role` (`step`, `decision`, `end`) and optional `label` on its incoming connector. One optional `branch: { from, label, steps }`, where `from` is the number of a decision step |
| `group`, `where`, `highlight` | chart | `group` is `jurisdiction`, `type` or `status`. `where` filters on those fields (one value or a list) and `effectiveDate: { from, to }`. `highlight` is one value of the group |

Citations: because figure `cites` must be in the frontmatter `cites`, the
added-citation rule, the warnings and the "Source under review" banner apply
to them unchanged. The source line links each cited record by its title (a
record that is not public shows as "Register record under review") and each
source by its host name.

Charts count the public register when the page renders (`registerChart`,
over the same public projection as `/data/policies.json`), so withheld,
unverified and trashed records are never counted. A chart cites the register
as a whole, not the records it counts: a review-due record in the count
raises no error and no banner (PM, 2026-10-17). Its source line reads
"Policai register, N public records, as at <date>", where the date is the
date the page was generated, as a calendar date in Australia/Sydney (Daniel,
2026-10-17, #293). `readPublicArticles` takes it from the same `now` that
builds the public projection it counts, so the date is when the count was
taken and reveals nothing about hidden records. The server render formats
the date, so a reader's timezone cannot change it.

`/analysis/[slug]` prerenders every published piece at build
(`generateStaticParams` over `getArticles()`, `revalidate` 3600), so the
count and its date come from the deploy that built the page (Dan,
2026-10-26, #560). The count stays true for that date because the data
only changes through commits, and every commit redeploys. On Workers a
per-request render cost 440 to 655 ms of CPU. A test in
`src/app/analysis/article-figures.test.tsx` fails if the route exports
`dynamic` again or `generateStaticParams()` drops the
`figure-kinds-published` fixture.

`validateArticles` (`registerChartErrors`) fails a published chart whose
query matches no public record, gives fewer than 3 or more than 10 bars, or
highlights a value with no records. The prose must not
restate a chart's numbers, since they change as the register changes.

`src/components/article-figures.tsx` renders figures as server HTML and CSS
only, with no SVG, canvas, images or client script. Their styles are the
`.figure` rules in `src/app/globals.css` and use design tokens only. Fixtures
for every kind and every validation rule are in `src/test/fixtures/articles/`
(`figure-*.md`, `invalid-figure-*.md`).

## Article images

A piece may carry an `image` object in its frontmatter. It is parsed by
`parseArticle` into `ArticleImage` (`src/types/index.ts`). Fields: `src`
(`/images/articles/<slug>/<file>`, jpg, png or webp), `alt`, `width`,
`height`, `title`, `creator`, `sourceUrl` (https), `licence`, `licenceUrl`,
`licenceCheckedAt` (date, not after today in Australia/Sydney) and the
optional `creatorUrl` (https) and `modifications` (for example `cropped`).

The licence is a table lookup (`ARTICLE_LICENCE_RULES` in
`src/lib/article-licences.ts`). `licenceUrl` must equal the canonical URL for
the `licence` id. NC, ND and every other id are rejected, as is a version
Creative Commons never published (for example `CC-BY-9.9`).

| `licence` | `licenceUrl` | Attribution wording |
| --- | --- | --- |
| `CC0-1.0` | `https://creativecommons.org/publicdomain/zero/1.0/` | dedicated to the public domain under CC0 1.0 |
| `PDM-1.0` | `https://creativecommons.org/publicdomain/mark/1.0/` | marked with Public Domain Mark 1.0 |
| `CC-BY-<v>` | `https://creativecommons.org/licenses/by/<v>/` | licensed under CC BY `<v>` |
| `CC-BY-SA-<v>` | `https://creativecommons.org/licenses/by-sa/<v>/` | licensed under CC BY-SA `<v>` |
| `CC-BY-<p>-AU` | `https://creativecommons.org/licenses/by/<p>/au/` | licensed under CC BY `<p>` AU |
| `CC-BY-SA-<p>-AU` | `https://creativecommons.org/licenses/by-sa/<p>/au/` | licensed under CC BY-SA `<p>` AU |

`<v>` is 1.0, 2.0, 2.5, 3.0 or 4.0. `<p>` is an Australian port version:
2.0, 2.1, 2.5 or 3.0. Other jurisdiction ports are rejected until a piece
needs one; add it to `CC_PORTS` with the versions Creative Commons published.

Some image hosts use their own licences, not Creative Commons, so a CC label
on their images cannot be true. `DISALLOWED_IMAGE_HOSTS` (also in
`article-licences.ts`) lists them with the reason, and a `sourceUrl` or
`creatorUrl` on a listed host or any of its subdomains is an error whatever
the `licence`.

| Host | Reason |
| --- | --- |
| `unsplash.com` | The Unsplash Licence is not a Creative Commons licence. |
| `pexels.com` | The Pexels Licence is not a Creative Commons licence. |

`validateArticles` also checks the file in `public/` (`article-images.ts`):
it exists, is a readable image whose format matches its extension (a
`.jpg` file must hold JPEG data), matches the declared `width` and `height`
(after EXIF orientation), has a long edge of 2048 to 2560 px and is at most
1,200,000 bytes. A file under `public/images/articles/` that no article's
`image.src` uses is an orphan and an error. These checks apply to every
status and to untouched pieces. `sharp` is a devDependency for them (it is
already in the tree through `next`).

The lead image on `/analysis/[slug]` and the thumbnail on `/analysis` use
`next/image` with the declared size and `sizes`, so the page does not shift.
A TASL line under the lead image links the title (source page), creator and
licence, words the licence as the table above shows, and adds
"Modified: ..." when `modifications` is set. The image is the `og:image` and
`twitter:image`, and the Article JSON-LD `image` (`ImageObject` with
`license` and `creditText`). The JSON-LD names the creator only in
`creditText`, because a creator may be a person or an organisation.

`npm run add:article-image -- <url> <slug>` downloads the original over
https with the collector identity `User-Agent` (`COLLECTOR_USER_AGENT`).
It follows at most five redirects, each to https on the same host and
port; any other redirect is refused, so pass the final image URL. The
download must finish within 30 seconds and stay within 64 MB, counted while
it streams. It accepts only JPEG, PNG, WebP and TIFF input (no SVG or GIF)
of at most 100 megapixels. It refuses an original under 2048 px on its long
edge, applies EXIF orientation, re-encodes at a 2048 px long edge (quality 82,
lowered in steps to 70 if the file would exceed the size limit), strips
metadata and writes `public/images/articles/<slug>/lead.jpg`. It writes a
temporary file in the same folder and renames it into place, so a failed run
leaves no partial file.
It refuses to overwrite an existing `lead.jpg`, because validation matches the
file to its frontmatter only by size and a new image would keep the old
attribution. Remove the file and its `image` attribution deliberately, or pass
`--replace` (`npm run add:article-image -- <url> <slug> --replace`) and update
every attribution field for the new image. It prints a frontmatter stub with
`alt`, `title`, `creator`, `creatorUrl`, `sourceUrl`, `licence`,
`licenceUrl`, `modifications` and `licenceCheckedAt` empty. It never infers
licence data: a person fills them in from the source page, then deletes the
optional keys they do not use. The stub fails `validate:data` until then.
