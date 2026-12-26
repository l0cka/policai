# Collector hosting

Collection runs once a day, in one of two places. `home` in
[`ops/collector/home.json`](../ops/collector/home.json) on `main` names the
place that publishes. Retrieval and classification are the same in both and
are documented in [collector.md](./collector.md).

| `home` | Argus | GitHub Actions |
| --- | --- | --- |
| `argus` | Collects at 19:30 UTC and opens the collection PR | The schedule does nothing. A manual run is a test read that publishes nothing |
| `github` | The timer fires, resets to main, reads `home` and stops before any request | Collects at 19:37 UTC and opens the collection PR |

Changing `home` in a PR switches where collection runs. It needs no
access to Argus: each Argus run starts from freshly fetched main, so the
catch-up run after a power cut also sees the new value and collects nothing.
When going back to Argus, also set the sources marked `REFUSED_FROM_GITHUB` to
`automatic`: they answered Argus and refused GitHub.

Each run opens a ready collection PR that merges once the maintainer approves
it and the required checks pass. Merging deploys. An unmerged, closed or stale
PR loses nothing, because the next run's PR replays it. Older open collection
PRs are closed when a newer one opens. Detections still reach the site only as
"needs review", and editorial approval stays per item in the source review
queue.

## On GitHub

[`collect.yml`](../.github/workflows/collect.yml) runs on GitHub-hosted runners.

- **Start time.** GitHub can start a scheduled run hours late. The one due at
  19:37 UTC on 25 December 2026 started at 23:31 UTC.
- **Two jobs.** `collect` opens untrusted pages, so it has a read-only token
  and no secret. `publish` pushes the branch and opens the PR with
  `POLICAI_BOT_TOKEN`. It runs no repository code and takes only the four
  output files.
- **Memory.** Every collection branch carries the watch state its run ended
  with and every finding main lacked. `scripts/collector-state.ts` rebuilds
  the memory from the newest `automation/collection-*` branch, or from main
  when main is newer. Keep the newest of those branches. This also carries the
  memory across a switch from Argus.
- **Relevance.** The Clef model needs Argus's GPU, so runs here use the
  keyword rules.
- **Retrieval.** There is no Firecrawl here. Its sources go to the headless
  browser, which is the documented fallback.
- **Refusals.** The declared identity, robots.txt and pacing are the same. A
  source that refuses this address is a block we respect: move it to manual
  tracking or ask the publisher. Never read it from another address to get
  around the refusal.
- **Failures.** Once GitHub is the home, a failed run or one with poor coverage
  opens or updates a `collector-failure` issue and fails the workflow.

Start a test read from the Actions tab: Collection, then Run workflow. It
reads the sources due that day.

## On Argus

Runs use a worktree separate from the checkout that serves the Pro Bono jobs.
The collector keeps its memory on the host: its watch state, and an outbox of
findings main does not carry yet. A failed run publishes nothing, keeps the
last good host state and raises a `collector-failure` issue. It never blocks
the next run. Installation, host state, evidence and failures are in the
[wrapper runbook](../ops/collector/README.md). Installing the wrapper or the
units is a reviewed host step. A source PR changes neither.

Going back to Argus after a spell on GitHub starts from the host's older
memory. Findings that main already has are skipped by id, and the rest are
found again if their pages still list them.
