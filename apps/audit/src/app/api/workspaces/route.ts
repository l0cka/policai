import { NextResponse } from 'next/server';
import { assertSameOrigin, errorResponse, readJsonBody } from '@/lib/api';
import { assertOrgRole } from '@/lib/auth';
import { cancelSubscriptionNow } from '@/lib/billing';
import { withDbTransaction } from '@/lib/db';
import { ValidationError } from '@/lib/errors';
import { getCurrentSession } from '@/lib/session';
import { deleteWorkspace } from '@/lib/workspace-deletion';

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);

    const session = await getCurrentSession();
    assertOrgRole(session, 'owner');

    const body = await readJsonBody(request);
    const confirmName = typeof body.confirmName === 'string' ? body.confirmName : '';
    const org = session.activeOrg;
    if (confirmName.trim() !== org.name.trim()) {
      throw new ValidationError(
        'Type the workspace name exactly to confirm deletion. This cannot be undone.',
      );
    }

    if (org.stripeSubscriptionId) {
      const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
      if (!secretKey) {
        return NextResponse.json(
          { error: 'Billing is not configured, so the subscription cannot be cancelled.' },
          { status: 503 },
        );
      }
      await cancelSubscriptionNow({ secretKey, stripeSubscriptionId: org.stripeSubscriptionId });
    }

    const result = await withDbTransaction((query) => deleteWorkspace(query, org.id));
    return NextResponse.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
