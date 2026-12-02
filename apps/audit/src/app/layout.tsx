import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AuditFooter } from '@/components/layout/AuditFooter';
import { AuditHeader } from '@/components/layout/AuditHeader';
import { themeInitScript } from '@/components/layout/theme-init';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Policai Audit — Australian AI Obligation & Readiness Workspace',
    template: '%s · Policai Audit',
  },
  description:
    'Timestamped, SHA-256-provenanced Australian AI readiness packs, obligation evidence registers, and automated regulatory drift monitoring built on Policai.',
  icons: {
    icon: '/icon.svg',
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-AU" suppressHydrationWarning>
      <head>
        <script>{themeInitScript}</script>
      </head>
      <body>
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <AuditHeader />
        <main id="main-content" className="site-main">
          <div className="container">{children}</div>
        </main>
        <AuditFooter />
      </body>
    </html>
  );
}
