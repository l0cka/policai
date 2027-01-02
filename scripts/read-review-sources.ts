import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as cheerio from 'cheerio';
import { cliRun, parseCli } from '../src/lib/cli-args';
import { getSourceReviews } from '../src/lib/data-service';
import { classifyFailure } from '../src/lib/pipeline/failure';
import { createBrowserFetch } from '../src/lib/pipeline/browser-fetch';
import { extractRetrievedDocument } from '../src/lib/pipeline/content';
import { matchesRetrievedContent, resolveHostAddresses, retrieveSource, type RetrievedSource } from '../src/lib/pipeline/fetch';
import { getSourceById, WATCH_SOURCES } from '../src/lib/pipeline/sources';
import { createRegisterAuditGate } from '../src/lib/register-audit';
import { validateSourceUrl } from '../src/lib/source-ingest';
import { sourceUrlsEqual } from '../src/lib/source-url';
import { handleShowSourceProposal, handleStageSourceCapture, handleStageSourceUrl } from '../src/mcp/tool-handlers';
import type { SourceReview } from '../src/types';

const FLAGS = {
  out: { type: 'string', value: '<dir>', required: true, help: 'where to write pages.json' },
  ids: { type: 'string', value: '<id,id,...>', help: 'pending reviews to read; the default is all of them' },
  urls: { type: 'string', value: '<url,url,...>', help: 'further official pages to read' },
} as const;

const BROWSER_TIMEOUT_MS = 60_000;
const SAME_HOST_PAUSE_MS = 2_500;

const RETRY_IN_BROWSER = new Set<string>(['timeout', 'host_unavailable', 'other']);

/** GitHub runners have no IPv6 route, and that error would hide the real one. */
const ipv4Addresses = async (hostname: string) =>
  (await resolveHostAddresses(hostname)).filter((address) => !address.includes(':'));

/** Days the page shows, which the extracted text can leave out. */
const shownDates = (html: string) => [
  ...new Set(html.match(/\b\d{1,2} (?:January|February|March|April|May|June|July|August|September|October|November|December) 20\d\d\b/g)),
];

/**
 * The approval check reads over plain HTTP, so a page that only answers the
 * browser is staged as a capture: the decision then uses what this run read.
 */
async function browserCapture(retrieved: RetrievedSource, url: string) {
  // The page alone: an attachment's text belongs to its own publisher.
  const page = await extractRetrievedDocument({ ...retrieved, linkedSources: undefined }, url, new URL(url).hostname);
  const $ = cheerio.load(retrieved.body);
  const references = $('main a[href]')
    .toArray()
    .map((link) => URL.parse($(link).attr('href') ?? '', url))
    .filter((link) => link?.protocol === 'https:' && link.hostname.endsWith('.gov.au') && !link.username)
    .map((link) => link!.href);
  return {
    pageTitle: page.title,
    pageText: page.text,
    references,
    capturedAt: retrieved.evidence.retrievedAt ?? new Date().toISOString(),
    capturedBy: 'Claude (agent)',
    requestedBy: 'Daniel Alkurdi',
    notes:
      "Read by the hand-started source reviews job on a GitHub-hosted runner, in the collector's headless Chromium with the declared Policai identity and robots.txt obeyed, after plain HTTP timed out or lost its connection. Linked documents are not part of the capture.",
    linkedDocuments: [],
  };
}

const list = (value?: string) => (value ?? '').split(',').map((item) => item.trim()).filter(Boolean);
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const pause = () => new Promise((resolve) => setTimeout(resolve, SAME_HOST_PAUSE_MS));

async function main() {
  const { values } = cliRun(parseCli('npm run read:review-sources --', FLAGS, process.argv.slice(2)));
  const ids = list(values.ids);
  const pending = (await getSourceReviews()).filter((review) => review.status === 'pending_review');
  const unknown = ids.filter((id) => !pending.some((review) => review.id === id));
  if (unknown.length > 0) throw new Error(`Not a pending review: ${unknown.join(', ')}`);

  const targets: { url: string; review?: SourceReview }[] = [
    ...pending
      .filter((review) => ids.length === 0 || ids.includes(review.id))
      .map((review) => ({ url: review.sourceUrl, review })),
    ...list(values.urls).map((url) => ({ url: validateSourceUrl(url).canonicalUrl })),
  ];

  // One gate for the run: it paces each host, obeys robots.txt and refuses the
  // hosts whose refusal the watch list records.
  const gate = createRegisterAuditGate();
  const browser = createBrowserFetch();
  const read = new Map<string, Promise<RetrievedSource>>();
  const onlyInBrowser = new Set<string>();
  const readPage = (url: string, sourceId?: string) => {
    const known = read.get(url);
    if (known) return known;
    const source =
      (sourceId ? getSourceById(sourceId) : undefined) ??
      WATCH_SOURCES.find((candidate) => sourceUrlsEqual(candidate.url, url));
    const inBrowser = () =>
      retrieveSource(url, { gate, fetchImpl: browser.fetchImpl, transport: 'browser', timeoutMs: BROWSER_TIMEOUT_MS });
    const page =
      source?.fetchStrategy === 'browser' && sourceUrlsEqual(source.url, url)
        ? inBrowser()
        : retrieveSource(url, { gate, resolveHost: ipv4Addresses }).catch((error) => {
            // A dropped connection is tried once in the browser, as the
            // collector does. A refusal is never retried another way.
            if (!RETRY_IN_BROWSER.has(classifyFailure(error).cls)) throw error;
            console.log(`  plain HTTP failed (${message(error)}), trying the browser: ${url}`);
            onlyInBrowser.add(url);
            return inBrowser();
          });
    read.set(url, page);
    return page;
  };

  const pages = [];
  try {
    for (const { url, review } of targets) {
      const result: Record<string, unknown> = { url, reviewId: review?.id };
      try {
        const retrieved = await readPage(url, review?.linkedDevelopment?.sourceId);
        const document = await extractRetrievedDocument(retrieved, url, new URL(url).hostname);
        Object.assign(result, {
          title: document.title,
          publishedAt: document.publishedAt,
          shownDates: shownDates(String(retrieved.body)),
          evidence: retrieved.evidence,
          text: document.text,
        });
        if (review && (onlyInBrowser.has(url) || !review.sourceEvidence.contentHash)) {
          // A hand-written review has no fingerprint, so it can never be
          // approved. Staging it again records one and keeps its id.
          const staging = {
            url,
            entryKind: review.entryKind,
            targetRecordId: review.targetPolicyId ?? review.targetTimelineEventId,
            proposedRecord: (review.proposal?.proposedRecord ?? review.proposedRecord) as never,
            notes: review.notes,
          };
          await pause();
          const staged = onlyInBrowser.has(url)
            ? await handleStageSourceCapture({ ...staging, capture: await browserCapture(retrieved, url) })
            : await handleStageSourceUrl(staging);
          result.staged = staged.id;
        } else if (review) {
          result.unchangedSinceStaging = matchesRetrievedContent(retrieved, review.sourceEvidence.contentHash);
        }
      } catch (error) {
        result.error = message(error);
      }
      // The approval check opens the page again, so it runs only on a page that
      // answered.
      if (review && !result.error) {
        await pause();
        result.blockers = await handleShowSourceProposal({ id: review.id }).then(
          (proposal) => proposal.blockers,
          (error) => [message(error)],
        );
      }
      pages.push(result);
      const state = result.error ?? (result.staged ? 'staged' : result.unchangedSinceStaging === false ? 'changed since staging' : 'read');
      console.log(`- ${review?.id ?? 'extra page'}: ${state}\n  ${url}`);
      for (const blocker of (result.blockers as string[] | undefined) ?? []) console.log(`  blocked: ${blocker}`);
    }
  } finally {
    await browser.close();
  }
  await mkdir(values.out, { recursive: true });
  await writeFile(path.join(values.out, 'pages.json'), `${JSON.stringify(pages, null, 2)}\n`);
}

main().catch((error) => {
  console.error(message(error));
  process.exitCode = 1;
});
