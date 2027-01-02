# Policai Information Trust Model

Policai should help professionals find relevant material quickly without
blurring the difference between an official instrument, an automated lead, and
Policai's own analysis.

## Trust tiers

### 1. Verified register record

A register record is verified only when:

- the source is an official primary source or the official instrument itself;
- the title, jurisdiction, issuer, instrument type, status, and displayed date
  have been checked against that source;
- summaries accurately distinguish source statements from Policai analysis;
- a reproducible SHA-256 fingerprint binds the record to the source version
  the editor reviewed;
- the reviewer and review time are recorded; and
- the record passes structural and cross-reference validation.

Verification is point-in-time. The editorial review interval is 90 days,
measured from `verification.checkedAt`. A record past the interval stays public:
public projections mark its verification `stale` and the site labels it
"Review due" until an editor re-verifies it. The canonical record is not
rewritten. Public pages render at deploy time, so the label appears with
the first deploy after the interval expires. Every commit outside
`apps/probono/` deploys, including the daily collection PR. Only records that were once
verified manually, by a named reviewer, against a fingerprinted source are
eligible to stay public this way (`isPubliclyEstablished` in
`src/lib/verification.ts`); anything else is never published.
The same rule applies to public timeline events and to developments an editor
verified. `npm run check:freshness` reports all three kinds and fails CI when
any kind's overdue count exceeds its ratchet budget in
`data/freshness-budget.json` (`maxOverdueRecords`, `maxOverdueTimelineEvents`,
`maxOverdueDevelopments`). The timeline and development budgets were seeded on
5 November 2026 at that day's overdue counts.
A later automated fingerprint check is recorded separately as
`verification.lastSourceAuditAt`; it does not renew the editorial review.
An editor can renew it in batches instead (`npm run reconfirm:register`). The
script audits records of one kind (`--kind=policy`, the default,
`--kind=timeline` or `--kind=development`) due within 30 days and groups those
whose source fingerprint is unchanged into batches in
`data/reconfirmations.json`. Each entry names its record with `policyId`,
`timelineEventId` or `developmentId`, and a batch holds one kind. The editor
approves a batch with one passkey signature over its id and exact entries
(`reconfirm approve` reads it from the approvals mailbox and finds the data
file from the entries). Approval renews `checkedAt` for every record in the
batch, or for none: each fingerprint must still match and each audit must be
at most seven days old. Changed or unreadable sources get a full review.
`validate:data` refuses a batch decided without that signature.
Full reviews of staged sources can also be approved in batches of up to ten
(`npm run source-review:batch`). Each batch in `data/source-review-batches.json`
pins every review to the exact proposal the editor was shown, and the editor
signs the batch once. Each review is still decided and published separately and
keeps a copy of the batch, so validation checks its signature without the
ledger. Those batches publish new or changed records, including timeline
events; re-confirmation batches renew records whose source has not changed.
Publishing a signed timeline or policy review also renews each promoted
development related to that record (`relatedTimelineEventId` or
`relatedPolicyId`) that is the development the record was promoted from (a
published review links it to the record), or that is on the record's page or on
the page the review moved the record away from. The development takes the
published record's verification and page, so it follows the record to a new
URL, and one signature covers both (Daniel, 6 November 2026; extended to moved
records and promoted-from developments in November 2026). Detected and
dismissed developments, and developments on other pages, are left as they were
and still need their own review (`developmentsRenewedByPublication` in
`src/lib/source-review.ts`). The rule reads the previous page from the review,
so a retried publication renews the same developments.
`npm run renew:developments -- --review=<id>` applies it to a signed review
published before the rule covered its developments, renewing only
developments verified before that review, and `validate:data` accepts exactly
that change without a new signature.
A record also becomes stale when its source content changes or its source is
confirmed missing with an HTTP 404 or 410 response, redirects to a homepage, or
leaves the official-source allow-list. A timeout, bot challenge, or access
denial is recorded as a retrieval failure for manual follow-up rather than
treated as proof that the official source no longer exists.
Public register and timeline reads withhold non-verified records until that
state is resolved. The public policy timeline also requires a visible register
link and a policy lifecycle event type. Verified announcements and milestones
surface in Developments instead.

For direct documents monitored by the collector, a changed content fingerprint
creates an update review linked to the existing policy. While that review is
pending or approved, public reads withhold the target policy even though the
last verified version remains in Git. Publishing updates the same policy id;
the review cannot be rejected because the source is already known to differ.
An immaterial change is resolved by approving and publishing the existing
content with refreshed evidence and reviewer notes. An older review cannot be
published after a newer source version has been staged.
The pending update review is created from the hash mismatch before content
extraction. If the new document is corrupt, empty, or image-only, the previous
fingerprint remains the retry baseline but the public policy is still withheld.
Each retry is bound to the captured content hash. If the mutable URL serves a
newer revision, that revision receives a separate review and the older retry is
not processed with mismatched bytes.
Transitions are sequenced rather than deduplicated forever by byte hash. A
mutable document that moves from version B to C and later returns to B creates
three distinct review transitions; only retries of the same uninterrupted
transition reuse an id. Older pending transitions are dismissed when a newer
version is observed. Approval-time re-fetches do not change this immutable
ordering, so re-approving an old version cannot supersede a later transition.
If an unreadable changed version returns to the last verified fingerprint, the
collector creates an ordered baseline-reversion review instead of suppressing
the transition. The obsolete changed-version candidate is retired, but the
policy remains withheld until an editor confirms and publishes the reversion;
that publication then rejects the older active update review.
If extraction of a changed document exhausts its retry budget, later scheduled
checks continue to report that source as failed and requiring manual review;
the collector never converts the unresolved version into healthy coverage.
An editor can resolve an image-only or otherwise unreadable changed document
through an explicit OCR/manual-transcription approval. The workflow still
re-fetches and hash-matches the staged source version, requires a complete
reviewed replacement record, and records the extraction method, editor, time,
notes, character count, and transcription hash. It never treats arbitrary
binary bytes as automatically extracted text.
That approval clears any exhausted collector error and makes the reviewed
fingerprint the next comparison baseline, while the transition remains
unresolved until publication. If the live source returns to the canonical
fingerprint first, the collector stages a baseline-reversion review. A later
persisted review can advance the operational baseline only by source-version
sequence, so recovery cannot roll the collector back to an older document
version.
Publication is retryable: the canonical record is written while the active
review still withholds it, and the source review's terminal `published` status
is the public transaction boundary. Matching-development promotion and
freshness metadata are recoverable side effects. Public reads derive the
development state from terminal reviews, so a failed side-effect write cannot
expose a rejected lead or hide a completed editorial disposition while repair
is pending.
The whole read-check-write publication transaction is serialized by a
cross-process repository lock shared with other editorial mutations,
collection, and evidence-writing audits. Atomic file replacement prevents
torn JSON, while this wider lock prevents concurrent writers from silently
losing a canonical record or publication side effect.
If a canonical write succeeds before a later side effect fails, the exact
approved record remains withheld while the review is still active. A retry
detects that already-written revision but still requires a current approval
and a fresh source fingerprint match before making the review terminal. An
expired approval or changed source leaves the partial record withheld. The
review can be re-approved because collision checks exempt only the canonical
policy or timeline revision proven to be that review's own partial write. The
refreshed approval captures the partial revision hash and updates it safely.
Publication re-fetches the official source and requires its composite content
fingerprint to still match the evidence captured at approval. A source that
changes in the approval-to-publication interval must be re-approved before the
review can become terminal and public, including during partial-write recovery.
Update reviews capture a hash of the target policy's editorial revision when
their draft is staged. If the policy changes before approval, the reviewer must
provide an explicitly reviewed replacement draft rebased on the current
record; a stale staged snapshot cannot silently become the approval. Approval
then captures the current target revision again. Publication proceeds only
when the canonical policy is still that approval baseline or already equals
the approved result; concurrent editorial changes require a rebase and new
approval. A newer automated source-audit timestamp is preserved
because it is operational evidence rather than an editorial field. The
approved editorial `updatedAt` is written unchanged, so a retry can recognize
the exact revision it wrote before a later publication side effect failed.
Revision comparison also normalizes response-time evidence such as retrieval
time, redirect destination, ETag, and Last-Modified while retaining canonical
URLs, editorial source dates, content fingerprints, and any manual extraction
provenance. Changing an OCR/transcription method, editor, timestamp, notes,
text hash, or character count therefore changes the guarded editorial revision.
The same normalized policy and timeline revision hashes identify canonical
records left by partial writes. Retrieval time, redirect, ETag, Last-Modified,
and automated audit time cannot accidentally remove the active-review
withholding guard.
Re-verifying a court record also renews its verified court requirements.
Staging lists each one whose exact quote, ignoring spacing, is still in the
newly read source, and the editor's signature covers that list. Publication
moves those to the new source. A requirement that is reworded, missing from
the source, or edited after staging returns to `pending_review`, which
withholds it from public reads until an editor reviews it
(`src/lib/court-requirement-renewal.ts`).
Promotion also replaces the development title, summary, jurisdiction, source
URL, publication date, and assessment provenance with the approved editorial
record. A machine-generated summary cannot become verified merely because the
lead status changed.

The policy register and editorial timeline live outside
`public/`. Their open JSON routes use the same public data-service projection
as the rendered site, so direct asset access cannot bypass verification or
changed-source withholding.

The developments feed also lives outside
`public/`. Dismissed developments are omitted from the public route.
Public developments retain a register relationship only while that policy is
itself publicly visible, preventing a promoted lead from linking to a withheld
record. A formerly verified development is also projected as stale while its
related policy is withheld for re-verification. A public superseded policy also loses
its `supersededBy` reference while the successor is withheld, so the public
projection never emits a dangling relationship to a non-public record.

### 2. Unverified development

An unverified development is a lead discovered on an official source. It may be
useful and timely, but it has not passed editorial verification. The site must
show:

- the official URL and source catalogue entry;
- when it was detected and, when available, published;
- whether it was assessed by the keyword heuristic or by a model;
- retrieval and assessment provenance for new detections; and
- an unambiguous “Needs review” state.

A relevance score is not a verification score.

### 3. Rejected or dismissed lead

Irrelevant, duplicate, misleading, or superseded leads remain in operational
history where useful, but are not shown as current public developments.

### 4. Policai analysis

A written piece (`data/articles/<slug>.md`) is Policai's own analysis, signed
"Policai". It sits above the register and developments and never changes
either. A piece is trustworthy only when:

- every factual claim cites a public verified register record or an official
  source on a `.gov.au` or allow-listed host;
- analysis is marked as analysis and kept apart from reported fact;
- an unverified development appears only as "detected, not yet verified",
  with a link, and never supports a claim;
- it carries the standard AI disclosure and not-legal-advice notice; and
- corrections are appended and dated, and a withdrawn piece keeps a tombstone.

A piece publishes only after editorial approval of its pull request. The
rules, formats and notice wording are in the
[editorial policy](./editorial-policy.md).

`npm run validate:data` enforces these rules on every pull request,
comparing each piece with the base revision:

- A citation to a missing or trashed register record is an error.
- A citation the change adds must point to a public, verified record that is
  not review-due, or validation fails. Every citation of a new piece, or of a
  piece that was a draft on the base, counts as added.
- A citation already on the base whose record has since been withheld,
  unverified or marked review-due is a warning, not an error. The page shows a
  "Source under review" banner, and a withheld record appears without its
  title or link. A correction or update can always be appended.
- Every body link to a register record is listed in `cites`, and every other
  off-site link is listed in `sources`, which must be HTTPS URLs on official
  hosts. A link counts as on-site only when it resolves to
  `https://policai.org`.
- A published or withdrawn piece cannot be deleted, returned to draft or
  re-dated, a withdrawn piece stays withdrawn, and earlier corrections cannot
  change.
- Frontmatter is YAML only; any other frontmatter language fails to parse.
- A figure in a piece is checked like the text. Every record a timeline,
  comparison or process figure cites must also be in the piece's `cites`, so
  the rules above, and the banner, apply to it. Every figure source must be
  in the piece's `sources`.
- A register chart counts the public register, the same records
  `/data/policies.json` serves, when the page is rendered.
  Withheld, unverified and trashed records are never counted. The chart cites
  the register as a whole and makes no claim about any one record's content,
  so a review-due record in the count is neither an error nor a reason for
  the banner (PM, 2026-10-17). Its source line gives the number of public
  records "as at" the date the page was generated, as a calendar date in
  Australia/Sydney (Daniel, 2026-10-17, #293; not collection or
  `lastHealthyAt`, which #282 had used). The count and the date come from
  the same render, so the date is always when the count was taken, and it
  reveals nothing about withheld, unverified or trashed records. Published
  pieces are prerendered at build (Dan, 2026-10-26, #560), so the count, its
  date and the citation states are those of the deploy that built the page.
  Data changes ship by commit and every commit redeploys, but a citation that
  crosses the 90-day review-due mark with no new commit stays off the banner
  until the next deploy. Its query must group by
  jurisdiction, type or status and match at least one public record. The
  prose does not restate a chart's numbers, so the text cannot go stale
  against the live count.
- If the CI base revision (`GITHUB_BASE_SHA`) cannot be read, validation
  fails rather than skipping these comparisons.

The disclosure, notice, byline and tier label are rendered from code, so a
published piece cannot lack them. Drafts are never served, and a withdrawn
piece shows only its tombstone. Pieces are served at `/analysis`.

## Source policy

- Prefer the official instrument page or document.
- Treat source identity consistently. Policai strips fragments, recognised
  tracking parameters, and non-root trailing slashes and sorts remaining query
  parameters before deduplication or storage. Meaningful query parameters are
  retained. The same identity is used for policies, timeline records, staged
  reviews, developments, linked evidence, and collector state.
- Official indexes, feeds, and sitemaps are discovery sources; the linked
  instrument is the verification source.
- Non-government material can identify a lead but cannot directly support a
  verified register record. Explicit stage-only analysis may retrieve a
  non-government public HTTPS page, but approval still requires replacement
  with an allow-listed official source. Every approval re-fetches and extracts
  the official URL. An unchanged canonical URL must match the fingerprint
  captured when the review was staged; otherwise the source must be reviewed
  again. Replacing a discovery or canonical URL also requires an explicitly
  reviewed replacement record. Third-party or stale titles, summaries, dates,
  and claims are never relabelled as freshly verified merely by approving the
  review.
- Redirect destinations are recorded and checked so a once-official URL cannot
  silently become unrelated content. A non-root document that resolves to the
  site homepage is rejected at the shared retrieval boundary for collection,
  audits, and source ingestion. Register audits treat this permanent destination
  mismatch like a missing source and mark the record stale.
- Manual catalogue checks require named human attribution, retained source
  evidence, and substantive inspection notes. Refreshing a check merges new
  evidence with prior title, publisher, redirect, and fingerprint fields;
  sparse refreshes cannot erase provenance or count as successful coverage.
- Collector retrieval accepts only HTTPS on allow-listed official hosts,
  validates every redirect before following it, and rejects hosts that resolve
  to loopback, private, link-local, documentation, or multicast address space.
  The validated public address is pinned to the TLS socket and checked again
  after connection, closing DNS-rebinding gaps. Node address-family
  autoselection is disabled for the pinned socket so the custom lookup cannot
  be reinterpreted as a multi-address resolver. A single total deadline covers
  DNS resolution, redirects, per-address attempts, and response retrieval;
  declared or streamed responses above 20 MiB are rejected.
  This prevents discovered links from becoming arbitrary or unbounded
  server-side fetches.
- PDF and HTML sources are both acceptable. The retrieved content type and a
  stable content hash are retained. Supported document byte signatures take
  precedence over a misleading HTML or XML content type, so binary revisions
  are always fingerprinted from their exact bytes. For an HTML instrument
  page, relevant linked PDF, Word, and RTF documents are retrieved and hashed
  too; their
  evidence is stored and folded into the page's composite fingerprint. A
  same-URL document replacement therefore invalidates the stored evidence even
  when the landing-page HTML does not change. File signatures are checked
  against the expected document format before those bytes are accepted, so an
  access-denied or placeholder payload cannot become trusted evidence merely
  through its URL or response header. Extensionless download endpoints are
  accepted only when the retained bytes identify a supported document format.
  Extraction reuses that same byte-signature classifier, so an extensionless
  DOCX or PDF served as generic octet-stream is not accepted by retrieval and
  then incorrectly rejected by content extraction.
  Ordinary HTML links are not inferred to be attachments merely because their
  anchor text says “policy document”: discovery requires a binary extension,
  declared document type, `download` attribute, or explicit
  download/attachment path. Every attachment also requires policy/instrument
  relevance in its link context, so an unrelated annual report in the same
  page body cannot alter the policy fingerprint or source health.
  Attachment responses remain in memory for extraction during the same pass;
  every linked instrument must be readable before its landing page is treated
  as healthy, and extracted attachment text participates in assessment.
- A successful HTTP response is not sufficient evidence of readable content.
  Empty semantic `main`/`article` content and PDFs without extractable text fail
  source coverage and require retry or manual review. Navigation, cookie
  banners, headers, and footers cannot satisfy the readability threshold.
  DOCX text is extracted from its validated document XML. Legacy DOC, RTF,
  image, corrupt archive, and generic octet-stream payloads require verified
  manual transcription; a readable landing page cannot mask their failure. A
  recognizable HTML signature is required when a server omits or misstates the
  textual content type.
- A discovery index is healthy only when it exposes allow-listed official links
  in explicit article, result, listing, news, publication, or media entry
  structures. Generic lists, utility links, and external-only results do not
  count as source coverage. Publication-date metadata consumed by extraction,
  including `datePublished`, is also part of the stable HTML fingerprint so a
  source-backed date correction triggers re-verification.
- Source dates retain their stated precision. A month-only or year-only source
  date is stored with an anchor date for ordering plus explicit `month` or
  `year` precision, and the UI does not display an invented day. Verified
  policy and timeline records cannot omit that precision, and their anchor
  dates are validated consistently. Calendar validation uses an exact UTC
  component round-trip, so impossible dates cannot be normalized into a
  different month by JavaScript.
- HTML fingerprints use semantic `main`/`article` content, relevant instrument
  targets and contents, and stable publication metadata. Site-wide navigation, footers,
  stylesheets, icons, and unrelated metadata are excluded so routine CMS churn
  does not trigger false re-verification. Semantic headers inside the article
  or main content remain part of the fingerprint because titles, dates, and
  instrument links commonly live there.
- HTTP 200 browser challenges are retrieval failures, not successful source
  checks, including HTML challenges served with a missing or generic binary
  MIME type.
- When an official source consistently blocks the hardened retriever, the
  local MCP can accept an explicit browser capture.
  This is not a visual-check exception: the capture must include the normalized
  semantic page text, relevant official links, a fresh timestamp, reviewer
  attribution, and the locally downloaded bytes for every canonical instrument
  linked by the page. An HTML-only page may have no linked instrument; in that
  case its semantic page hash is the complete capture fingerprint. When
  documents are present, Policai validates file signatures and size limits,
  hashes the page and exact document bytes into one composite fingerprint, and
  persists the hashes and provenance without retaining local file paths.
  The editor decides on the staged capture itself: the decision is bound to
  a proposal hash over the staged record, any prepared approval inputs, and
  the capture fingerprint, and it is refused once the capture is more than
  7 days old. A changed page or document therefore needs a new capture and a
  new decision. The capture records who made it (`capturedBy`) separately
  from the editor who asked for it (`requestedBy`) and the editor who
  approved it (`verification.checkedBy`). Existing records
  remain revision-bound. New records require a complete explicit proposal, and
  replacement of a dead tracked URL requires a separately declared source
  migration that preserves the target id and passes identity-collision checks.
  Browser capture cannot bypass stage, human approval, or the publication gate.

## Date policy

Policai must distinguish, where relevant:

- publication or issue date;
- commencement or effective date;
- approval date;
- amendment date; and
- supersession or repeal date; and
- consultation close date.

Collector drafts must leave unknown dates incomplete. Discovery time is never a
substitute for an instrument date. Date-only values are rendered as calendar
dates rather than UTC instants, so the displayed day, month, and year do not
change with the reader's timezone.

Generated timeline events use a supersession or repeal label only when the
record contains the corresponding structured lifecycle date. A policy's current
status is not backdated to its original publication date.

## Summary policy

- `description` is a concise factual description suitable for the register.
- `content` records verified key details, not a wholesale copy of the source.
  Never save scraped page text, page furniture or notes about staging.
- New and rewritten records use the structured summary (Daniel, 2 January
  2027). `aiSummary` is the lead: two or three plain sentences saying what the
  instrument means for the reader. `content` then holds `## ` sections of
  `- ` points, each `**Short label.** Text. [pinpoint]`, parsed by
  `src/lib/structured-summary.ts`. Content in any other shape renders as prose.
  - Use `What it requires` for binding instruments and `What it expects` or
    `What it says` for the rest, then `If you don't comply` and `Limits` only
    when the source supports them.
  - Aim for 150 to 250 words in total and at most six points in a section.
  - Keep the source's own force: never turn `should` into `must`, or a power to
    require something into a duty.
  - Give a pinpoint wherever the source numbers its provisions.
  - Do not repeat who it applies to or its dates; the page shows both.
- `aiSummary` is clearly labelled as machine-assisted analysis even after a
  reviewer checks it. It should say what the instrument means in plain
  language, not repeat `description`. When the two match after trimming,
  collapsing whitespace and ignoring case (`summaryRepeatsDescription` in
  `src/lib/policy-summary.ts`), the record page hides the "What this means"
  box, because the same sentence already sits under the title, and
  `validate:data` lists the non-trashed records in one warning. The warning
  never fails the run.
- Material obligations, scope, commencement, status, and supersession claims
  should be traceable to the official source.

## Freshness policy

The site reports two separate concepts:

1. **Collection run time:** when automation most recently attempted its checks.
2. **Collection coverage:** how many due sources were successfully checked.

A run with poor coverage is failed or degraded, even if the workflow process
completed. Editorial freshness is reported separately from automated
collection.

Sources that cannot be checked reliably by a non-browser collector remain
enabled in the catalogue with `automation: manual`. Their current review,
unavailability, and evidence are recorded in `data/source-monitoring.json`;
they are not counted as automatic successes.

`npm run audit:register` compares current source fingerprints with stored
evidence. `--write-evidence` records a missing first fingerprint but marks the
record stale because automation cannot prove that the retrieved content is the
same content an editor originally reviewed. Changed records and
confirmed-missing sources are also marked stale. A changed observation never
replaces the last editorially verified fingerprint; later audits and the
collector continue comparing against that trusted baseline. The audit never
promotes a record back to verified. Retrieval uses a generous per-attempt
timeout and exactly one retry for transient failures (timeouts, DNS/socket
errors, HTTP 408/429/5xx); client errors such as HTTP 403 are never retried,
and a retried-then-failed source still reports `retrieval_failed`.
Fingerprints are compared only when their
retrieval representations are compatible. A browser-capture composite can be
compared with a server retrieval through an identical set of linked-document
byte hashes; without that common evidence, the audit reports
`comparison_unavailable` instead of creating a false policy-change alert.
Records migrated without a reproducible fingerprint are likewise stale and
withheld until a successful fingerprinted editorial re-verification. Current
availability in a browser is not by itself a substitute for canonical hash
evidence; the controlled browser-capture workflow above is acceptable because
it produces and later rechecks that evidence.
Canonical migrated records in that state are explicitly labelled `stale`, and
`npm run validate:data` rejects any future record labelled `verified` without a
valid SHA-256 source fingerprint.
The collector applies the same rule on its first direct-document check: a
verified record without a fingerprint creates a baseline-missing update review
instead of silently trusting the currently served bytes.

Collector-created source reviews retain their matching development snapshot.
If one JSON write succeeds and the next fails, the following run reconstructs
the missing development and source transition by stable id before collection
continues. A recovered `pending_review` remains pending so unreadable-document
extraction retries and failed source-health reporting are not silently lost.

## Required publication gates

Before a source review can enter the register:

1. the source is retrieved successfully;
2. the draft contains a source-backed date rather than a generated date;
3. the draft is explicitly approved by a reviewer;
4. verification metadata is attached;
5. that verification is still inside the 90-day editorial interval at
   publication time; an expired approval must be re-approved against the
   official source;
6. duplicate and cross-reference checks pass; and
7. discovery, retrieval, approval, and publication timestamps are
   chronological; and
8. the canonical data validation suite passes.
