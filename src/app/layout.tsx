import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import { Header } from '@/components/layout/Header';
import { collectionStripProps } from '@/lib/collection-strip';
import { Footer } from '@/components/layout/Footer';
import { SectionNav } from '@/components/layout/SectionNav';
import { themeInitScript } from '@/components/layout/theme-init';
import { BackToTop } from '@/components/ui/back-to-top';
import { WebMcpTools } from '@/components/webmcp-tools';
import { getCollectionMeta, getPolicies } from '@/lib/data-service';
import {
  SITE_ATOM_FEEDS,
  SITE_DESCRIPTION,
  SITE_KEYWORDS,
  SITE_NAME,
  SITE_SOCIAL_DEFAULTS,
  SITE_TITLE,
  SITE_URL,
  siteJsonLd,
} from '@/lib/site-seo';
import { parseSourceUrl } from '@/lib/source-url';

const inter = localFont({
  src: '../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  variable: '--font-inter',
  weight: '100 900',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: SITE_TITLE,
    template: `%s · ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  keywords: [...SITE_KEYWORDS],
  metadataBase: parseSourceUrl(SITE_URL),
  // Do not set alternates.canonical here — Next merges layout metadata into
  // every route; a root canonical of "/" would wrongly tag child pages.
  // Same for openGraph title/url/description — keep only shared defaults.
  alternates: {
    types: {
      'application/atom+xml': [...SITE_ATOM_FEEDS],
    },
  },
  openGraph: SITE_SOCIAL_DEFAULTS.openGraph,
  twitter: SITE_SOCIAL_DEFAULTS.twitter,
  robots: {
    index: true,
    follow: true,
  },
};

// The phone bar sits on the bottom edge, so the page has to reach under the
// home indicator for `env(safe-area-inset-bottom)` to report it.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [collectionMeta, policies] = await Promise.all([getCollectionMeta(), getPolicies()]);

  return (
    <html
      lang="en-AU"
      className={inter.variable}
      suppressHydrationWarning
    >
      <head>
        <script>{themeInitScript}</script>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: siteJsonLd() }}
        />
      </head>
      <body className="antialiased flex min-h-screen flex-col bg-chrome">
        <WebMcpTools />
        <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-[100] focus:top-2 focus:left-2 focus:px-4 focus:py-2 focus:bg-primary focus:text-primary-foreground focus:rounded-md focus:text-sm focus:font-medium">
          Skip to content
        </a>
        <Header {...collectionStripProps(collectionMeta)} recordCount={policies.length} />
        <div className="flex flex-1 flex-col bg-background lg:my-2 lg:ml-60 lg:mr-2 lg:overflow-clip lg:rounded-[10px] lg:border lg:border-border">
          <SectionNav />
          <main id="main-content" tabIndex={-1} className="flex-1">{children}</main>
          <Footer collectedAt={collectionMeta.lastCollectedAt} />
        </div>
        <BackToTop />
      </body>
    </html>
  );
}
