import { NextRequest } from 'next/server';
import firebaseConfig from '../firebase-applet-config.json';
import { BOOTSTRAP_SUPER_ADMIN_EMAIL } from './constants';
import type { StaffRole } from './types';

export interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  idToken: string;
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

    if (!res.ok) return null;
    const data = await res.json();
    const user = data?.users?.[0];
    if (!user?.localId || !user?.email) return null;

    return {
      uid: String(user.localId),
      email: String(user.email),
      emailVerified: Boolean(user.emailVerified),
      displayName: String(user.displayName || user.email.split('@')[0]),
      idToken,
    };
  } catch {
    return null;
  }
}

export async function checkStaffRole(
  caller: VerifiedCaller,
  allowedRoles: StaffRole[],
): Promise<boolean> {
  if (!caller.emailVerified) return false;
  if (caller.email.toLowerCase() === BOOTSTRAP_SUPER_ADMIN_EMAIL.toLowerCase()) {
    return true;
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

    if (!res.ok) return false;
    const doc = await res.json();
    const active = doc?.fields?.active?.booleanValue === true;
    const role = doc?.fields?.role?.stringValue as StaffRole | undefined;
    return active && !!role && allowedRoles.includes(role);
  } catch {
    return false;
  }
}
