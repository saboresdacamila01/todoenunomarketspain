import crypto from 'crypto';
import type { NextRequest } from 'next/server';
import { getApps, initializeApp, cert, type App, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type {
  AdminRecoveryCodeMetadata,
  AdminSecurityCapabilities,
  SecurityEventRecord,
} from './types';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars -> zero modulo bias on randomBytes % 32
const RECOVERY_PREFIX = 'TEUM';
const RECOVERY_GROUPS = 8;
const GROUP_LEN = 4; // 8 * 4 = 32 chars = 160 bits entropy

export interface ServerAdminRuntime {
  app: App;
  db: Firestore;
  auth: Auth;
  source: 'service_account_env' | 'adc';
}

function parseServiceAccountFromEnv(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const jsonText = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const parsed = JSON.parse(jsonText) as ServiceAccount;
    if (parsed && typeof parsed.projectId === 'string') return parsed;
    if (parsed && typeof (parsed as Record<string, unknown>).project_id === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function getServerAdminRuntime(): ServerAdminRuntime {
  const existing = getApps().find((a) => a.name === 'teum-privileged-admin');
  const serviceAccount = parseServiceAccountFromEnv();
  const source: 'service_account_env' | 'adc' = serviceAccount ? 'service_account_env' : 'adc';

  const app =
    existing ||
    (serviceAccount
      ? initializeApp(
          {
            credential: cert(serviceAccount),
            projectId: firebaseConfig.projectId,
          },
          'teum-privileged-admin',
        )
      : initializeApp(
          {
            projectId: firebaseConfig.projectId,
          },
          'teum-privileged-admin',
        ));

  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  const db = dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);
  const auth = getAuth(app);

  return { app, db, auth, source };
}

export async function probeAdminIamCapabilities(): Promise<AdminSecurityCapabilities> {
  const { db, auth, source } = getServerAdminRuntime();
  const bootstrapTokenConfigured = Boolean(process.env.ADMIN_SETUP_TOKEN?.trim());

  let firestoreAdmin = false;
  let authAdmin = false;
  const reasons: string[] = [];

  try {
    await db.collection('admin_users').limit(1).get();
    firestoreAdmin = true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    reasons.push(`Firestore Admin sin permisos IAM (${msg.slice(0, 140)})`);
  }

  try {
    await auth.listUsers(1);
    authAdmin = true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    reasons.push(`Firebase Auth Admin sin permisos IAM (${msg.slice(0, 140)})`);
  }

  return {
    iamAvailable: firestoreAdmin && authAdmin,
    firestoreAdmin,
    authAdmin,
    source: firestoreAdmin || authAdmin ? source : 'none',
    diagnosticReason: reasons.join(' · '),
    bootstrapTokenConfigured,
  };
}

// ============================================================================
// Cryptographic Emergency Recovery Code (160-bit entropy + scrypt-v1)
// ============================================================================

export function generateEmergencyRecoveryCode(): string {
  const bytes = crypto.randomBytes(RECOVERY_GROUPS * GROUP_LEN);
  let chars = '';
  for (let i = 0; i < bytes.length; i += 1) {
    chars += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  const groups: string[] = [];
  for (let i = 0; i < RECOVERY_GROUPS; i += 1) {
    groups.push(chars.slice(i * GROUP_LEN, (i + 1) * GROUP_LEN));
  }
  return `${RECOVERY_PREFIX}-${groups.join('-')}`;
}

export function normalizeEmergencyCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidEmergencyCodeFormat(input: string): boolean {
  const norm = normalizeEmergencyCode(input);
  return norm.startsWith(RECOVERY_PREFIX) && norm.length === RECOVERY_PREFIX.length + RECOVERY_GROUPS * GROUP_LEN;
}

export function hashEmergencyCode(plainCode: string): {
  codeId: string;
  salt: string;
  codeHash: string;
  algorithm: 'scrypt-v1';
} {
  const salt = crypto.randomBytes(16).toString('hex');
  const normalized = normalizeEmergencyCode(plainCode);
  const derived = crypto.scryptSync(normalized, salt, 64, {
    N: 16384,
    r: 8,
    p: 1,
  });
  return {
    codeId: `REC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    salt,
    codeHash: derived.toString('hex'),
    algorithm: 'scrypt-v1',
  };
}

export function verifyEmergencyCode(plainCode: string, salt: string, expectedHashHex: string): boolean {
  if (!plainCode || !salt || !expectedHashHex) return false;
  const normalized = normalizeEmergencyCode(plainCode);
  try {
    const derived = crypto.scryptSync(normalized, salt, 64, {
      N: 16384,
      r: 8,
      p: 1,
    });
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function timingSafeStringMatch(provided: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

// ============================================================================
// Validation & CSRF Origin Guard
// ============================================================================

export function validateSameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) {
    // Allow non-browser / server-to-server requests without Origin header (still auth/token protected)
    return true;
  }
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (!host) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = host.split(',')[0].trim().toLowerCase();
    if (originHost === expectedHost) return true;
    const appUrl = process.env.APP_URL?.trim();
    if (appUrl) {
      return new URL(appUrl).host.toLowerCase() === originHost;
    }
    return false;
  } catch {
    return false;
  }
}

export function isStrongAdminPassword(password: string): { valid: boolean; reason?: string } {
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
    return {
      valid: false,
      reason: 'La contraseña debe tener entre 10 y 128 caracteres.',
    };
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) {
    return {
      valid: false,
      reason: 'Incluye mayúsculas, minúsculas y al menos un número o símbolo.',
    };
  }
  return { valid: true };
}

export function maskEmail(email: string): string {
  const clean = email.trim().toLowerCase();
  const parts = clean.split('@');
  if (parts.length !== 2) return 'desconocido';
  const [local, domain] = parts;
  const visible = local.slice(0, 2);
  return `${visible}***@${domain}`.slice(0, 120);
}

export function extractClientIp(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim().slice(0, 64);
  const realIp = req.headers.get('x-real-ip');
  return (realIp || 'unknown').trim().slice(0, 64);
}

// ============================================================================
// Persistent Rate Limiter (Firestore transaction when IAM available, in-memory fallback)
// ============================================================================

interface AttemptBucket {
  failures: number;
  windowStartMs: number;
  lockedUntilMs: number;
}

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const LOCK_DURATION_MS = 10 * 60 * 1000;
const memoryBuckets = new Map<string, AttemptBucket>();

function cleanupMemoryBuckets(now: number): void {
  if (memoryBuckets.size <= 500) return;
  for (const [k, b] of memoryBuckets.entries()) {
    if (b.lockedUntilMs < now && now - b.windowStartMs > WINDOW_MS) {
      memoryBuckets.delete(k);
    }
  }
}

export async function processAdminRateLimit(params: {
  req: NextRequest;
  scope: 'login' | 'emergency_recover' | 'bootstrap';
  identifier: string;
  event: 'check' | 'failure' | 'reset';
}): Promise<{
  allowed: boolean;
  remainingAttempts: number;
  retryAfterSeconds: number;
  persistence: 'firestore' | 'memory';
}> {
  const ip = extractClientIp(params.req);
  const rawKey = `${params.scope}::${ip}::${params.identifier.trim().toLowerCase() || 'anon'}`;
  const docId = crypto.createHash('sha256').update(rawKey).digest('hex').slice(0, 48);
  const now = Date.now();

  try {
    const { db } = getServerAdminRuntime();
    const docRef = db.collection('security_rate_limits').doc(docId);

    const outcome = await db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const data = snap.exists ? (snap.data() as AttemptBucket) : null;

      if (params.event === 'reset') {
        if (snap.exists) tx.delete(docRef);
        return { allowed: true, remainingAttempts: MAX_ATTEMPTS, retryAfterSeconds: 0 };
      }

      let bucket: AttemptBucket = data
        ? {
            failures: Number(data.failures || 0),
            windowStartMs: Number(data.windowStartMs || now),
            lockedUntilMs: Number(data.lockedUntilMs || 0),
          }
        : { failures: 0, windowStartMs: now, lockedUntilMs: 0 };

      if (now - bucket.windowStartMs > WINDOW_MS && bucket.lockedUntilMs <= now) {
        bucket = { failures: 0, windowStartMs: now, lockedUntilMs: 0 };
      }

      if (bucket.lockedUntilMs > now) {
        return {
          allowed: false,
          remainingAttempts: 0,
          retryAfterSeconds: Math.max(1, Math.ceil((bucket.lockedUntilMs - now) / 1000)),
        };
      }

      if (params.event === 'failure') {
        bucket.failures += 1;
        if (bucket.failures >= MAX_ATTEMPTS) {
          bucket.lockedUntilMs = now + LOCK_DURATION_MS;
        }
        tx.set(docRef, {
          ...bucket,
          scope: params.scope,
          updatedAt: FieldValue.serverTimestamp(),
        });

        if (bucket.lockedUntilMs > now) {
          return {
            allowed: false,
            remainingAttempts: 0,
            retryAfterSeconds: Math.max(1, Math.ceil((bucket.lockedUntilMs - now) / 1000)),
          };
        }
      }

      return {
        allowed: true,
        remainingAttempts: Math.max(0, MAX_ATTEMPTS - bucket.failures),
        retryAfterSeconds: 0,
      };
    });

    return { ...outcome, persistence: 'firestore' };
  } catch {
    // Graceful fallback when Firestore Admin IAM is unavailable on Starter Tier
    cleanupMemoryBuckets(now);

    if (params.event === 'reset') {
      memoryBuckets.delete(rawKey);
      return {
        allowed: true,
        remainingAttempts: MAX_ATTEMPTS,
        retryAfterSeconds: 0,
        persistence: 'memory',
      };
    }

    let bucket = memoryBuckets.get(rawKey);
    if (!bucket || (now - bucket.windowStartMs > WINDOW_MS && bucket.lockedUntilMs <= now)) {
      bucket = { failures: 0, windowStartMs: now, lockedUntilMs: 0 };
    }

    if (bucket.lockedUntilMs > now) {
      return {
        allowed: false,
        remainingAttempts: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.lockedUntilMs - now) / 1000)),
        persistence: 'memory',
      };
    }

    if (params.event === 'failure') {
      bucket.failures += 1;
      if (bucket.failures >= MAX_ATTEMPTS) {
        bucket.lockedUntilMs = now + LOCK_DURATION_MS;
      }
      memoryBuckets.set(rawKey, bucket);

      if (bucket.lockedUntilMs > now) {
        return {
          allowed: false,
          remainingAttempts: 0,
          retryAfterSeconds: Math.max(1, Math.ceil((bucket.lockedUntilMs - now) / 1000)),
          persistence: 'memory',
        };
      }
    }

    return {
      allowed: true,
      remainingAttempts: Math.max(0, MAX_ATTEMPTS - bucket.failures),
      retryAfterSeconds: 0,
      persistence: 'memory',
    };
  }
}

// ============================================================================
// Caller-Authenticated Firestore REST Helpers (Zero-IAM Safe on Starter Tier!)
// ============================================================================

function firestoreBasePath(): string {
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents`;
}

function firestoreDocResourcePath(relativeDocPath: string): string {
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  return `projects/${firebaseConfig.projectId}/databases/${dbId}/documents/${relativeDocPath}`;
}

export async function fetchRecoveryCodeMetadataWithCallerToken(
  uid: string,
  idToken: string,
): Promise<AdminRecoveryCodeMetadata | null> {
  const url = `${firestoreBasePath()}/admin_recovery_codes/${encodeURIComponent(uid)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
    cache: 'no-store',
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`No se pudo consultar admin_recovery_codes (${res.status})`);
  }
  const doc = (await res.json()) as {
    fields?: Record<string, { stringValue?: string; booleanValue?: boolean; nullValue?: unknown }>;
  };
  const f = doc.fields || {};
  return {
    uid: f.uid?.stringValue || uid,
    codeId: f.codeId?.stringValue || '',
    algorithm: 'scrypt-v1',
    active: Boolean(f.active?.booleanValue),
    createdByUid: f.createdByUid?.stringValue || uid,
    lastRotatedReason: f.lastRotatedReason?.stringValue || null,
    generatedAt: f.generatedAt?.stringValue || null,
    usedAt: f.usedAt?.stringValue || null,
    invalidatedAt: f.invalidatedAt?.stringValue || null,
  };
}

export async function upsertRecoveryCodeWithCallerToken(params: {
  uid: string;
  idToken: string;
  codeId: string;
  codeHash: string;
  salt: string;
  active: boolean;
  reason: string;
  generatedAtIso: string;
  invalidatedAtIso?: string | null;
  usedAtIso?: string | null;
  isExistingDoc: boolean;
}): Promise<void> {
  const docPath = firestoreDocResourcePath(`admin_recovery_codes/${params.uid}`);
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId || '(default)')}/documents:commit`;

  const fields: Record<string, unknown> = {
    uid: { stringValue: params.uid },
    codeId: { stringValue: params.codeId },
    codeHash: { stringValue: params.codeHash },
    salt: { stringValue: params.salt },
    algorithm: { stringValue: 'scrypt-v1' },
    active: { booleanValue: params.active },
    createdByUid: { stringValue: params.uid },
    lastRotatedReason: { stringValue: params.reason.slice(0, 200) },
    generatedAt: { stringValue: params.generatedAtIso },
    usedAt: params.usedAtIso ? { stringValue: params.usedAtIso } : { nullValue: null },
    invalidatedAt: params.invalidatedAtIso ? { stringValue: params.invalidatedAtIso } : { nullValue: null },
  };

  const fieldTransforms: Array<{ fieldPath: string; setToServerValue: 'REQUEST_TIME' }> = [
    { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
  ];
  if (!params.isExistingDoc) {
    fieldTransforms.push({ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' });
  }

  const updateMask = params.isExistingDoc
    ? {
        fieldPaths: [
          'uid',
          'codeId',
          'codeHash',
          'salt',
          'algorithm',
          'active',
          'createdByUid',
          'lastRotatedReason',
          'generatedAt',
          'usedAt',
          'invalidatedAt',
        ],
      }
    : undefined;

  const res = await fetch(commitUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: docPath,
            fields,
          },
          ...(updateMask ? { updateMask } : {}),
          currentDocument: { exists: params.isExistingDoc },
          updateTransforms: fieldTransforms,
        },
      ],
    }),
    cache: 'no-store',
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`No se pudo guardar el código cifrado en Firestore (${res.status}): ${errText.slice(0, 180)}`);
  }
}

export async function recordSecurityEventWithCallerToken(params: {
  idToken: string;
  eventType: SecurityEventRecord['eventType'];
  emailMasked: string;
  targetUid?: string | null;
  actorUid?: string | null;
  outcome: SecurityEventRecord['outcome'];
  details: string;
}): Promise<void> {
  const eventId = `sec_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const docPath = firestoreDocResourcePath(`security_events/${eventId}`);
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId || '(default)')}/documents:commit`;

  const fields: Record<string, unknown> = {
    eventType: { stringValue: params.eventType },
    emailMasked: { stringValue: params.emailMasked.slice(0, 120) },
    outcome: { stringValue: params.outcome },
    details: { stringValue: params.details.slice(0, 500) },
    source: { stringValue: 'server' },
  };
  if (params.targetUid) fields.targetUid = { stringValue: params.targetUid };
  if (params.actorUid) fields.actorUid = { stringValue: params.actorUid };

  await fetch(commitUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: [
        {
          update: { name: docPath, fields },
          currentDocument: { exists: false },
          updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ],
    }),
    cache: 'no-store',
  }).catch(() => {});
}

export async function recordAuditLogWithCallerToken(params: {
  idToken: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetCollection: string;
  targetId?: string;
  details?: string;
}): Promise<void> {
  const logId = `aud_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const docPath = firestoreDocResourcePath(`audit_logs/${logId}`);
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId || '(default)')}/documents:commit`;

  const fields: Record<string, unknown> = {
    actorUid: { stringValue: params.actorUid },
    actorEmail: { stringValue: params.actorEmail.slice(0, 200) },
    actorRole: { stringValue: params.actorRole.slice(0, 40) },
    action: { stringValue: params.action.slice(0, 120) },
    targetCollection: { stringValue: params.targetCollection.slice(0, 60) },
  };
  if (params.targetId) fields.targetId = { stringValue: params.targetId.slice(0, 128) };
  if (params.details) fields.details = { stringValue: params.details.slice(0, 1000) };

  await fetch(commitUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: [
        {
          update: { name: docPath, fields },
          currentDocument: { exists: false },
          updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ],
    }),
    cache: 'no-store',
  }).catch(() => {});
}
