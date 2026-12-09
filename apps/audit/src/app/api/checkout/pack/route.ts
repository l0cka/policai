import { NextResponse } from 'next/server';
import { errorResponse, isJsonRequest, readFormBody, readJsonBody } from '@/lib/api';
import { assertTermsAccepted } from '@/lib/legal';
import { isPackKind } from '@/lib/pricing';
import { allowCheckoutRequest } from '@/lib/rate-limit';
import { createPackCheckoutSession } from '@/lib/stripe';

function splitList(raw: string | null): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

export async function POST(request: Request) {
  try {
    if (!(await allowCheckoutRequest(request, 'pack'))) {
      return NextResponse.json(
        { error: 'Too many checkout requests. Wait a moment, then try again.' },
        { status: 429, headers: { 'Retry-After': '60' } },
      );
    }

    const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
    if (!secretKey) {
      return NextResponse.json(
        { error: 'Stripe checkout is not configured on this environment.' },
        { status: 503 },
      );
    }

    const json = isJsonRequest(request);
    let email = '';
    let packKindRaw: unknown = 'organisation_pack';
    let audiences: string[] = [];
    let jurisdictions: string[] = [];
    let policyIds: string[] = [];
    let themes: string[] = [];
    let acceptTerms: unknown;

    if (json) {
      const body = await readJsonBody(request);
      email = typeof body.email === 'string' ? body.email.trim() : '';
      packKindRaw = body.packKind;
      audiences = stringArray(body.audiences);
      jurisdictions = stringArray(body.jurisdictions);
      policyIds = stringArray(body.policyIds);
      themes = stringArray(body.themes);
      acceptTerms = body.acceptTerms;
    } else {
      const form = await readFormBody(request);
      email = String(form.get('email') ?? '').trim();
      packKindRaw = String(form.get('packKind') ?? 'organisation_pack');
      audiences = splitList(form.get('who') ? String(form.get('who')) : null);
      jurisdictions = splitList(form.get('j') ? String(form.get('j')) : null);
      policyIds = splitList(form.get('policies') ? String(form.get('policies')) : null);
      themes = splitList(form.get('themes') ? String(form.get('themes')) : null);
      acceptTerms = form.get('acceptTerms');
    }
    assertTermsAccepted(acceptTerms);

    if (!email || !email.includes('@')) {
      return NextResponse.json({ error: 'A valid email address is required.' }, { status: 400 });
    }
    if (!isPackKind(packKindRaw)) {
      return NextResponse.json({ error: 'Invalid packKind.' }, { status: 400 });
    }

    const origin = process.env.AUDIT_APP_ORIGIN ?? new URL(request.url).origin;
    const session = await createPackCheckoutSession({
      secretKey,
      customerEmail: email,
      scope: {
        packKind: packKindRaw,
        audiences,
        jurisdictions,
        policyIds,
        ...(themes.length > 0 ? { themes } : {}),
      },
      successUrl: `${origin}/pack?purchased=1&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${origin}/pack${packKindRaw === 'court_pack' ? '?pack=court' : ''}`,
    });

    if (json) {
      return NextResponse.json({ id: session.id, url: session.url });
    }
    return NextResponse.redirect(session.url, 303);
  } catch (error) {
    return errorResponse(error);
  }
}
