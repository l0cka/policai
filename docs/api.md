# Public API and MCP

Policai provides public, read-only access to its verified register and developments feed. The public services do not expose editorial reviews or mutation tools.

## Public API

Use this base URL:

```text
https://policai.org/api
```

Successful list responses use this form:

```json
{
  "data": [],
  "total": 0,
  "success": true
}
```

Error responses use this form:

```json
{
  "error": "Error description",
  "success": false
}
```

### Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/policies` | Search public policy records. |
| `GET` | `/api/policies/{id}` | Get one public policy record. |
| `GET` | `/api/policies/{id}/markdown` | Get one public policy record as Markdown with provenance. |
| `GET` | `/api/policies/{id}/chunks` | Get licence-sanitized semantic clauses for one public policy (`?format=json\|jsonl\|md`). |
| `GET` | `/api/search/clauses` | Search verified clauses by query, jurisdiction, type, legal force, clause kind, single `policyId`, or comma-separated `policyIds`. |
| `GET` | `/api/chunks/manifest` | Get the public semantic chunk outline manifest. |
| `GET` | `/llms.txt` | Machine-readable agent discovery index for public APIs and chunk exports, served from a one-hour public cache (`Cache-Control: public, max-age=3600`). |
| `GET` | `/api/court-requirements` | Search reviewer-verified Australian court and tribunal AI requirements. |
| `GET` | `/api/obligations` | Search verified and pending-review instrument obligations with source anchors. |
| `GET` | `/api/rule-finder` | Filter reviewed register rules by audience and state/territory jurisdiction, grouped by legal force. |
| `GET` | `/api/analysis` | List metadata for published analysis pieces (excluding raw Markdown bodies). |
| `GET` | `/api/developments` | Search public policy developments. |
| `GET` | `/api/timeline` | List public timeline events. |
| `GET` | `/api/legislation` | List public bills, Acts and instruments with their lifecycle events and stage. |
| `GET` | `/api/agencies` | List public agency records. |
| `GET` | `/api/network` | Get policy nodes and shared-theme edges. Stable; no site page uses it since `/network` became the coverage map. |
| `GET` | `/api/status` | Get collection health and freshness data. |
| `GET` | `/api/signal/reviews/{id}` | Signal dry-run for one staged review (Bearer `POLICAI_SIGNAL_TOKEN`). |
| `POST` | `/api/signal/reviews` | Signal dismiss with attestation (same token). Signal cannot approve. |
| `POST` | `/api/approvals` | Editor passkey signature from `/approve`. Stored only if it verifies against `data/editor-passkeys.json`. |

`POST /api/signal/reviews` (Bearer-tokenized Signal dismiss) and
`POST /api/approvals` (WebAuthn passkey-verified editor approval) are the only
public-site write routes. Neither is part of the anonymous public read API. See
[collector.md](./collector.md#policai-signal-grok-bot).

### Static JSON projections

In addition to `/api/*`, prerendered read-only JSON routes expose public
projections of the register and related datasets:

- `/data/policies.json`, `/data/developments.json`, `/data/timeline.json`,
  `/data/agencies.json`, `/data/commonwealth-agencies.json`, and
  `/data/dta-ai-policy-framework.json` — filtered public projections matching
  the site's verification rules.
- `/data/audit-catalog.json` — force-static projection combining verified
  policies, reviewed rule scopes, verified court requirements, and obligations
  (consumed by `audit.policai.org`).
- `/courts/requirements.json` — prerendered JSON of public verified court
  requirements loaded by the `/courts` page on demand.

### Policy filters

`GET /api/policies` accepts these query parameters:

| Parameter | Values |
| --- | --- |
| `search` | Text with a maximum length of 200 characters. |
| `jurisdiction` | `federal`, `nsw`, `vic`, `qld`, `wa`, `sa`, `tas`, `act`, or `nt`. |
| `type` | A Policai policy type, such as `legislation`, `framework`, or `practice_note`. |
| `status` | `proposed`, `active`, `amended`, `superseded`, `closed`, or `repealed`. |

Example:

```bash
curl 'https://policai.org/api/policies?jurisdiction=federal&type=framework&search=assurance'
```

Each policy record has `themes`, 1 to 5 keys from the controlled list in
`src/lib/themes.ts` (for example `courts-tribunals`), and `tags`, free-form
keywords. `/data/policies.json`, `/api/policies`, `/api/policies/{id}` and the
public `search_policies` tool all include `themes`. `/api/network` nodes carry
`themes`; an edge's `sharedThemes` lists the shared themes' labels.

### Development filters

`GET /api/developments` accepts these query parameters:

| Parameter | Values |
| --- | --- |
| `search` | Text with a maximum length of 200 characters. |
| `jurisdiction` | A supported jurisdiction code. |
| `status` | `detected` or `promoted`. |
| `since` | An ISO 8601 date or timestamp. |
| `limit` | An integer from 1 through 100. The default is 50. |
| `offset` | An integer of 0 or more. The default is 0. |

Example:

```bash
curl 'https://policai.org/api/developments?since=2026-08-01&limit=20'
```

### Agency and timeline filters

`GET /api/agencies` accepts `level`, `jurisdiction`, and `commonwealth`. The `level` value is `federal` or `state`; the `commonwealth` value is `true` or `false`; an empty `level` or `commonwealth` counts as absent. An invalid value for any of these filters returns a `400` listing that filter's allowed values (for example `Invalid level. Allowed values: federal, state`) without echoing the submitted value back. `commonwealth=true` returns the Commonwealth agencies shortcut and cannot be combined with `level` or `jurisdiction`; combining them returns `400`.

`GET /api/timeline` accepts `jurisdiction`.

### Legislation filters

`GET /api/legislation` returns public register records that carry
`legislative`: each record's official id and dated, sourced lifecycle events.
Each record also has `stage`, derived from its events: `before_parliament`,
`made` (assented or registered, not yet commenced), `in_force`, or `ended`
(lapsed, withdrawn, negatived, disallowed or repealed). It accepts
`jurisdiction` and `stage`.

```bash
curl 'https://policai.org/api/legislation?stage=before_parliament'
```

`GET /api/policies/{id}/markdown` returns one public register record as
`text/markdown`. The document carries its own provenance: the official source
URL, verification status and check date, last editorial review, and the
Policai record URL. A record with no editorial review since publication says
so explicitly. Records that are not public return the same JSON 404 as
`GET /api/policies/{id}`.

### Clause search and chunk export filters

`GET /api/search/clauses` searches indexed primary-source clauses and returns verbatim text or bounded excerpts according to the publisher's licence tier, along with locators, AGLC4 citations, and SHA-256 hashes. It accepts:

| Parameter | Values |
| --- | --- |
| `q` | Required search query (up to 300 characters; `query` is accepted as an alias). |
| `jurisdiction` | A supported jurisdiction code. |
| `type` | A Policai policy type. |
| `legalForce` | A legal force key (`binding`, `government_mandatory`, `expectation`, `voluntary`, `proposed`). |
| `clauseKind` | A clause kind key from `CLAUSE_KINDS` in `src/lib/chunks/types.ts`. |
| `policyId` | Single register policy id (up to 200 characters). |
| `policyIds` | Comma-separated register policy ids (up to 120 ids). |
| `limit` | An integer from 1 through 30. The default is 12. |
| `offset` | An integer of 0 or more. The default is 0. |

`GET /api/policies/{id}/chunks` accepts `format=json` (default), `format=jsonl` (or `Accept: application/x-ndjson`), and `format=md` (or `Accept: text/markdown`).

### Court requirements filters

`GET /api/court-requirements` returns reviewer-verified requirements extracted from Australian court and tribunal AI instruments, each carrying its actor, modality, source quote, pinpoint, and source hash. It accepts:

| Parameter | Values |
| --- | --- |
| `search` | Text with a maximum length of 200 characters. |
| `jurisdiction` | A supported jurisdiction code. |
| `policyId` | A register policy id (up to 200 characters). |
| `actor` | Actor filter string (up to 200 characters). |
| `modality` | A supported modality from `COURT_REQUIREMENT_MODALITIES` in `src/types/index.ts`. |
| `topic` | Topic filter string (up to 200 characters). |
| `limit` | An integer from 1 through 100. The default is 50. |
| `offset` | An integer of 0 or more. The default is 0. |

```bash
curl 'https://policai.org/api/court-requirements?jurisdiction=nsw&limit=20'
```

### Obligations filters

`GET /api/obligations` returns verified and pending-review instrument obligations, each with its source anchor, review status, and the policy record it belongs to. Court obligations stay on `/api/court-requirements`. It accepts `policyId` and `q` (text filters up to 200 characters), `domain`, `jurisdiction`, `modality`, and `status` (`verified` or `pending_review`), plus `limit` (an integer from 1 through 200, default 50) and `offset` (an integer of 0 or more, default 0).

```bash
curl 'https://policai.org/api/obligations?status=verified&limit=20&offset=20'
```

### Rule finder and analysis filters

`GET /api/rule-finder` accepts `who` (comma-separated audience keys from `src/lib/rule-finder/scope.ts`) and `j` (comma-separated state or territory jurisdiction codes). It returns reviewed rules over verified public register records, grouped by legal force. An unknown audience key or jurisdiction code returns a `400` listing that filter's allowed values (`Invalid audience. Allowed values: …` or `Invalid state or territory jurisdiction. Allowed values: …`) without echoing the submitted value back.

```bash
curl 'https://policai.org/api/rule-finder?who=privacy_act_entity&j=nsw,vic'
```

`GET /api/analysis` returns metadata for published analysis pieces (excluding raw Markdown bodies). It accepts `type` (`weekly_briefing`, `instrument_note`, or `explainer`), `citing` (a policy id), and `search` (up to 200 characters).

```bash
curl 'https://policai.org/api/analysis?type=instrument_note&search=DTA'
```

### Status fields

`GET /api/status` returns the last run's health in `collection`. It also returns two per-source freshness counts, computed from each source's last *completed* check in `data/watch-state.json`:

| Field | Meaning |
| --- | --- |
| `overdueSourceCount` | Automatic sources whose last completed check is older than 3 days (daily sources) or 10 days (weekly sources). |
| `neverCheckedSourceCount` | Automatic sources with no recorded completed check. |

A run can reach a source without completing its check, for example while a changed document waits for editorial review. When that happens, `collection.health` can be `healthy` while `overdueSourceCount` is above zero. The per-source detail is at [`/status`](https://policai.org/status).

The `records` object reports how long ago public register records were re-verified. It uses `lastReviewedAt`, and falls back to `verification.checkedAt` when a record has no review stamp. It is information only; no build or deploy fails because a record is old.

| Field | Meaning |
| --- | --- |
| `publicCount` | Public register records. |
| `overdueReviewCount` | Public records last verified more than 90 days ago. They stay public with verification status `stale` ("Review due"). |
| `oldestReviewAgeDays` | Days since the least recently verified public record, or `null` when there are none. |
| `completeCount` | Public records carrying every expected (not required) field. |
| `missingExpectedFields` | Per expected field (`agencies`, `tags`, `primaryDateSource`, `reviewStamp`), how many public records lack it. |

### HTTP behavior

All API endpoints have these controls:

- Cross-origin access for public, non-credentialed requests.
- A limit of 60 requests per minute for each IP address and route.
- A `Retry-After` header on `429` responses.
- Shared-cache freshness of five minutes, with stale responses permitted during refresh.
- A `400` response for invalid filters, with `Cache-Control: no-store` so a rejected request is never cached.
- An unexpected internal failure returns a `500` with the same `{"error": "Internal server error", "success": false}` envelope and `Cache-Control: no-store`. The failure detail is logged server-side with a `[public-api:<route>]` scope, never returned to callers.
- Free-text search filters (`search` on `/api/policies` and `/api/developments`, `q`/`search` on `/api/obligations` and `/api/search/clauses`, `search` on `/api/analysis` and `/api/court-requirements`) are trimmed before matching; a whitespace-only value is treated as no filter.
- `/api/developments`, `/api/court-requirements`, `/api/obligations` and `/api/search/clauses` paginate with `limit` and `offset`: `data` holds the requested page, `total` is always the full match count, and an `offset` past the end returns an empty page. An out-of-range or non-integer `limit` or `offset` returns a `400` whose message names the bound: `Limit must be an integer from 1 to <max>.` or `Offset must be an integer of 0 or more.`

Set `POLICAI_CORS_ORIGIN` on the server to restrict cross-origin access to one origin. The default permits all origins.

## Feeds

`/feed.xml` is an Atom feed of public developments (also linked from
`/developments` and `/this-week`; `/developments/feed.xml` permanently
redirects there). There is no separate developments-only Atom path;
`/feed.xml` is that feed. `/analysis/feed.xml` is an Atom feed of published
analysis pieces. Both read through `data-service.ts`, so withheld developments
and drafts never appear. Every interpolated value is escaped with `escapeXml`
(`src/lib/xml.ts`), including text from third-party pages, so a feed is always
well-formed XML. Machine clients that prefer JSON can use `GET /api/developments`.

The public site lists these feeds and the JSON endpoints under
[Machine feeds and API](https://policai.org/methodology#machine-feeds) on
`/methodology`, with a short index on `/status`.

### Scoped feeds

Each jurisdiction and each register theme has its own feed, in Atom and in
[JSON Feed 1.1](https://www.jsonfeed.org/version/1.1/):

| Feed | Paths | Items |
| --- | --- | --- |
| Jurisdiction | `/feeds/jurisdiction/<jurisdiction>/feed.xml` and `/feed.json` | Public developments for that jurisdiction, newest detection first |
| Theme | `/feeds/theme/<theme>/feed.xml` and `/feed.json` | Public register records on that theme, most recently updated first |

`<jurisdiction>` is one of `federal`, `nsw`, `vic`, `qld`, `wa`, `sa`, `tas`,
`act`, `nt`. `<theme>` is a key of `THEMES` in `src/lib/themes.ts`. Any other
key returns `404`. Each feed holds at most 40 items and can be empty.

Developments carry no themes, so a theme feed lists register records, not
developments. In a jurisdiction feed an item links the official page and names
the Policai entry as its related link; a machine detection carries the category
(Atom) or tag (JSON) `Needs review`, and an editor-verified one `Verified`. In a
theme feed an item links the Policai record and names the official source as
its related link. JSON Feed puts the related link in `external_url`.

An item's id is its Policai URL in every scoped feed, Atom and JSON:
`https://policai.org/developments#<development id>` in a jurisdiction feed and
`https://policai.org/policies/<policy id>` in a theme feed. The collector can
detect one official page more than once, so the official URL is not unique
within a feed, and JSON Feed 1.1 requires unique ids. `/feed.xml` keeps the
official page URL as its entry id, so existing subscribers are not notified
again; two detections of one page share an id there. A theme feed orders by
`updatedAt`, so a bulk re-confirmation that stamps many records can bring them
back to the top of the feed.

`src/lib/feeds.ts` builds every feed, `/feed.xml` included, from one item shape
and renders it as Atom or JSON. The routes read only `getDevelopments()` and
`getPolicies()`, the public projections, so dismissed developments and
withheld, unverified or trashed records never appear;
`src/app/feeds/scoped-feeds.test.ts` holds that through the real projection.
All feeds are prerendered at build time, so they change when a push to `main`
or the nightly rebuild deploys the site. `/following` and the "Keep track"
block on a record or analysis piece link the feed for each followed
jurisdiction and theme. Follows stay in the browser; a feed URL carries no
reader identity.

## Public MCP server

The public MCP server uses the public API. It does not read editorial files and does not accept an admin token.

### Start the server

Clone this repository and install its dependencies. Then run:

```bash
npm run mcp:public
```

The server uses `https://policai.org` by default. For local API development, run:

```bash
POLICAI_API_BASE_URL=http://localhost:3000 npm run mcp:public
```

Use the command, arguments, and repository path in your MCP client configuration:

```json
{
  "command": "npm",
  "args": ["run", "mcp:public"],
  "cwd": "/absolute/path/to/policai"
}
```

### Tools

| Tool | Purpose |
| --- | --- |
| `search_policies` | Search compact policy summaries. |
| `get_policy` | Get one complete policy record. |
| `search_court_requirements` | Search reviewer-verified court requirements with source anchors. |
| `search_developments` | Search compact development summaries. |
| `list_timeline` | List compact timeline events. |
| `list_agencies` | List compact agency records. |
| `get_status` | Get collection health and freshness data. |

All tools are read-only and idempotent. Search and list tools return compact records to reduce agent context use.

## Browser WebMCP surface

When a browser exposes `document.modelContext`, `src/components/webmcp-tools.tsx` registers six read-only browser tools backed by the public JSON API (`readOnlyHint: true`, `untrustedContentHint: true`):

- `search_policies` (`GET /api/policies`)
- `get_policy` (`GET /api/policies/{id}`)
- `search_court_requirements` (`GET /api/court-requirements`)
- `list_developments` (`GET /api/developments`)
- `find_rules` (`GET /api/rule-finder`)
- `search_clauses` (`GET /api/search/clauses`)

`search_court_requirements`, `list_developments`, and `search_clauses` accept `offset` (an integer of 0 or more, default 0) and return `total` (the full match count), `offset`, and `count` (the page size) alongside their items, matching the pagination contract above.

See [docs/research/webmcp.md](./research/webmcp.md) for scope and safety boundaries (including A2J's separate `FirstContactWebMcp` tool).

## Policai suite surfaces

- **Policai A2J (`https://a2j.policai.org`):** Public access-to-justice radar and weekly digest (`https://a2j.policai.org/this-week`), plus a public remote MCP endpoint at `https://a2j.policai.org/mcp`.
- **Policai Audit (`https://audit.policai.org`):** Consumes `/data/audit-catalog.json` to build frozen, SHA-256-provenanced audit packs and private workspaces. Pre-scoped pack handoff URLs at `https://audit.policai.org/pack` accept canonical parameters: `pack=court`, `who=<comma-separated audience keys>`, `j=<comma-separated state/territory codes>`, `sector=<slug>` (such as `health-cyber`), and `policies=<comma-separated policy ids>`.

## Editorial boundary

`npm run mcp` starts the separate editorial source-ingest server. Keep that server local. It can access staged reviews. Its mutation tools are registered only when the server starts with `POLICAI_MCP_WRITE=1`; no tool takes a secret argument, so nothing secret reaches the agent's context. Use `list_court_requirement_candidates` to inspect extracted propositions and `review_court_requirement` to verify or reject one with a named human reviewer and review notes. A reviewer may correct the actor, modality, action, conditions, exceptions or topics; the source URL, hash, quote and pinpoint remain immutable. Reject and re-extract a candidate when its source anchor is wrong. Verified requirements flow to the Courts page and public agent tools; pending and rejected candidates remain editorial.

The public server does not expose these editorial tools or staged records.
