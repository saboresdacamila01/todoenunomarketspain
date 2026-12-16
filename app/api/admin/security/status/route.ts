import { NextRequest, NextResponse } from 'next/server';
import {
  checkStaffRole,
  resolveCallerStaffAccess,
  verifyFirebaseIdToken,
} from '@/lib/server-auth';
import {
  fetchRecoveryCodeMetadataWithCallerToken,
  getServerAdminRuntime,
  probeAdminIamCapabilities,
} from '@/lib/firebase-admin-server';
import type { AdminRecoveryCodeMetadata } from '@/lib/types';

export async function GET(req: NextRequest) {
  const caller = await verifyFirebaseIdToken(req);
  if (!caller) {
    return NextResponse.json({ ok: false, error: 'No autenticado.' }, { status: 401 });
  }

  const allowed = await checkStaffRole(caller, ['super_admin', 'admin']);
  if (!allowed) {
    return NextResponse.json(
      { ok: false, error: 'Solo administradores autorizados pueden consultar el estado de seguridad.' },
      { status: 403 },
    );
  }

  const access = await resolveCallerStaffAccess(caller);
  const isSuperAdmin = access.role === 'super_admin';
  const capabilities = await probeAdminIamCapabilities();

  let recoveryCode: AdminRecoveryCodeMetadata | null = null;
  if (isSuperAdmin) {
    if (capabilities.firestoreAdmin) {
      try {
        const { db } = getServerAdminRuntime();
        const snap = await db.collection('admin_recovery_codes').doc(caller.uid).get();
        if (snap.exists) {
          const d = snap.data() as Record<string, unknown>;
          recoveryCode = {
            uid: String(d.uid || caller.uid),
            codeId: String(d.codeId || ''),
            algorithm: 'scrypt-v1',
            active: Boolean(d.active),
            createdByUid: String(d.createdByUid || caller.uid),
            lastRotatedReason: d.lastRotatedReason ? String(d.lastRotatedReason) : null,
            generatedAt: d.generatedAt ? String(d.generatedAt) : null,
            usedAt: d.usedAt ? String(d.usedAt) : null,
            invalidatedAt: d.invalidatedAt ? String(d.invalidatedAt) : null,
          };
        }
      } catch {
        recoveryCode = null;
      }
    } else {
      recoveryCode = await fetchRecoveryCodeMetadataWithCallerToken(
        caller.uid,
        caller.idToken,
      ).catch(() => null);
    }
  }

  return NextResponse.json({
    ok: true,
    isSuperAdmin,
    account: {
      uid: caller.uid,
      email: caller.email,
      displayName: caller.displayName,
      emailVerified: caller.emailVerified,
      signInProvider: caller.signInProvider || 'password',
      lastLoginAt: caller.lastLoginAt || null,
      validSince: caller.validSince || null,
      role: access.role,
      source: access.source,
    },
    capabilities,
    recoveryCode,
  });
}
