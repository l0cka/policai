import openNext from './.open-next/worker.js';

const worker = {
  fetch(request, env, ctx) {
    return openNext.fetch(request, env, ctx);
  },

  async scheduled(controller, env, ctx) {
    const hour = new Intl.DateTimeFormat('en-AU', {
      timeZone: 'Australia/Sydney',
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(controller.scheduledTime);
    if (Number(hour) !== 0) return;

    const secret = env.AUDIT_DRIFT_SYNC_SECRET;
    if (!secret) {
      throw new Error('drift sync cron: AUDIT_DRIFT_SYNC_SECRET is not set');
    }
    const origin = env.AUDIT_APP_ORIGIN || 'https://audit.policai.org';
    const response = await openNext.fetch(
      new Request(`${origin}/api/internal/drift-sync`, {
        method: 'POST',
        headers: { 'x-policai-drift-secret': secret },
      }),
      env,
      ctx,
    );
    if (!response.ok) {
      throw new Error(`drift sync cron: /api/internal/drift-sync answered ${response.status}`);
    }
  },
};

export default worker;
