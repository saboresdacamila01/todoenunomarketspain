import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import {
  getServerAdminRuntime,
  isStrongAdminPassword,
  isValidEmergencyCodeFormat,
  maskEmail,
  probeAdminIamCapabilities,
  processAdminRateLimit,
  validateSameOrigin,
  verifyEmergencyCode,
} from '@/lib/firebase-admin-server';

export async function POST(req: NextRequest) {
  if (!validateSameOrigin(req)) {
    return NextResponse.json({ ok: false, error: 'Origen no autorizado.' }, { status: 403 });
  }

  let body: { email?: string; recoveryCode?: string; newPassword?: string };
  try {
    body = (await req.json()) as { email?: string; recoveryCode?: string; newPassword?: string };
  } catch {
    return NextResponse.json({ ok: false, error: 'Solicitud inválida.' }, { status: 400 });
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const recoveryCode = typeof body.recoveryCode === 'string' ? body.recoveryCode.trim() : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

  if (!email || !recoveryCode || !newPassword) {
    return NextResponse.json(
      { ok: false, error: 'Introduce tu correo electrónico, el código de emergencia y la nueva contraseña.' },
      { status: 400 },
    );
  }

  if (!isValidEmergencyCodeFormat(recoveryCode)) {
    await processAdminRateLimit({ req, scope: 'emergency_recover', identifier: email, event: 'failure' });
    return NextResponse.json(
      { ok: false, error: 'No se pudo validar el código de emergencia para la cuenta indicada.' },
      { status: 401 },
    );
  }

  const strength = isStrongAdminPassword(newPassword);
  if (!strength.valid) {
    return NextResponse.json({ ok: false, error: strength.reason }, { status: 400 });
  }

  // Enforce strict rate limiting before attempting lookup
  const preLimit = await processAdminRateLimit({
    req,
    scope: 'emergency_recover',
    identifier: email,
    event: 'check',
  });
  if (!preLimit.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: `Demasiados intentos de recuperación. Espera ${preLimit.retryAfterSeconds} segundos antes de volver a intentarlo.`,
        retryAfterSeconds: preLimit.retryAfterSeconds,
      },
      { status: 429 },
    );
  }

  // Verify real Firebase IAM permissions (never simulate unauthenticated password updates)
  const capabilities = await probeAdminIamCapabilities();
  if (!capabilities.iamAvailable) {
    return NextResponse.json(
      {
        ok: false,
        code: 'FIREBASE_IAM_UNAVAILABLE',
        error:
          'La recuperación sin sesión activa mediante código de emergencia requiere permisos IAM de Firebase Admin SDK (Firestore Admin y Firebase Auth Admin) en Google Cloud / Vercel, los cuales no están habilitados actualmente en este proyecto.',
        capabilities,
      },
      { status: 503 },
    );
  }

  const { db, auth } = getServerAdminRuntime();
  const masked = maskEmail(email);

  const rejectGeneric = async (reason: string, targetUid?: string | null) => {
    const failRes = await processAdminRateLimit({
      req,
      scope: 'emergency_recover',
      identifier: email,
      event: 'failure',
    });
    await db
      .collection('security_events')
      .add({
        eventType: failRes.allowed ? 'emergency_recovery_failed' : 'rate_limit_locked',
        emailMasked: masked,
        targetUid: targetUid || null,
        actorUid: null,
        outcome: failRes.allowed ? 'failed' : 'blocked',
        details: reason.slice(0, 480),
        source: 'server',
        createdAt: FieldValue.serverTimestamp(),
      })
      .catch(() => {});

    return NextResponse.json(
      {
        ok: false,
        error: failRes.allowed
          ? 'No se pudo validar el código de emergencia para la cuenta indicada.'
          : `Demasiados intentos fallidos. Acceso bloqueado temporalmente (${failRes.retryAfterSeconds} s).`,
        retryAfterSeconds: failRes.retryAfterSeconds,
      },
      { status: failRes.allowed ? 401 : 429 },
    );
  };

  try {
    // 1. Lookup account in Firebase Auth
    let userRecord;
    try {
      userRecord = await auth.getUserByEmail(email);
    } catch {
      return await rejectGeneric('Intento de recuperación sobre cuenta inexistente.');
    }

    if (userRecord.disabled) {
      return await rejectGeneric('Cuenta deshabilitada en Firebase Authentication.', userRecord.uid);
    }

    // 2. Confirm active super_admin role in Firestore
    const adminSnap = await db.collection('admin_users').doc(userRecord.uid).get();
    if (!adminSnap.exists) {
      return await rejectGeneric('Intento de recuperación sobre cuenta sin perfil administrativo.', userRecord.uid);
    }
    const adminData = adminSnap.data() as { role?: string; active?: boolean };
    if (adminData.role !== 'super_admin' || adminData.active !== true) {
      return await rejectGeneric(
        'La cuenta no tiene rol super_admin activo o está desactivada.',
        userRecord.uid,
      );
    }

    // 3. Transactional verification + immediate single-use invalidation
    const codeRef = db.collection('admin_recovery_codes').doc(userRecord.uid);
    const nowIso = new Date().toISOString();

    const txOutcome = await db.runTransaction(async (tx) => {
      const codeSnap = await tx.get(codeRef);
      if (!codeSnap.exists) {
        return { valid: false as const, reason: 'Sin código de emergencia registrado.' };
      }
      const data = codeSnap.data() as {
        codeId?: string;
        codeHash?: string;
        salt?: string;
        active?: boolean;
        usedAt?: string | null;
        invalidatedAt?: string | null;
      };

      if (!data.active || data.usedAt || data.invalidatedAt || !data.codeHash || !data.salt) {
        return { valid: false as const, reason: 'El código ya fue utilizado o invalidado.' };
      }

      const ok = verifyEmergencyCode(recoveryCode, data.salt, data.codeHash);
      if (!ok) {
        return { valid: false as const, reason: 'Hash de código de emergencia incorrecto.' };
      }

      // Immediately burn single-use code inside the transaction
      tx.update(codeRef, {
        active: false,
        usedAt: nowIso,
        codeHash: crypto.randomBytes(32).toString('hex'),
        salt: crypto.randomBytes(16).toString('hex'),
        lastRotatedReason: 'Consumido en recuperación de emergencia',
        updatedAt: FieldValue.serverTimestamp(),
      });

      return { valid: true as const, codeId: data.codeId || 'REC' };
    });

    if (!txOutcome.valid) {
      return await rejectGeneric(txOutcome.reason, userRecord.uid);
    }

    // 4. Reset password & revoke all active sessions/refresh tokens
    await auth.updateUser(userRecord.uid, { password: newPassword });
    await auth.revokeRefreshTokens(userRecord.uid);

    await processAdminRateLimit({
      req,
      scope: 'emergency_recover',
      identifier: email,
      event: 'reset',
    });

    await Promise.all([
      db.collection('security_events').add({
        eventType: 'emergency_recovery_success',
        emailMasked: masked,
        targetUid: userRecord.uid,
        actorUid: userRecord.uid,
        outcome: 'success',
        details: `Recuperación de emergencia completada (${txOutcome.codeId}). Código invalidado, contraseña actualizada y sesiones anteriores revocadas.`,
        source: 'server',
        createdAt: FieldValue.serverTimestamp(),
      }),
      db.collection('audit_logs').add({
        actorUid: userRecord.uid,
        actorEmail: userRecord.email || email,
        actorRole: 'super_admin',
        action: 'Recuperación de emergencia con código de un solo uso',
        targetCollection: 'admin_recovery_codes',
        targetId: txOutcome.codeId,
        details: 'Contraseña restablecida y tokens de sesión revocados',
        createdAt: FieldValue.serverTimestamp(),
      }),
    ]);

    return NextResponse.json({
      ok: true,
      message:
        'Recuperación completada con éxito. El código ha quedado invalidado, tus sesiones anteriores se han cerrado y ya puedes iniciar sesión con tu nueva contraseña.',
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'No se pudo completar la recuperación de emergencia.',
      },
      { status: 500 },
    );
  }
}
