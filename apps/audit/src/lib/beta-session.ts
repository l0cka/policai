import { cookies } from 'next/headers';
import {
  BETA_COOKIE_NAME,
  isBetaModeEnabled,
  verifyBetaCookieToken,
  type BetaEnvSource,
} from './beta-gate';

export interface BetaAccessState {
  betaMode: boolean;
  betaUnlocked: boolean;
  betaLocked: boolean;
}

export async function getBetaAccessState(
  env: BetaEnvSource = process.env,
): Promise<BetaAccessState> {
  const betaMode = isBetaModeEnabled(env);
  if (!betaMode) {
    return { betaMode: false, betaUnlocked: true, betaLocked: false };
  }
  let token: string | null = null;
  try {
    const cookieStore = await cookies();
    token = cookieStore.get(BETA_COOKIE_NAME)?.value ?? null;
  } catch {
    token = null;
  }
  const betaUnlocked = await verifyBetaCookieToken(token, env);
  return {
    betaMode: true,
    betaUnlocked,
    betaLocked: !betaUnlocked,
  };
}
