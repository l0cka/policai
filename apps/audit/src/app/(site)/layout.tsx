import type { ReactNode } from 'react';
import { SiteFrame } from '@/components/layout/SiteFrame';
import { getCurrentSession } from '@/lib/session';

export default async function SiteLayout({ children }: { children: ReactNode }) {
  let isSignedIn = false;
  try {
    isSignedIn = Boolean(await getCurrentSession());
  } catch {
    isSignedIn = false;
  }
  return <SiteFrame isSignedIn={isSignedIn}>{children}</SiteFrame>;
}
