import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import Link from 'next/link';
import Nav from './nav';
import { themeInitScript } from './theme-init';
import ThemeToggle from './theme-toggle';
import BackToTop from './back-to-top';
import FirstContactWebMcp from './first-contact-webmcp';
import { getPool } from '../lib/db';
import { getLastHealthyAt, headerStatus, type SourceHealthCounts } from '../lib/health-data';
import { getRadarSourceStats } from '../lib/radar-data';
import './globals.css';
import { auDate } from '../lib/au-date';
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL, pageMetadata, siteJsonLd } from '../lib/site-meta';

export const dynamic = 'force-dynamic';

const inter = localFont({
  src: '../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  variable: '--font-inter',
  weight: '100 900',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  ...pageMetadata({ description: SITE_DESCRIPTION, path: '/' }),
  title: { default: SITE_TITLE, template: `%s · ${SITE_NAME}` },
  alternates: { canonical: './' },
};

async function collectionStatus(): Promise<{ at: string | null; counts: SourceHealthCounts | null }> {
  try {
    const db = getPool();
    const [at, counts] = await Promise.all([getLastHealthyAt(db), getRadarSourceStats()]);
    return { at, counts };
  } catch {
    return { at: null, counts: null };
  }
}

function formatDataDate(value: string | null): string {
  if (!value) return 'Collection status unavailable';
  return `Data current to ${auDate(new Date(value), {
    timeZone: 'Australia/Sydney',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  })}`;
}

const FOOTER_GROUPS: Array<{
  label: string;
  inSidebar?: true;
  links: Array<[href: string, label: string, external?: 'external']>;
}> = [
  { label: 'Radar', inSidebar: true, links: [['/', 'Feed'], ['/this-week', 'This week'], ['/deadlines', 'Deadlines']] },
  { label: 'Reference', inSidebar: true, links: [['/sector', 'Sector'], ['/health', 'Source health']] },
  {
    label: 'About',
    links: [
      ['https://policai.org/methodology', 'Methodology'],
      ['https://github.com/l0cka/policai', 'GitHub', 'external'],
    ],
  },
];

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { at: dataCurrentAt, counts } = await collectionStatus();
  const dataCurrent = formatDataDate(dataCurrentAt);
  const status = headerStatus(counts, dataCurrentAt, new Date());
  const statusLink = (
    <Link
      href="/health"
      className="header-status"
      data-state={status.state}
      title={`${status.detail}. ${dataCurrent}`}
      aria-label={`Source health: ${[status.label, status.detail, dataCurrent].join('. ').toLowerCase()}.`}
    >
      <i aria-hidden="true" />
      <span>{status.label}</span>
    </Link>
  );

  return (
    <html lang="en-AU" className={inter.variable} suppressHydrationWarning>
      <head>
        <link rel="alternate" type="application/atom+xml" title="Policai A2J — Recent signals" href="/feed.xml" />
        <script>{themeInitScript}</script>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: siteJsonLd() }} />
      </head>
      <body>
        <FirstContactWebMcp />
        <a href="#main-content" className="sr-only skip-link">
          Skip to content
        </a>
        <Nav status={statusLink} />
        <div className="panel">
          <main id="main-content" tabIndex={-1}>{children}</main>
          <footer className="site-footer">
            <div className="footer-about">
              <p>
                A standing watch on Australian pro bono and access to justice. Every item links to the
                source it was collected from, and the collector&rsquo;s run history is public.
              </p>
              <p>{dataCurrent}</p>
              <ThemeToggle />
            </div>
            <nav aria-label="Footer" className="footer-groups">
              {FOOTER_GROUPS.map((group) => (
                <div key={group.label} className={group.inSidebar ? 'footer-in-sidebar' : undefined}>
                  <p className="footer-group-label">{group.label}</p>
                  {group.links.map(([href, label, external]) =>
                    href.startsWith('http') ? (
                      <a key={href} href={href} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                        {label}
                      </a>
                    ) : (
                      <Link key={href} href={href}>
                        {label}
                      </Link>
                    ),
                  )}
                </div>
              ))}
            </nav>
          </footer>
        </div>
        <BackToTop />
      </body>
    </html>
  );
}
