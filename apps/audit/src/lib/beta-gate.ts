export const BETA_COOKIE_NAME = 'policai_audit_beta';
export const BETA_COOKIE_TTL_SECONDS = 14 * 24 * 60 * 60;
const BETA_TOKEN_VERSION = 'beta-v1';

export type BetaEnvSource = Record<string, string | undefined>;

export interface BetaConfig {
  enabled: boolean;
  accessCode: string;
  cookieSecret: string;
  allowedEmails: readonly string[];
}

const TRUTHY_FLAGS = new Set(['1', 'true', 'yes', 'on']);

export function readBetaConfig(env: BetaEnvSource = process.env): BetaConfig {
  const rawMode = (env.AUDIT_BETA_MODE ?? '').trim().toLowerCase();
  const enabled = TRUTHY_FLAGS.has(rawMode);
  const accessCode = (env.AUDIT_BETA_ACCESS_CODE ?? '').trim();
  const cookieSecret = (env.AUDIT_BETA_COOKIE_SECRET ?? '').trim();
  const rawAllowlist = (env.AUDIT_BETA_ALLOWED_EMAILS ?? '').trim();
  const allowedEmails = rawAllowlist
    ? rawAllowlist
        .split(/[\s,;]+/)
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean)
    : [];

  return {
    enabled,
    accessCode,
    cookieSecret,
    allowedEmails,
  };
}

export function isBetaModeEnabled(env: BetaEnvSource = process.env): boolean {
  return readBetaConfig(env).enabled;
}

export function isBetaEmailAllowed(email: string, env: BetaEnvSource = process.env): boolean {
  const config = readBetaConfig(env);
  if (!config.enabled || config.allowedEmails.length === 0) return true;
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes('@')) return false;
  return config.allowedEmails.some((rule) => {
    if (rule.startsWith('@')) {
      return normalized.endsWith(rule);
    }
    return normalized === rule;
  });
}

function encodeUtf8(value: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(value) as Uint8Array<ArrayBuffer>;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(encoded: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const remainder = padded.length % 4;
  if (remainder === 1) return null;
  const normalized = remainder === 0 ? padded : padded + '='.repeat(4 - remainder);
  try {
    const binary = atob(normalized);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function sha256Bytes(value: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', encodeUtf8(value));
  return new Uint8Array(digest);
}

async function hmacSha256(keyMaterial: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    encodeUtf8(keyMaterial),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encodeUtf8(message));
  return new Uint8Array(signature);
}

function signingKeyForConfig(config: BetaConfig): string | null {
  if (!config.accessCode) return null;
  return `${BETA_TOKEN_VERSION}:${config.cookieSecret}:${config.accessCode}`;
}

export async function verifyBetaAccessCode(
  submittedCode: string,
  env: BetaEnvSource = process.env,
): Promise<boolean> {
  const config = readBetaConfig(env);
  const expected = config.accessCode;
  const candidate = submittedCode.trim();
  if (!expected || !candidate) return false;
  const [expectedHash, candidateHash] = await Promise.all([
    sha256Bytes(expected),
    sha256Bytes(candidate),
  ]);
  return constantTimeEqual(expectedHash, candidateHash);
}

export async function createBetaCookieToken(
  env: BetaEnvSource = process.env,
  nowMs: number = Date.now(),
): Promise<{ token: string; expiresAt: Date }> {
  const config = readBetaConfig(env);
  const key = signingKeyForConfig(config);
  if (!key) {
    throw new Error('AUDIT_BETA_ACCESS_CODE is not configured.');
  }
  const expiresSec = Math.floor(nowMs / 1000) + BETA_COOKIE_TTL_SECONDS;
  const payload = `${BETA_TOKEN_VERSION}:${expiresSec}`;
  const signature = await hmacSha256(key, payload);
  return {
    token: `${expiresSec}.${toBase64Url(signature)}`,
    expiresAt: new Date(expiresSec * 1000),
  };
}

export async function verifyBetaCookieToken(
  token: string | null | undefined,
  env: BetaEnvSource = process.env,
  nowMs: number = Date.now(),
): Promise<boolean> {
  if (!token) return false;
  const config = readBetaConfig(env);
  const key = signingKeyForConfig(config);
  if (!key) return false;

  const dotIndex = token.indexOf('.');
  if (dotIndex <= 0 || dotIndex !== token.lastIndexOf('.')) return false;

  const expiresRaw = token.slice(0, dotIndex);
  const signatureRaw = token.slice(dotIndex + 1);
  if (!/^\d{10,12}$/.test(expiresRaw)) return false;

  const expiresSec = Number(expiresRaw);
  const nowSec = Math.floor(nowMs / 1000);
  if (!Number.isSafeInteger(expiresSec) || expiresSec <= nowSec) return false;
  if (expiresSec > nowSec + BETA_COOKIE_TTL_SECONDS + 300) return false;

  const providedSig = fromBase64Url(signatureRaw);
  if (!providedSig || providedSig.length !== 32) return false;

  const expectedSig = await hmacSha256(key, `${BETA_TOKEN_VERSION}:${expiresSec}`);
  return constantTimeEqual(providedSig, expectedSig);
}

export function readBetaCookieFromHeader(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    if (trimmed.slice(0, eqIndex) === BETA_COOKIE_NAME) {
      try {
        return decodeURIComponent(trimmed.slice(eqIndex + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function buildBetaCookieHeader(
  token: string,
  expiresAt: Date,
  isProduction: boolean = process.env.NODE_ENV === 'production',
): string {
  const parts = [
    `${BETA_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Expires=${expiresAt.toUTCString()}`,
  ];
  if (isProduction) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function buildClearBetaCookieHeader(
  isProduction: boolean = process.env.NODE_ENV === 'production',
): string {
  const parts = [
    `${BETA_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isProduction) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function sanitizeBetaRedirectPath(raw: string | null | undefined): string {
  if (!raw) return '/';
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/api/') ||
    trimmed === '/api' ||
    /[\\\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return '/';
  }
  return trimmed;
}

const PUBLIC_EXACT_PATHS = new Set([
  '/',
  '/demo',
  '/pack/sample',
  '/terms',
  '/privacy',
  '/disclaimer',
  '/refunds',
  '/llms.txt',
  '/icon.svg',
  '/favicon.ico',
  '/robots.txt',
  '/sitemap.xml',
  '/mcp',
]);

const PUBLIC_PATH_PREFIXES = [
  '/_next/',
  '/images/',
  '/packs/',
  '/api/beta/',
  '/api/webhooks/',
  '/api/internal/',
  '/api/packs/',
  '/api/auth/verify',
  '/api/auth/logout',
  '/api/v1/',
];

export type BetaRoutePolicy = 'public' | 'gate_page' | 'gate_api';

export function classifyBetaRoute(pathname: string): BetaRoutePolicy {
  const normalized = pathname.length > 1 && pathname.endsWith('/')
    ? pathname.slice(0, -1)
    : pathname;

  if (PUBLIC_EXACT_PATHS.has(normalized)) return 'public';
  if (PUBLIC_PATH_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return 'public';
  }
  if (normalized.startsWith('/api/')) {
    return 'gate_api';
  }
  return 'gate_page';
}
