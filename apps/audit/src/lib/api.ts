import { NextResponse } from 'next/server';
import { AuthError } from './auth';
import { ConflictError, QuotaExceededError, ValidationError } from './errors';

export const INVALID_JSON_MESSAGE = 'Invalid JSON request body.';
export const INVALID_FORM_MESSAGE = 'Invalid form request body.';
export const UNEXPECTED_ERROR_MESSAGE = 'Something went wrong on our side. Please try again.';
export const CROSS_ORIGIN_MESSAGE = 'Cross-origin request rejected.';

function resolveExpectedOrigin(request: Request): string {
  const configured = process.env.AUDIT_APP_ORIGIN?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
    }
  }
  return new URL(request.url).origin;
}

export function assertSameOrigin(request: Request): void {
  const expectedOrigin = resolveExpectedOrigin(request);

  const secFetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin') {
    throw new AuthError(403, CROSS_ORIGIN_MESSAGE);
  }

  const originHeader = request.headers.get('origin')?.trim();
  if (originHeader) {
    if (originHeader === expectedOrigin) {
      return;
    }
    if (originHeader.toLowerCase() === 'null' && secFetchSite === 'same-origin') {
      return;
    }
    throw new AuthError(403, CROSS_ORIGIN_MESSAGE);
  }

  const refererHeader = request.headers.get('referer')?.trim();
  if (refererHeader) {
    try {
      if (new URL(refererHeader).origin === expectedOrigin) {
        return;
      }
    } catch {
    }
    throw new AuthError(403, CROSS_ORIGIN_MESSAGE);
  }

  if (secFetchSite === 'same-origin') {
    return;
  }

  throw new AuthError(403, CROSS_ORIGIN_MESSAGE);
}

export function isJsonRequest(request: Request): boolean {
  return (request.headers.get('content-type') ?? '').toLowerCase().includes('application/json');
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  if (!isJsonRequest(request)) {
    throw new ValidationError(INVALID_JSON_MESSAGE);
  }
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    throw new ValidationError(INVALID_JSON_MESSAGE);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ValidationError(INVALID_JSON_MESSAGE);
  }
  return parsed as Record<string, unknown>;
}

export function optionalText(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  return value === null ? null : String(value);
}

export async function readFormBody(request: Request): Promise<FormData> {
  try {
    return await request.formData();
  } catch {
    throw new ValidationError(INVALID_FORM_MESSAGE);
  }
}

export function errorResponse(error: unknown): NextResponse {
  if (error instanceof QuotaExceededError) {
    return NextResponse.json(
      {
        error: error.message,
        ...(error.metric ? { metric: error.metric } : {}),
        ...(error.limit !== undefined ? { limit: error.limit } : {}),
        ...(error.used !== undefined ? { used: error.used } : {}),
        ...(error.plan ? { plan: error.plan } : {}),
      },
      { status: error.status },
    );
  }
  if (
    error instanceof AuthError ||
    error instanceof ValidationError ||
    error instanceof ConflictError
  ) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(error);
  return NextResponse.json({ error: UNEXPECTED_ERROR_MESSAGE }, { status: 500 });
}
