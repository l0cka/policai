import type { Jurisdiction } from '@/types';
import { frlAiInstrumentSearch } from '@/lib/legislation/frl-search';
import type { BillListId } from '@/lib/legislation/state-bill-lists';
import { hostOf, type Host } from './host';
import type { SourceIdentityException } from './identity';
import { REFUSED_FROM_GITHUB } from './refused-from-github';
import { STATE_AND_TERRITORY_WATCH_SOURCES } from './sources-states';
import { DIRECTORY_WATCH_SOURCES } from './sources-directory';

/**
 * Watch-source registry — the official pages and feeds the collector monitors.
 *
 * Sources verified 2026-07-20 against the collector's own retrieval pipeline
 * (targeted dry runs). `rss` sources are parsed as RSS/Atom feeds;
 * `html-index` sources are scraped for announcement links; `document`
 * sources are watched for content-hash changes. Hosts that reject plain
 * HTTP clients (GovCMS behind Akamai, APH, AWS WAF fronted state sites)
 * are marked fetchStrategy 'browser'. Their html-index pages and discovered
 * candidate pages are retrieved through the self-hosted Firecrawl stack first, falling through
 * to the headless browser when Firecrawl can't serve the page; every other
 * source still falls back to the browser when the plain retriever fails.
 * The collector tolerates per-source failures and reports them in
 * meta.json.
 */


/** Register JSON searches: each row names and dates a law, so its title and date are kept. */
export type SourceKind = 'html-index' | 'rss' | 'document' | 'frl-search' | 'sa-salt-search' | 'vic-bill-search' | 'bill-list';

export function isRegisterSearch(kind: SourceKind): boolean {
  return kind === 'frl-search' || kind === 'sa-salt-search' || kind === 'vic-bill-search' || kind === 'bill-list';
}
export type SourceCategory = 'government' | 'regulator' | 'court';
export type ManualBecause =
  | 'identity_refused'
  | 'bot_blocked'
  | 'robots_disallowed'
  | 'not_found'
  | 'host_unavailable';

/**
 * A reviewed decision to track a source by hand. Only a merged change to
 * this record takes a source out of the automatic inventory; the collector
 * never does it. `await_allowlist` is used only where an allow-list request
 * has a written reply.
 */
export interface ManualDecision {
  mode: 'manual';
  because: ManualBecause;
  decision: 'manual' | 'await_allowlist';
  /** YYYY-MM-DD the decision was taken. */
  since: string;
  decidedBy: string;
  evidence: string;
  /** The refusing host when it is not the source's own, such as a linked document's. */
  blockedHost?: string;
}

export type SourceAutomation = 'automatic' | ManualDecision;
export type SourceFetchStrategy = 'http' | 'browser';

export interface WatchSource {
  id: string;
  name: string;
  /** The publishing body in `data/bodies.json`; `validate:data` resolves it. */
  bodyId: string;
  jurisdiction: Jurisdiction;
  category: SourceCategory;
  url: string;
  kind: SourceKind;
  schedule: 'daily' | 'weekly';
  enabled: boolean;
  automation: SourceAutomation;
  /**
   * 'browser' skips the plain HTTP client — for hosts known to reject
   * non-browser clients. An html-index page and discovered candidate pages try the self-hosted
   * Firecrawl stack first and fall through to the headless browser directly
   * when Firecrawl can't serve the page. The default 'http' path still
   * falls back to the browser on failure.
   */
  fetchStrategy?: SourceFetchStrategy;
  /** For a 'bill-list' source: which state bill list reader parses it (`@/lib/legislation/state-bill-lists`). */
  billList?: BillListId;
  /**
   * Time-boxed permission to retrieve without the declared Policai identity
   * (see `./identity`). Expires at the START of `until` (Australia/Sydney).
   * Only the exact source origin is exempt; candidates use the scoped browser,
   * never Firecrawl while this field remains. A refusal after expiry is a
   * normal source failure.
   */
  identityException?: SourceIdentityException;
  /**
   * Minimum number of usable entries expected from an index/feed response.
   * A structurally valid RSS/Atom feed may otherwise be legitimately empty.
   * Set this only when the official source is expected to retain current
   * entries and zero items therefore indicates a broken or degraded feed.
   */
  minimumItemCount?: number;
  emptyStatePattern?: RegExp;
  /**
   * For feeds and indexes whose item titles do not reliably carry the signal
   * (Hansard debate titles name the bill; AFP publications are mostly not AI).
   * Items are kept when their title matches `titlePattern`; after the page is
   * fetched, a candidate counts as relevant only with at least
   * `minAiMentions` explicit AI mentions in its body. Classification stays
   * deterministic and capped, so every detection still needs review.
   */
  bodyRelevance?: {
    titlePattern: RegExp;
    minAiMentions: number;
  };
  critical?: boolean;
  /**
   * YYYY-MM-DD the source was admitted through an admission PR. Its first
   * completed index or feed check marks the current items seen and emits no
   * developments, so a new source cannot flood the review queue.
   */
  admittedAt?: string;
  notes?: string;
}

export const WATCH_SOURCES: WatchSource[] = [
  // --- Federal: policy owners ---
  {
    id: 'pm-media',
    name: 'Prime Minister of Australia — media',
    bodyId: 'pmc',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.pm.gov.au/media',
    kind: 'html-index',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    critical: true,
    notes:
      'Whole-of-government announcements, including cross-portfolio AI policy decisions.',
  },
  {
    id: 'pmc-office-ai',
    name: 'Department of the Prime Minister and Cabinet — Office of AI',
    bodyId: 'pmc',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.pmc.gov.au/domestic-policy/office-ai',
    kind: 'document',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    critical: true,
    notes:
      'Directly tracks the Office of AI mandate and national standards implementation; PMC serves an empty shell to plain HTTP clients, so the page is rendered in the headless browser.',
  },
  {
    id: 'pmc-rapid-review-ai-cyber',
    name: 'PM&C — Rapid review into AI-driven cyber incident arrangements',
    bodyId: 'pmc',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.pmc.gov.au/domestic-policy/rapid-review-australian-government-arrangements-ai-driven-cyber-incident',
    kind: 'document',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    critical: true,
    notes:
      'Direct document watch for the 24 September 2026 PM&C rapid review page (outside /office-ai). Sibling domestic-policy pages are not discovered by pmc-office-ai. PMC Imperva often blocks plain HTTP; use the headless browser like pmc-office-ai. Companion ToR resource: https://www.pmc.gov.au/resources/terms-reference-rapid-review-australian-government-arrangements-ai-driven-cyber-incident.',
  },
  {
    id: 'industry-ai-publications',
    name: 'Department of Industry — AI publications',
    bodyId: 'disr',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.industry.gov.au/publications?pub-topic=2963',
    kind: 'html-index',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    critical: true,
    notes:
      'AI-topic filtered publications index (Drupal views table) for formal policy, standards, frameworks and agreements; GovCMS rejects plain HTTP clients.',
  },
  {
    id: 'industry-ministers-media',
    name: 'Industry, Science and Resources ministers — media centre',
    bodyId: 'disr',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.minister.industry.gov.au/feed/all/all/rss.xml',
    kind: 'rss',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    critical: true,
    notes:
      'Official all-ministers RSS feed covering AI announcements, international agreements and infrastructure commitments; GovCMS rejects plain HTTP clients.',
  },
  {
    id: 'dta-media',
    name: 'Digital Transformation Agency — media releases',
    bodyId: 'dta',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.dta.gov.au/news-and-blogs/latest/feed/news_item',
    kind: 'rss',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    critical: true,
    notes:
      'Official DTA news RSS feed; GovCMS/Akamai rejects plain HTTP clients.',
  },
  {
    id: 'digital-gov-ai',
    name: 'digital.gov.au — AI in government policy hub',
    bodyId: 'dta',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.digital.gov.au/policy/ai',
    kind: 'html-index',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    critical: true,
    notes: 'GovCMS/Akamai rejects plain HTTP clients.',
  },
  {
    id: 'disr-news',
    name: 'Department of Industry, Science and Resources — news',
    bodyId: 'disr',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.industry.gov.au/news',
    kind: 'html-index',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'Departmental news and media-release index; GovCMS rejects plain HTTP clients.',
  },
  {
    id: 'naic-news',
    name: 'National AI Centre — news and insights',
    bodyId: 'disr',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.ai.gov.au/news-and-insights',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'The page is now a curated hub rather than a dated index, so it is watched for content changes; GovCMS/Akamai rejects plain HTTP clients.',
  },
  {
    id: 'finance-news',
    name: 'Department of Finance — news (APS AI Plan, GovAI)',
    bodyId: 'finance',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.finance.gov.au/about-us/news',
    kind: 'html-index',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes: 'GovCMS/Akamai rejects plain HTTP clients.',
  },
  {
    id: 'agd-news',
    name: "Attorney-General's Department — news (copyright & AI)",
    bodyId: 'agd',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.ag.gov.au/about-us/news-and-media',
    kind: 'html-index',
    schedule: 'weekly',
    enabled: false,
    automation: {
      mode: 'manual',
      because: 'not_found',
      decision: 'manual',
      since: '2026-07-20',
      decidedBy: 'Daniel',
      evidence:
        'The departmental news index now returns 404 and no successor page is published (verified 2026-07-20); portfolio announcements are covered by agd-ministers-media.',
    },
  },
  {
    id: 'agd-ministers-media',
    name: "Attorney-General's portfolio ministers — media centre",
    bodyId: 'agd',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://ministers.ag.gov.au/media-centre',
    kind: 'html-index',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'Whole-of-government AI safety, privacy, copyright and automated-decision announcements; the host rejects plain HTTP clients.',
  },
  {
    id: 'treasury-publications',
    name: 'Treasury — publications (digital competition, consumer law)',
    bodyId: 'treasury',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://treasury.gov.au/publication',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: {
      mode: 'manual',
      because: 'robots_disallowed',
      decision: 'manual',
      since: '2026-11-30',
      decidedBy: 'Daniel',
      evidence:
        'https://treasury.gov.au/robots.txt disallows /publication and /publication? for User-agent: * (verified 2026-11-30; collector failing with robots_disallowed since 2026-11-18). Tracked by hand.',
    },
    notes:
      'Digital competition and consumer-law publications; the index markup exposes no extractable entries, so the page is watched for content changes.',
  },
  {
    id: 'csiro-news',
    name: 'CSIRO — news (Data61, AI research)',
    bodyId: 'csiro',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.csiro.au/en/news',
    kind: 'html-index',
    schedule: 'weekly',
    enabled: true,
    automation: REFUSED_FROM_GITHUB,
  },
  {
    id: 'cyber-news',
    name: 'Australian Cyber Security Centre — news',
    bodyId: 'asd',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.cyber.gov.au/news',
    kind: 'html-index',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    notes:
      'ASD/ACSC news index covering AI cyber guidance and joint statements.',
  },
  {
    id: 'apsc-latest-news',
    name: 'Australian Public Service Commission — latest news',
    bodyId: 'apsc',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.apsc.gov.au/latest-news',
    kind: 'html-index',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'APS-wide AI workforce, recruitment, capability and governance guidance; the host rejects plain HTTP clients.',
  },
  {
    id: 'anao-performance-audits',
    name: 'Australian National Audit Office — performance audit reports',
    bodyId: 'anao',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.anao.gov.au/pubs/performance-audit?items_per_page=120&page=0',
    kind: 'html-index',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'Commonwealth governance audits, including agency use and oversight of AI; the host rejects plain HTTP clients.',
  },
  {
    id: 'senate-ai-data-centres',
    name: 'Senate inquiry — artificial intelligence and data centres',
    bodyId: 'aph',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.aph.gov.au/Parliamentary_Business/Committees/Senate/Environment_and_Communications/AIdatacentres48P',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'Tracks inquiry milestones, submissions and the report due in November 2026; APH returns 403 to plain HTTP clients.',
  },
  {
    id: 'senate-new-inquiries',
    name: 'Australian Senate — new committee inquiries',
    bodyId: 'aph',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.aph.gov.au/senate/rss/new_inquiries',
    kind: 'rss',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    notes:
      'Official Senate RSS feed for newly referred inquiries, including AI and data-centre scrutiny.',
  },
  {
    id: 'senate-reports',
    name: 'Australian Senate — committee reports tabled',
    bodyId: 'aph',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.aph.gov.au/senate/rss/reports',
    kind: 'rss',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    notes:
      'Official Senate RSS feed for committee reports and policy recommendations.',
  },
  {
    id: 'house-new-inquiries',
    name: 'House of Representatives — new committee inquiries',
    bodyId: 'aph',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.aph.gov.au/Parliamentary_Business/Committees/House/Current_Inquiries',
    kind: 'document',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'Current House committee inquiries listing. The old /house/rss/house_inquiries endpoint still serves valid RSS but has carried zero items while the senate feed retains 33 current referrals — an abandoned husk, verified 2026-08-08. The HTML listing is behind APH bot protection, so retrieval goes through the browser path. The listing markup exposes no extractable entries to the allow-listed structures, so the page is watched for content changes instead, like nsw-sc-practice-notes.',
  },
  {
    id: 'joint-new-inquiries',
    name: 'Parliamentary joint committees — new inquiries',
    bodyId: 'aph',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.aph.gov.au/Parliamentary_Business/Committees/Joint/Current_Inquiries',
    kind: 'document',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'Current joint-committee inquiries listing. The old /house/rss/joint_inquiries endpoint serves valid but permanently empty RSS, verified 2026-08-08 — same abandoned husk as house-new-inquiries. HTML listing is bot-protected, so retrieval goes through the browser path. The listing markup exposes no extractable entries to the allow-listed structures, so the page is watched for content changes instead, like nsw-sc-practice-notes.',
  },
  {
    id: 'aph-bills-digests',
    name: 'Parliamentary Library — bills digests',
    bodyId: 'aph',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://parlinfo.aph.gov.au/parlInfo/feeds/rss.w3p;adv=yes;orderBy=date-eFirst;page=0;query=Date%3AthisYear%20Dataset%3Abillsdgs;resCount=100',
    kind: 'rss',
    schedule: 'weekly',
    enabled: true,
    automation: {
      mode: 'manual',
      because: 'bot_blocked',
      decision: 'manual',
      since: '2026-10-22',
      decidedBy: 'Daniel',
      evidence:
        'parlinfo.aph.gov.au returns an Azure WAF 403 to both plain HTTP and headless Chromium under the declared identity (probed from Argus 2026-10-22). Decided 2026-10-22: tracked by hand.',
    },
    fetchStrategy: 'browser',
    notes:
      'Official ParlInfo feed of Parliamentary Library bills digests — the leading indicator for bills before parliament, including AI legislation; APH rejects plain HTTP clients.',
  },
  {
    id: 'aph-hansard-bill-debates',
    name: 'Hansard — bill debates discussing AI',
    bodyId: 'aph',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://parlinfo.aph.gov.au/parlInfo/feeds/rss.w3p;adv=yes;orderBy=date-eFirst;page=0;query=%22artificial%20intelligence%22%20Date%3AthisYear%20Dataset%3Ahansardr,hansards;resCount=100',
    kind: 'rss',
    schedule: 'weekly',
    enabled: true,
    automation: {
      mode: 'manual',
      because: 'bot_blocked',
      decision: 'manual',
      since: '2026-10-22',
      decidedBy: 'Daniel',
      evidence:
        'parlinfo.aph.gov.au returns an Azure WAF 403 to both plain HTTP and headless Chromium under the declared identity (probed from Argus 2026-10-22). Decided 2026-10-22: tracked by hand.',
    },
    fetchStrategy: 'browser',
    bodyRelevance: {
      titlePattern: /^(?:Federation Chamber : )?BILLS : /,
      minAiMentions: 10,
    },
    notes:
      'House and Senate Hansard items matching "artificial intelligence" in full text, restricted to bill debates. Debate titles name the bill, not AI, so relevance is 10+ explicit AI mentions in the speech body (set 2026-09-23 from a probe of 40 debates: incidental mentions ran 1–9, substantive AI debates 10–27). APH rejects plain HTTP clients.',
  },
  {
    id: 'legislation-whats-new',
    name: 'Federal Register of Legislation — new AI instruments',
    bodyId: 'opc',
    jurisdiction: 'federal',
    category: 'government',
    url: frlAiInstrumentSearch(),
    kind: 'frl-search',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    notes:
      'Full-text search of the register API for legislative instruments whose text uses AI terms, newest as made first. Replaced the what’s-new title scrape on 2026-10-22: it read about 99 rows a day but instrument titles rarely name AI, so it never kept a candidate. The API answers plain HTTP. See src/lib/legislation/frl-search.ts for the relevance cut.',
  },
  {
    id: 'agd-consultations',
    name: "Attorney-General's Department — consultation hub",
    bodyId: 'agd',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://consultations.ag.gov.au/',
    kind: 'html-index',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'Open consultations on copyright and AI, automated decision-making and privacy reform — policy signals months before announcements.',
  },
  {
    id: 'industry-consultations',
    name: 'Department of Industry — consultation hub',
    bodyId: 'disr',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://consult.industry.gov.au/',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'Open DISR consultations, including AI regulatory proposals; the hub markup exposes no extractable entries, so the page is watched for content changes.',
  },
  {
    id: 'treasury-consultations',
    name: 'Treasury — consultation hub',
    bodyId: 'treasury',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://consult.treasury.gov.au/',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'Open Treasury consultations, including digital competition and consumer-law reform; the hub markup exposes no extractable entries, so the page is watched for content changes.',
  },
  {
    id: 'aemc-media',
    name: 'Australian Energy Market Commission — media releases',
    bodyId: 'aemc',
    jurisdiction: 'federal',
    category: 'regulator',
    url: 'https://www.aemc.gov.au/news-centre/media-releases',
    kind: 'html-index',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    notes:
      'Energy-market rules and standards affecting large AI and data-centre loads (Drupal views table).',
  },
  {
    id: 'homeaffairs-media-releases',
    name: 'Department of Home Affairs — news',
    bodyId: 'homeaffairs',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.homeaffairs.gov.au/news-media/archive',
    kind: 'html-index',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    admittedAt: '2026-11-26',
    notes:
      'The media-releases page returns 404 since the site moved its news to /news-media/archive (SharePoint; the list renders in the browser). With the scheme-free identity of 26 Nov 2026 the host answers HTTP 200; the old Akamai 403 is gone.',
  },
  {
    id: 'afp-publications',
    name: 'Australian Federal Police — publications',
    bodyId: 'afp',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.afp.gov.au/news-centre?field_article_type_target_id=10',
    kind: 'html-index',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    admittedAt: '2026-11-02',
    bodyRelevance: {
      titlePattern: /./,
      minAiMentions: 10,
    },
    notes:
      'News centre filtered to publications. 200 under the declared identity (probed 2026-11-02); robots.txt allows /news-centre; rss.xml returns 401, so there is no feed, and sitemap.xml returns 404. Most publications are not about AI, so relevance is 10+ explicit AI mentions in the body (set 2026-11-02 from a probe: AI pages 58 and 151 mentions, 17 non-AI pages 0, highest other pages about 6).',
  },
  {
    id: 'afp-ai-transparency-statement',
    name: 'Australian Federal Police — AI transparency statement',
    bodyId: 'afp',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.afp.gov.au/news-centre/feature/artificial-intelligence-ai-transparency-statement',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    admittedAt: '2026-11-02',
    notes:
      'Revised in place and not surfaced as new in a listing, so the page is fingerprinted. 200 under the declared identity (probed 2026-11-02); robots.txt allows /news-centre; rss.xml returns 401 and sitemap.xml returns 404.',
  },
  // --- Federal: regulators ---
  {
    id: 'oaic-media',
    name: 'OAIC — media centre',
    bodyId: 'oaic',
    jurisdiction: 'federal',
    category: 'regulator',
    url: 'https://www.oaic.gov.au/news/media-centre',
    kind: 'html-index',
    schedule: 'daily',
    enabled: true,
    automation: REFUSED_FROM_GITHUB,
    notes: 'The OAIC RSS feed omits item links, so scrape the index instead.',
  },
  {
    id: 'accc-rss',
    name: 'ACCC — media releases',
    bodyId: 'accc',
    jurisdiction: 'federal',
    category: 'regulator',
    url: 'https://www.accc.gov.au/rss/media_releases.xml',
    kind: 'rss',
    schedule: 'daily',
    enabled: true,
    automation: REFUSED_FROM_GITHUB,
  },
  {
    id: 'apra-rss',
    name: 'APRA — news',
    bodyId: 'apra',
    jurisdiction: 'federal',
    category: 'regulator',
    url: 'https://www.apra.gov.au/rss.xml',
    kind: 'rss',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
  },
  {
    id: 'asic-newsroom',
    name: 'ASIC — newsroom',
    bodyId: 'asic',
    jurisdiction: 'federal',
    category: 'regulator',
    url: 'https://asic.gov.au/newsroom',
    kind: 'html-index',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'The newsroom list is client-rendered, so it is retrieved through the headless browser.',
  },
  {
    id: 'acma-media',
    name: 'ACMA — media releases',
    bodyId: 'acma',
    jurisdiction: 'federal',
    category: 'regulator',
    url: 'https://www.acma.gov.au/media-releases',
    kind: 'html-index',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'Communications and media regulation, including misinformation, deepfakes and online platforms; GovCMS rejects plain HTTP clients.',
  },
  {
    id: 'tga-media',
    name: 'TGA — media releases',
    bodyId: 'tga',
    jurisdiction: 'federal',
    category: 'regulator',
    url: 'https://www.tga.gov.au/news/media-releases',
    kind: 'html-index',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'Therapeutic goods regulation, including AI as a medical device and software-as-medical-device guidance; GovCMS rejects plain HTTP clients.',
  },
  {
    id: 'ipa-news',
    name: 'IP Australia — news',
    bodyId: 'ipaustralia',
    jurisdiction: 'federal',
    category: 'regulator',
    url: 'https://www.ipaustralia.gov.au/about-us/news-and-community/news',
    kind: 'html-index',
    schedule: 'weekly',
    enabled: true,
    automation: {
      mode: 'manual',
      because: 'host_unavailable',
      decision: 'manual',
      since: '2026-12-15',
      decidedBy: 'Daniel',
      evidence:
        'www.ipaustralia.gov.au serves an incomplete TLS certificate chain (leaf cert CN=ipaustralia.gov.au without its DigiCert Global G2 TLS RSA SHA256 2020 CA1 intermediate), causing net::ERR_CERT_AUTHORITY_INVALID in headless Chromium and OpenSSL verify error 21 across 29 consecutive checks since 2026-11-18 (#829). Tracked by hand until the host fixes its certificate chain.',
    },
    fetchStrategy: 'browser',
    notes:
      'Intellectual property practice at the AI interface — AI-assisted inventions, examination practice and copyright signals.',
  },
  {
    id: 'dcceew-news',
    name: 'Department of Climate Change, Energy, the Environment and Water — news and publications',
    bodyId: 'dcceew',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://www.dcceew.gov.au/about/news',
    kind: 'html-index',
    schedule: 'weekly',
    enabled: true,
    automation: {
      mode: 'manual',
      because: 'robots_disallowed',
      decision: 'manual',
      since: '2026-12-15',
      decidedBy: 'Daniel',
      evidence:
        'https://www.dcceew.gov.au/robots.txt disallows /about/news, /about/news/all* and /about/publications for User-agent: * (verified 2026-12-15 UTC; collector failing with robots_disallowed across 13 consecutive checks since 2026-12-04, #982). Tracked by hand.',
    },
    admittedAt: '2026-12-04',
  },
  {
    id: 'australian-defence-force-financial-rss',
    name: 'Australian Defence Force Financial Services Consumer Centre — RSS',
    bodyId: 'australian-defence-force-financial',
    jurisdiction: 'federal',
    category: 'government',
    url: 'https://adfconsumer.gov.au/feed',
    kind: 'rss',
    schedule: 'weekly',
    enabled: true,
    automation: {
      mode: 'manual',
      because: 'not_found',
      decision: 'manual',
      since: '2026-12-15',
      decidedBy: 'Daniel',
      evidence:
        'https://adfconsumer.gov.au/ permanently 301-redirects to https://www.defence.gov.au/adf-members-families/personal-finances/adffscc/, and /feed redirects through .../adffscc/feed to the HTML landing page https://www.defence.gov.au/adf-members-families/ with no RSS feed remaining (verified 2026-12-15 UTC; failing across 6 consecutive checks since 2026-12-10, #1029). Tracked by hand.',
    },
    admittedAt: '2026-12-04',
  },
  {
    id: 'fwc-news',
    name: 'Fair Work Commission — news and media',
    bodyId: 'fwc',
    jurisdiction: 'federal',
    category: 'regulator',
    url: 'https://www.fwc.gov.au/about-us/news-and-media',
    kind: 'html-index',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'Workplace-relations decisions and guidance touching AI in hiring, monitoring and workplace change.',
  },
  {
    id: 'teqsa-news',
    name: 'TEQSA — latest news',
    bodyId: 'teqsa',
    jurisdiction: 'federal',
    category: 'regulator',
    url: 'https://www.teqsa.gov.au/latest-news',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'Higher-education regulation including generative AI and academic integrity; the news index markup exposes no extractable entries, so the page is watched for content changes.',
  },
  {
    id: 'aec-media',
    name: 'AEC — media releases',
    bodyId: 'aec',
    jurisdiction: 'federal',
    category: 'regulator',
    url: 'https://www.aec.gov.au/media/media-releases.htm',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'Electoral communications and AI/deepfake guidance; the legacy index markup exposes no extractable entries, so the page is watched for content changes.',
  },
  {
    id: 'esafety-media',
    name: 'eSafety Commissioner — media releases',
    bodyId: 'esafety',
    jurisdiction: 'federal',
    category: 'regulator',
    url: 'https://www.esafety.gov.au/newsroom/media-releases',
    kind: 'html-index',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes: 'GovCMS/Akamai rejects plain HTTP clients.',
  },
  {
    id: 'pc-media',
    name: 'Productivity Commission — media releases',
    bodyId: 'pc',
    jurisdiction: 'federal',
    category: 'regulator',
    url: 'https://www.pc.gov.au/media-speeches/media-releases',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    notes:
      'Inquiry milestones including the digital-economy and AI stream; the redesigned site exposes no extractable index entries, so the page is watched for content changes.',
  },
  {
    id: 'ahrc-media',
    name: 'Australian Human Rights Commission — media centre',
    bodyId: 'ahrc',
    jurisdiction: 'federal',
    category: 'regulator',
    url: 'https://humanrights.gov.au/about-us/media-centre',
    kind: 'html-index',
    schedule: 'daily',
    enabled: true,
    automation: REFUSED_FROM_GITHUB,
    fetchStrategy: 'browser',
    notes: 'The host rejects plain HTTP clients.',
  },
  // --- Courts ---
  {
    id: 'fcfcoa-practice-directions',
    name: 'Federal Circuit and Family Court — practice directions',
    bodyId: 'fcfcoa',
    jurisdiction: 'federal',
    category: 'court',
    url: 'https://www.fcfcoa.gov.au/resources/practice-directions',
    kind: 'html-index',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'Practice directions index, including the court’s AI practice direction. Rendered listing checked 2026-09-23: 15 entries extracted.',
  },
  {
    id: 'fedcourt-practice-notes',
    name: 'Federal Court — practice notes',
    bodyId: 'fedcourt',
    jurisdiction: 'federal',
    category: 'court',
    url: 'https://www.fedcourt.gov.au/law-and-practice/practice-documents/practice-notes',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: REFUSED_FROM_GITHUB,
    fetchStrategy: 'browser',
    notes:
      'Practice notes including generative-AI usage directions; the directory markup exposes no extractable entries, so the page is watched for content changes. The host rejects plain HTTP clients.',
  },
  {
    id: 'art-practice-directions',
    name: 'Administrative Review Tribunal — practice directions',
    bodyId: 'art',
    jurisdiction: 'federal',
    category: 'court',
    url: 'https://www.art.gov.au/help-and-resources/professionals-and-practitioners/practice-directions-and-other-guidance',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    fetchStrategy: 'browser',
    notes:
      'The federal merits-review tribunal, successor to the AAT and a likely venue for automated-decision-making guidance. The host resets plain HTTP/2 clients, so retrieval goes through the browser path.',
  },
  {
    id: 'ncat-procedural-directions',
    name: 'NCAT — procedural directions and guidelines',
    bodyId: 'ncat',
    jurisdiction: 'nsw',
    category: 'court',
    url: 'https://ncat.nsw.gov.au/publications-and-resources/procedural-directions-and-guidelines.html',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: REFUSED_FROM_GITHUB,
    fetchStrategy: 'browser',
    notes:
      'NSW Civil and Administrative Tribunal directions index. Its entries are PDF links the index extractor cannot read, so the page is watched for content changes. Checked 2026-09-23.',
  },
  {
    id: 'qcat-practice-directions',
    name: 'QCAT — practice directions',
    bodyId: 'qcat',
    jurisdiction: 'qld',
    category: 'court',
    url: 'https://www.qcat.qld.gov.au/resources/practice-directions',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: REFUSED_FROM_GITHUB,
    fetchStrategy: 'browser',
    notes:
      'Queensland Civil and Administrative Tribunal practice directions, watched for content changes. Checked 2026-09-23. VCAT practice notes link more than eight documents and cannot be watched this way; SACAT and ACAT listing URLs are unverified. NTCAT procedural directions are now watched directly (ntcat-procedural-directions).',
  },
  {
    id: 'wa-sc-practice-directions',
    name: 'WA Supreme Court — practice directions',
    bodyId: 'wa-supreme-court',
    jurisdiction: 'wa',
    category: 'court',
    url: 'https://www.supremecourt.wa.gov.au/P/practice_directions.aspx',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    notes:
      'Consolidated practice directions index, watched for content changes. Plain HTTP verified 2026-08-08.',
  },
  {
    id: 'sa-courts-news',
    name: 'SA Courts Administration Authority — news',
    bodyId: 'sa-courts',
    jurisdiction: 'sa',
    category: 'court',
    url: 'https://www.courts.sa.gov.au/feed',
    kind: 'rss',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    notes:
      'CAA announcements feed. Carried the December 2025 guidelines on generative AI in South Australian litigation (in force 1 January 2026), which pre-dated this source and were missed. Plain HTTP RSS verified 2026-08-08.',
  },
  {
    id: 'act-sc-practice-directions',
    name: 'ACT Supreme Court — practice directions',
    bodyId: 'act-courts',
    jurisdiction: 'act',
    category: 'court',
    url: 'https://www.courts.act.gov.au/supreme/law-and-practice/practice-notes-and-directions-and-notices-to-practitioners/practice-directions',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: REFUSED_FROM_GITHUB,
    notes:
      'Practice directions index, watched for content changes. Plain HTTP verified 2026-08-08.',
  },
  {
    id: 'tas-sc-practice-directions',
    name: 'Tasmanian Supreme Court — practice directions',
    bodyId: 'tas-supreme-court',
    jurisdiction: 'tas',
    category: 'court',
    url: 'https://www.supremecourt.tas.gov.au/publications/directions',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    notes:
      'Practice directions index only (/publications/directions). Circulars to practitioners, including Circular No. 14 of 2026 on generative AI, are published at /publications/circulars-to-practitioners and are watched by tas-sc-circulars. Plain HTTP verified 2026-08-08.',
  },
  {
    id: 'tas-sc-circulars',
    name: 'Tasmanian Supreme Court — circulars to practitioners',
    bodyId: 'tas-supreme-court',
    jurisdiction: 'tas',
    category: 'court',
    url: 'https://www.supremecourt.tas.gov.au/publications/circulars-to-practitioners',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    notes:
      'Circulars to practitioners index, watched for content changes. Practice directions stay on tas-sc-practice-directions, which does not list this page. Circular No. 14 of 2026 (AI Guidelines for Court Users, 21 October 2026) is linked from this page to the court asset host. Plain HTTP with the Policai identity returned the index on 2026-10-27.',
  },
  {
    id: 'nt-sc-practice-directions',
    name: 'NT Supreme Court — practice directions',
    bodyId: 'nt-supreme-court',
    jurisdiction: 'nt',
    category: 'court',
    url: 'https://supremecourt.nt.gov.au/lawyers/practice-directions',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: REFUSED_FROM_GITHUB,
    fetchStrategy: 'browser',
    notes:
      'Practice directions index, watched for content changes. The host returns 403 to plain HTTP clients, so retrieval goes through the browser path.',
  },
  {
    id: 'ntcat-procedural-directions',
    name: 'NTCAT — procedural directions',
    bodyId: 'ntcat',
    jurisdiction: 'nt',
    category: 'court',
    url: 'https://ntcat.nt.gov.au/publications?type=11',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    notes:
      'NT Civil and Administrative Tribunal procedural directions: a Drupal views listing with the type=11 practice-directions filter applied as a stable GET parameter. Titles carry no AI signal, so the page and its linked PDFs are watched for content changes instead of being parsed as an index. Plain HTTP verified 2026-09-24: the filtered list exposes exactly the three practice directions as linked PDFs (18 document links on the unfiltered publications list).',
  },
  {
    id: 'nsw-sc-practice-notes',
    name: 'NSW Supreme Court — practice notes',
    bodyId: 'nsw-supreme-court',
    jurisdiction: 'nsw',
    category: 'court',
    url: 'https://supremecourt.nsw.gov.au/practice-procedure/practice-notes0.html',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: REFUSED_FROM_GITHUB,
    notes:
      'Practice notes including the generative-AI practice note; the directory markup exposes no extractable entries, so the page is watched for content changes.',
  },
  {
    id: 'nsw-gazette-recent',
    name: 'NSW Government Gazette — recent issues',
    bodyId: 'nsw-pco',
    jurisdiction: 'nsw',
    category: 'government',
    url: 'https://gazette.nsw.gov.au/',
    kind: 'document',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    notes:
      'Official NSW Gazette register, server-rendered and open to plain HTTP clients since 1 July 2024. Recent issues such as “No 389 of 21 September 2026” carry no AI signal in their titles, so the listing is watched for content changes rather than parsed as an index. Plain HTTP verified 2026-09-24.',
  },
  {
    id: 'vic-sc-practice-notes',
    name: 'Victorian Supreme Court — practice notes',
    bodyId: 'vic-supreme-court',
    jurisdiction: 'vic',
    category: 'court',
    url: 'https://www.supremecourt.vic.gov.au/areas/legal-resources/practice-notes',
    kind: 'html-index',
    schedule: 'weekly',
    enabled: true,
    automation: REFUSED_FROM_GITHUB,
  },
  {
    id: 'qld-courts-news',
    name: 'Queensland Courts — news',
    bodyId: 'qld-courts',
    jurisdiction: 'qld',
    category: 'court',
    url: 'https://www.courts.qld.gov.au/newsroom/news',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: REFUSED_FROM_GITHUB,
    notes:
      'Court announcements including AI practice directions; the news index markup exposes no extractable entries, so the page is watched for content changes.',
  },
  {
    id: 'vcat-rss',
    name: 'VCAT — news feed',
    bodyId: 'vcat',
    jurisdiction: 'vic',
    category: 'court',
    url: 'https://www.vcat.vic.gov.au/news',
    kind: 'html-index',
    schedule: 'daily',
    enabled: true,
    automation: 'automatic',
    notes:
      'Victorian Civil and Administrative Tribunal news index, server-rendered. The sitewide RSS at /rss.xml was removed around 29 Oct 2026 (HTTP 404, and no replacement feed linked on 3 Nov 2026), so the index is read instead; it carries no dates, which each item page gives. Catches AI-related tribunal announcements rather than practice notes; the practice note itself is watched separately.',
  },
  {
    id: 'vcat-pnvcat11-generative-ai',
    name: 'VCAT — practice note PNVCAT11 (generative AI)',
    bodyId: 'vcat',
    jurisdiction: 'vic',
    category: 'court',
    url: 'https://www.vcat.vic.gov.au/documents/practice-note-pnvcat11-use-generative-artificial-intelligence',
    kind: 'document',
    schedule: 'weekly',
    enabled: true,
    automation: 'automatic',
    notes:
      'Direct-document monitor for the VCAT practice note on the use of generative artificial intelligence; the content hash covers the landing page and its single linked PDF, detecting edits or reissue of the note. Plain HTTP verified 2026-09-24.',
  },
  ...STATE_AND_TERRITORY_WATCH_SOURCES,
  ...DIRECTORY_WATCH_SOURCES,
];

/**
 * Hosts whose refusal of the declared identity has a reviewed decision,
 * mapped to the deciding source. Derived from the catalogue so it can never
 * drift from it; the collector neither requests these hosts nor counts a
 * linked document there as a failure.
 */
export function refusedHosts(
  sources: readonly WatchSource[],
): ReadonlyMap<Host, string> {
  const refused = new Map<Host, string>();
  for (const source of sources) {
    if (source.automation === 'automatic') continue;
    if (source.automation.because !== 'identity_refused') continue;
    if (!URL.canParse(source.url)) continue;
    const host = hostOf(new URL(source.url));
    if (!refused.has(host)) refused.set(host, source.id);
  }
  return refused;
}

export function getAutomaticSources(): WatchSource[] {
  return WATCH_SOURCES.filter((source) => source.enabled && source.automation === 'automatic');
}

export function getManualSources(): WatchSource[] {
  return WATCH_SOURCES.filter((source) => source.enabled && source.automation !== 'automatic');
}

export function getSourceById(id: string): WatchSource | undefined {
  return WATCH_SOURCES.find((source) => source.id === id);
}
