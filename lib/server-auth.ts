import { NextRequest } from 'next/server';
import { getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../firebase-applet-config.json';
import { BOOTSTRAP_SUPER_ADMIN_EMAIL } from './constants';
import type { StaffRole } from './types';

export interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  idToken: string;
  signInProvider?: string;
  lastLoginAt?: string;
  validSince?: string;
}

function getFirebaseAdminApp(): App {
  const existing = getApps().find((a) => a.name === 'token-verifier');
  if (existing) return existing;
  // Initialize with ONLY projectId so verifyIdToken() works cryptographically without IAM or service account JSON keys.
  return initializeApp({ projectId: firebaseConfig.projectId }, 'token-verifier');
}

export async function verifyFirebaseIdToken(req: NextRequest): Promise<VerifiedCaller | null> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken || idToken.length > 8192) {
    return null;
  }

  let verifiedUid = '';
  let verifiedEmail = '';
  let verifiedEmailFlag = false;
  let verifiedName = '';
  let signInProvider = '';
  let lastLoginAt = '';
  let validSince = '';
  let authTimeSeconds = 0;

  // 1. Cryptographic RS256 signature & issuer/audience/expiry check via firebase-admin (no IAM required)
  try {
    const adminApp = getFirebaseAdminApp();
    const decoded = await getAuth(adminApp).verifyIdToken(idToken);
    if (!decoded?.uid) return null;
    verifiedUid = decoded.uid;
    verifiedEmail = typeof decoded.email === 'string' ? decoded.email : '';
    verifiedEmailFlag = Boolean(decoded.email_verified);
    verifiedName = typeof decoded.name === 'string' ? decoded.name : '';
    signInProvider = String(decoded.firebase?.sign_in_provider || '');
    authTimeSeconds = typeof decoded.auth_time === 'number' ? decoded.auth_time : 0;
  } catch {
    return null;
  }

  // 2. Fresh account state check (disabled / revoked / emailVerified sync) via Identity Toolkit accounts:lookup
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        cache: 'no-store',
      },
    );

    if (res.ok) {
      const data = await res.json();
      const user = data?.users?.[0];
      if (!user?.localId || user.localId !== verifiedUid || user.disabled === true) {
        return null;
      }
      verifiedEmail = String(user.email || verifiedEmail);
      verifiedEmailFlag = Boolean(user.emailVerified ?? verifiedEmailFlag);
      verifiedName = String(user.displayName || verifiedName);
      lastLoginAt = user.lastLoginAt ? String(user.lastLoginAt) : '';
      validSince = user.validSince ? String(user.validSince) : '';
      // Reject tokens issued strictly before token revocation timestamp (validSince)
      if (validSince && authTimeSeconds && authTimeSeconds < Number(validSince)) {
        return null;
      }
    } else if (res.status === 400 || res.status === 401) {
      // Token revoked or invalid
      return null;
    }
  } catch {
    // Allow cryptographic JWT verification result if Identity Toolkit lookup is momentarily unreachable
  }

  if (!verifiedUid || !verifiedEmail) return null;

  return {
    uid: verifiedUid,
    email: verifiedEmail,
    emailVerified: verifiedEmailFlag,
    displayName: verifiedName || verifiedEmail.split('@')[0],
    idToken,
    signInProvider,
    lastLoginAt: lastLoginAt || undefined,
    validSince: validSince || undefined,
  };
}

export interface StaffAccessResolution {
  authorized: boolean;
  role: StaffRole | null;
  active: boolean;
  source: 'bootstrap' | 'admin_users' | 'none';
}

export async function resolveCallerStaffAccess(
  caller: VerifiedCaller,
): Promise<StaffAccessResolution> {
  if (!caller.emailVerified) {
    return { authorized: false, role: null, active: false, source: 'none' };
  }

  if (caller.email.toLowerCase() === BOOTSTRAP_SUPER_ADMIN_EMAIL.toLowerCase()) {
    return { authorized: true, role: 'super_admin', active: true, source: 'bootstrap' };
  }

  try {
    const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents/admin_users/${encodeURIComponent(caller.uid)}`;
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${caller.idToken}`,
      },
      cache: 'no-store',
    });

    if (!res.ok) {
      return { authorized: false, role: null, active: false, source: 'none' };
    }
    const doc = await res.json();
    const active = doc?.fields?.active?.booleanValue === true;
    const role = doc?.fields?.role?.stringValue as StaffRole | undefined;
    if (!active || !role) {
      return { authorized: false, role: role ?? null, active, source: 'admin_users' };
    }
    return { authorized: true, role, active: true, source: 'admin_users' };
  } catch {
    return { authorized: false, role: null, active: false, source: 'none' };
  }
}

export async function checkStaffRole(
  caller: VerifiedCaller,
  allowedRoles: StaffRole[],
): Promise<boolean> {
  const resolution = await resolveCallerStaffAccess(caller);
  return Boolean(
    resolution.authorized &&
      resolution.active &&
      resolution.role &&
      allowedRoles.includes(resolution.role),
  );
}
