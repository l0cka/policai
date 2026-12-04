import { NextResponse } from 'next/server';
import { AuthError } from './auth';
import { ConflictError, QuotaExceededError, ValidationError } from './errors';

export const INVALID_JSON_MESSAGE = 'Invalid JSON request body.';
export const INVALID_FORM_MESSAGE = 'Invalid form request body.';
export const UNEXPECTED_ERROR_MESSAGE = 'Something went wrong on our side. Please try again.';

export function isJsonRequest(request: Request): boolean {
  return (request.headers.get('content-type') ?? '').includes('application/json');
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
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
