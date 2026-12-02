import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Policai Audit — Australian AI Obligation & Readiness Workspace',
  description:
    'Timestamped, SHA-256-provenanced Australian AI compliance packs, evidence registers, and automated regulatory drift monitoring built on Policai.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-AU">
      <body>
        <div className="audit-shell">
          <header className="audit-header">
            <Link href="/" className="audit-brand">
              Policai Audit
            </Link>
            <nav style={{ display: 'flex', flexWrap: 'wrap', gap: '1.25rem', fontSize: '0.9rem' }}>
              <Link href="/pack">Audit Packs</Link>
              <Link href="/workspaces">Workspaces</Link>
              <Link href="/login">Sign in</Link>
              <a href="https://policai.org" rel="noopener noreferrer">
                Public Register ↗
              </a>
            </nav>
          </header>
          <main>{children}</main>
          <footer className="audit-notice">
            Policai Audit provides structured source-evidence registers, audit-readiness templates,
            and cryptographic change alerts. It is general information and record-keeping
            infrastructure, not legal advice. Every obligation links to the primary official
            instrument and its verified SHA-256 fingerprint on{' '}
            <a href="https://policai.org" rel="noopener noreferrer">
              policai.org
            </a>
            .
          </footer>
        </div>
      </body>
    </html>
  );
}
