import { NextRequest, NextResponse } from 'next/server';
import { processAdminRateLimit, validateSameOrigin } from '@/lib/firebase-admin-server';

export async function POST(req: NextRequest) {
  if (!validateSameOrigin(req)) {
    return NextResponse.json({ ok: false, error: 'Origen no autorizado.' }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'Solicitud inválida.' }, { status: 400 });
  }

  const email = typeof body.email === 'string' ? body.email : '';
  const eventRaw = String(body.event || 'check');
  const event: 'check' | 'failure' | 'reset' =
    eventRaw === 'failure' || eventRaw === 'reset' ? eventRaw : 'check';
  const scopeRaw = String(body.scope || 'login');
  const scope: 'login' | 'emergency_recover' | 'bootstrap' =
    scopeRaw === 'emergency_recover' || scopeRaw === 'bootstrap' ? scopeRaw : 'login';

  const result = await processAdminRateLimit({
    req,
    scope,
    identifier: email,
    event,
  });

  return NextResponse.json(
    {
      ok: true,
      allowed: result.allowed,
      remainingAttempts: result.remainingAttempts,
      retryAfterSeconds: result.retryAfterSeconds,
      persistence: result.persistence,
    },
    { status: result.allowed ? 200 : 429 },
  );
}
