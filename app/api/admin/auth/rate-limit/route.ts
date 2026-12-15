import { NextRequest, NextResponse } from 'next/server';

interface AttemptBucket {
  failures: number;
  windowStartMs: number;
  lockedUntilMs: number;
}

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const LOCK_DURATION_MS = 10 * 60 * 1000;

// In-memory sliding throttle map (safe per serverless instance without EROFS risk)
const attemptBuckets = new Map<string, AttemptBucket>();

function extractClientIp(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  const realIp = req.headers.get('x-real-ip');
  return (realIp || 'unknown').trim().slice(0, 64);
}

function buildKey(req: NextRequest, emailRaw: string): string {
  const ip = extractClientIp(req);
  const email = emailRaw.trim().toLowerCase().slice(0, 120);
  return `${ip}::${email || 'anon'}`;
}

function cleanupStaleBuckets(now: number): void {
  if (attemptBuckets.size <= 500) return;
  for (const [k, b] of attemptBuckets.entries()) {
    if (b.lockedUntilMs < now && now - b.windowStartMs > WINDOW_MS) {
      attemptBuckets.delete(k);
    }
  }
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'Solicitud inválida.' }, { status: 400 });
  }

  const email = typeof body.email === 'string' ? body.email : '';
  const eventType = String(body.event || 'check');
  const key = buildKey(req, email);
  const now = Date.now();
  cleanupStaleBuckets(now);

  if (eventType === 'reset') {
    attemptBuckets.delete(key);
    return NextResponse.json({
      ok: true,
      allowed: true,
      remainingAttempts: MAX_ATTEMPTS,
      retryAfterSeconds: 0,
    });
  }

  let bucket = attemptBuckets.get(key);
  if (!bucket || (now - bucket.windowStartMs > WINDOW_MS && bucket.lockedUntilMs <= now)) {
    bucket = { failures: 0, windowStartMs: now, lockedUntilMs: 0 };
  }

  if (bucket.lockedUntilMs > now) {
    const retryAfterSeconds = Math.max(1, Math.ceil((bucket.lockedUntilMs - now) / 1000));
    return NextResponse.json(
      {
        ok: true,
        allowed: false,
        remainingAttempts: 0,
        retryAfterSeconds,
      },
      { status: 429 },
    );
  }

  if (eventType === 'failure') {
    bucket.failures += 1;
    if (bucket.failures >= MAX_ATTEMPTS) {
      bucket.lockedUntilMs = now + LOCK_DURATION_MS;
    }
    attemptBuckets.set(key, bucket);

    if (bucket.lockedUntilMs > now) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.lockedUntilMs - now) / 1000));
      return NextResponse.json(
        {
          ok: true,
          allowed: false,
          remainingAttempts: 0,
          retryAfterSeconds,
        },
        { status: 429 },
      );
    }
  }

  return NextResponse.json({
    ok: true,
    allowed: true,
    remainingAttempts: Math.max(0, MAX_ATTEMPTS - bucket.failures),
    retryAfterSeconds: 0,
  });
}
