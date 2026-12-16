import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { resolveCallerStaffAccess, verifyFirebaseIdToken } from '@/lib/server-auth';
import {
  fetchRecoveryCodeMetadataWithCallerToken,
  generateEmergencyRecoveryCode,
  getServerAdminRuntime,
  hashEmergencyCode,
  maskEmail,
  probeAdminIamCapabilities,
  recordAuditLogWithCallerToken,
  recordSecurityEventWithCallerToken,
  upsertRecoveryCodeWithCallerToken,
  validateSameOrigin,
} from '@/lib/firebase-admin-server';

export async function POST(req: NextRequest) {
  if (!validateSameOrigin(req)) {
    return NextResponse.json({ ok: false, error: 'Origen no autorizado.' }, { status: 403 });
  }

  const caller = await verifyFirebaseIdToken(req);
  if (!caller) {
    return NextResponse.json({ ok: false, error: 'Sesión no válida o caducada.' }, { status: 401 });
  }

  const access = await resolveCallerStaffAccess(caller);
  if (!access.authorized || access.role !== 'super_admin') {
    return NextResponse.json(
      { ok: false, error: 'Solo el Super Administrador puede gestionar códigos de emergencia.' },
      { status: 403 },
    );
  }

  let body: { action?: string };
  try {
    body = (await req.json()) as { action?: string };
  } catch {
    return NextResponse.json({ ok: false, error: 'Cuerpo JSON inválido.' }, { status: 400 });
  }

  const action = body.action === 'invalidate' ? 'invalidate' : 'generate';
  const nowIso = new Date().toISOString();
  const capabilities = await probeAdminIamCapabilities();

  if (action === 'invalidate') {
    try {
      const revokedHash = crypto.randomBytes(32).toString('hex');
      const revokedSalt = crypto.randomBytes(16).toString('hex');

      if (capabilities.firestoreAdmin) {
        const { db } = getServerAdminRuntime();
        const ref = db.collection('admin_recovery_codes').doc(caller.uid);
        const snap = await ref.get();
        if (!snap.exists) {
          return NextResponse.json({
            ok: true,
            invalidated: false,
            message: 'No existe ningún código activo para invalidar.',
          });
        }
        await ref.update({
          codeHash: revokedHash,
          salt: revokedSalt,
          active: false,
          invalidatedAt: nowIso,
          lastRotatedReason: 'Invalidado manualmente por super_admin',
          updatedAt: FieldValue.serverTimestamp(),
        });
        await db.collection('security_events').add({
          eventType: 'emergency_code_invalidated',
          emailMasked: maskEmail(caller.email),
          targetUid: caller.uid,
          actorUid: caller.uid,
          outcome: 'success',
          details: 'Código de emergencia invalidado manualmente desde Seguridad y acceso.',
          source: 'server',
          createdAt: FieldValue.serverTimestamp(),
        });
        await db.collection('audit_logs').add({
          actorUid: caller.uid,
          actorEmail: caller.email,
          actorRole: 'super_admin',
          action: 'Invalidar código de emergencia',
          targetCollection: 'admin_recovery_codes',
          targetId: caller.uid,
          details: 'Código anterior invalidado',
          createdAt: FieldValue.serverTimestamp(),
        });
      } else {
        const existing = await fetchRecoveryCodeMetadataWithCallerToken(caller.uid, caller.idToken);
        if (!existing) {
          return NextResponse.json({
            ok: true,
            invalidated: false,
            message: 'No existe ningún código activo para invalidar.',
          });
        }
        await upsertRecoveryCodeWithCallerToken({
          uid: caller.uid,
          idToken: caller.idToken,
          codeId: existing.codeId || `REC-REVOKED`,
          codeHash: revokedHash,
          salt: revokedSalt,
          active: false,
          reason: 'Invalidado manualmente por super_admin',
          generatedAtIso: existing.generatedAt || nowIso,
          invalidatedAtIso: nowIso,
          usedAtIso: existing.usedAt || null,
          isExistingDoc: true,
        });
        await recordSecurityEventWithCallerToken({
          idToken: caller.idToken,
          eventType: 'emergency_code_invalidated',
          emailMasked: maskEmail(caller.email),
          targetUid: caller.uid,
          actorUid: caller.uid,
          outcome: 'success',
          details: 'Código de emergencia invalidado manualmente desde Seguridad y acceso.',
        });
        await recordAuditLogWithCallerToken({
          idToken: caller.idToken,
          actorUid: caller.uid,
          actorEmail: caller.email,
          actorRole: 'super_admin',
          action: 'Invalidar código de emergencia',
          targetCollection: 'admin_recovery_codes',
          targetId: caller.uid,
          details: 'Código anterior invalidado',
        });
      }

      return NextResponse.json({
        ok: true,
        invalidated: true,
        invalidatedAt: nowIso,
      });
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          error: err instanceof Error ? err.message : 'No se pudo invalidar el código.',
        },
        { status: 500 },
      );
    }
  }

  // Generate new 160-bit emergency code & store ONLY salted scrypt hash
  const plainCode = generateEmergencyRecoveryCode();
  const { codeId, salt, codeHash, algorithm } = hashEmergencyCode(plainCode);

  try {
    if (capabilities.firestoreAdmin) {
      const { db } = getServerAdminRuntime();
      const ref = db.collection('admin_recovery_codes').doc(caller.uid);
      const snap = await ref.get();
      if (snap.exists) {
        await ref.update({
          uid: caller.uid,
          codeId,
          codeHash,
          salt,
          algorithm,
          active: true,
          lastRotatedReason: 'Generación/rotación manual tras autenticación normal',
          generatedAt: nowIso,
          usedAt: null,
          invalidatedAt: null,
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        await ref.set({
          uid: caller.uid,
          codeId,
          codeHash,
          salt,
          algorithm,
          active: true,
          createdByUid: caller.uid,
          lastRotatedReason: 'Generación inicial tras autenticación normal',
          generatedAt: nowIso,
          usedAt: null,
          invalidatedAt: null,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      await db.collection('security_events').add({
        eventType: 'emergency_code_generated',
        emailMasked: maskEmail(caller.email),
        targetUid: caller.uid,
        actorUid: caller.uid,
        outcome: 'success',
        details: `Nuevo código de emergencia emitido (${codeId}). Códigos anteriores reemplazados.`,
        source: 'server',
        createdAt: FieldValue.serverTimestamp(),
      });
      await db.collection('audit_logs').add({
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorRole: 'super_admin',
        action: 'Generar nuevo código de emergencia',
        targetCollection: 'admin_recovery_codes',
        targetId: codeId,
        details: 'Código almacenado únicamente como hash scrypt con sal',
        createdAt: FieldValue.serverTimestamp(),
      });
    } else {
      const existing = await fetchRecoveryCodeMetadataWithCallerToken(caller.uid, caller.idToken).catch(
        () => null,
      );
      await upsertRecoveryCodeWithCallerToken({
        uid: caller.uid,
        idToken: caller.idToken,
        codeId,
        codeHash,
        salt,
        active: true,
        reason: existing
          ? 'Rotación manual tras autenticación normal'
          : 'Generación inicial tras autenticación normal',
        generatedAtIso: nowIso,
        invalidatedAtIso: null,
        usedAtIso: null,
        isExistingDoc: Boolean(existing),
      });
      await recordSecurityEventWithCallerToken({
        idToken: caller.idToken,
        eventType: 'emergency_code_generated',
        emailMasked: maskEmail(caller.email),
        targetUid: caller.uid,
        actorUid: caller.uid,
        outcome: 'success',
        details: `Nuevo código de emergencia emitido (${codeId}).`,
      });
      await recordAuditLogWithCallerToken({
        idToken: caller.idToken,
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorRole: 'super_admin',
        action: 'Generar nuevo código de emergencia',
        targetCollection: 'admin_recovery_codes',
        targetId: codeId,
        details: 'Código almacenado únicamente como hash scrypt con sal',
      });
    }

    return NextResponse.json({
      ok: true,
      codeId,
      plainCode,
      generatedAt: nowIso,
      iamReadyForUnauthenticatedRecover: capabilities.iamAvailable,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'No se pudo almacenar el código de emergencia en Firestore.',
      },
      { status: 500 },
    );
  }
}
