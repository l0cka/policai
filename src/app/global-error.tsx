'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { themeInitScript } from '@/components/layout/theme-init';
import { SITE_NAME } from '@/lib/site-seo';

const recoveryStyles = `
:root {
  color-scheme: light dark;
  --bg: light-dark(#ffffff, #181a1d);
  --fg: light-dark(#17191c, #e6e8ea);
  --chrome: light-dark(#f4f5f6, #131517);
  --primary: light-dark(#1b6249, #7fd1a8);
  --primary-fg: light-dark(#ffffff, #0f1a15);
  --muted: light-dark(#f1f2f4, #22262a);
  --muted-fg: light-dark(#4a5159, #9aa0a6);
  --border: light-dark(#e2e5e8, #2a2e32);
  --ring: var(--primary);
  --rule: light-dark(#e2e5e8, #2a2e32);
}
:root[data-theme='light'] {
  color-scheme: light;
}
:root[data-theme='dark'] {
  color-scheme: dark;
}
* {
  box-sizing: border-box;
}
body {
  margin: 0;
  min-height: 100dvh;
  display: grid;
  place-items: center;
  background: var(--bg);
  color: var(--fg);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 0.9375rem;
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
}
main {
  width: 100%;
  max-width: 1240px;
  margin-inline: auto;
  padding: 4rem 1.5rem;
}
.eyebrow {
  margin: 0;
  font-size: 0.75rem;
  font-weight: 500;
  letter-spacing: 0.02em;
  color: var(--muted-fg);
}
h1 {
  margin: 0.5rem 0 0;
  font-size: 1.375rem;
  font-weight: 600;
  line-height: 1.2;
  letter-spacing: -0.015em;
}
h1:focus {
  outline: 2px solid var(--ring);
  outline-offset: 2px;
}
p {
  margin: 0.75rem 0 0;
  max-width: 42rem;
  color: var(--muted-fg);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
  margin-top: 1.5rem;
}
.button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  min-height: 2.25rem;
  padding: 0 0.875rem;
  border: 1px solid var(--primary);
  border-radius: 4px;
  background: var(--primary);
  color: var(--primary-fg);
  font: inherit;
  font-weight: 500;
  text-decoration: none;
  cursor: pointer;
}
.button:hover {
  opacity: 0.9;
}
.button:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: 2px;
}
@media (pointer: coarse) {
  .button {
    min-height: 2.75rem;
  }
}
.button-outline {
  border-color: var(--rule);
  background: transparent;
  color: var(--fg);
}
`;

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <html lang="en-AU" suppressHydrationWarning>
      <head>
        <title>{`Unexpected error · ${SITE_NAME}`}</title>
        <script dangerouslySetInnerHTML={{ __html: recoveryStyles }} />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <main>
          <div role="alert">
            <p className="eyebrow">Unexpected error</p>
            <h1 ref={headingRef} tabIndex={-1}>
              Something went wrong on this page.
            </h1>
            <p>
              An unexpected error interrupted this page. Trying again reloads it, and any
              filters you applied live in the address bar, so they survive the retry.
            </p>
            <div className="actions">
              <button type="button" className="button" onClick={retry}>
                Try again
              </button>
              <Link className="button button-outline" href="/">
                Return to the policy register
              </Link>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}