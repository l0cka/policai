import type { ReactNode } from 'react';
import { SiteFrame } from '@/components/layout/SiteFrame';
import { getBetaAccessState } from '@/lib/beta-session';
import { getCurrentSession } from '@/lib/session';

export default async function SiteLayout({ children }: { children: ReactNode }) {
  const betaState = await getBetaAccessState();
  let isSignedIn = false;
  if (!betaState.betaLocked) {
    try {
      isSignedIn = Boolean(await getCurrentSession());
    } catch {
      isSignedIn = false;
    }
  }
  return (
    <SiteFrame
      isSignedIn={isSignedIn}
      betaMode={betaState.betaMode}
      betaLocked={betaState.betaLocked}
    >
      {children}
    </SiteFrame>
  );
}
