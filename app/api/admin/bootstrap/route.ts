import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import {
  generateEmergencyRecoveryCode,
  getServerAdminRuntime,
  hashEmergencyCode,
  isStrongAdminPassword,
  maskEmail,
  probeAdminIamCapabilities,
  processAdminRateLimit,
  timingSafeStringMatch,
  validateSameOrigin,
} from '@/lib/firebase-admin-server';

function getSetupTokenStatus(): { configured: boolean; expired: boolean; token: string } {
  const token = process.env.ADMIN_SETUP_TOKEN?.trim() || '';
  if (!token || token.length < 16) {
    return { configured: false, expired: false, token: '' };
  }
  const expiresRaw = process.env.ADMIN_SETUP_EXPIRES_AT?.trim() || '';
  if (expiresRaw) {
    const expiresMs = Date.parse(expiresRaw);
    if (!Number.isFinite(expiresMs) || Date.now() > expiresMs) {
      return { configured: true, expired: true, token };
    }
  }
  return { configured: true, expired: false, token };
}

export async function GET() {
  const tokenStatus = getSetupTokenStatus();
  const capabilities = await probeAdminIamCapabilities();

  let superAdminExists: boolean | null = null;
  let bootstrapClaimed = false;

  if (capabilities.firestoreAdmin) {
    try {
      const { db } = getServerAdminRuntime();
      const [superSnap, bootSnap] = await Promise.all([
        db.collection('admin_users').where('role', '==', 'super_admin').where('active', '==', true).limit(1).get(),
        db.collection('system_bootstrap').doc('super_admin').get(),
      ]);
      superAdminExists = !superSnap.empty;
      bootstrapClaimed = bootSnap.exists && Boolean(bootSnap.data()?.claimed);
    } catch {
      superAdminExists = null;
    }
  }

  return NextResponse.json({
    ok: true,
    setupConfigured: tokenStatus.configured && !tokenStatus.expired,
    setupExpired: tokenStatus.expired,
    iamAvailable: capabilities.iamAvailable,
    superAdminExists,
    bootstrapClaimed,
    diagnosticReason: capabilities.diagnosticReason,
  });
}

export async function POST(req: NextRequest) {
  if (!validateSameOrigin(req)) {
    return NextResponse.json({ ok: false, error: 'Origen no autorizado.' }, { status: 403 });
  }

  let body: {
    setupToken?: string;
    email?: string;
    displayName?: string;
    password?: string;
  };
  try {
    body = (await req.json()) as {
      setupToken?: string;
      email?: string;
      displayName?: string;
      password?: string;
    };
  } catch {
    return NextResponse.json({ ok: false, error: 'Cuerpo JSON inválido.' }, { status: 400 });
  }

  const setupToken = typeof body.setupToken === 'string' ? body.setupToken.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!setupToken || !email || !displayName || !password) {
    return NextResponse.json(
      { ok: false, error: 'Completa el token temporal, nombre, correo electrónico y contraseña.' },
      { status: 400 },
    );
  }

  const strength = isStrongAdminPassword(password);
  if (!strength.valid) {
    return NextResponse.json({ ok: false, error: strength.reason }, { status: 400 });
  }

  const preLimit = await processAdminRateLimit({
    req,
    scope: 'bootstrap',
    identifier: email,
    event: 'check',
  });
  if (!preLimit.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: `Demasiados intentos de aprovisionamiento. Espera ${preLimit.retryAfterSeconds} segundos.`,
        retryAfterSeconds: preLimit.retryAfterSeconds,
      },
      { status: 429 },
    );
  }

  const tokenStatus = getSetupTokenStatus();
  if (!tokenStatus.configured) {
    return NextResponse.json(
      {
        ok: false,
        code: 'SETUP_TOKEN_NOT_CONFIGURED',
        error:
          'El token temporal de configuración inicial (ADMIN_SETUP_TOKEN) no está configurado en las variables de entorno del servidor.',
      },
      { status: 403 },
    );
  }

  if (tokenStatus.expired) {
    return NextResponse.json(
      {
        ok: false,
        code: 'SETUP_TOKEN_EXPIRED',
        error:
          'La autorización temporal de configuración inicial ha expirado (ADMIN_SETUP_EXPIRES_AT). Genera un nuevo token temporal en el servidor.',
      },
      { status: 410 },
    );
  }

  if (!timingSafeStringMatch(setupToken, tokenStatus.token)) {
    const failRes = await processAdminRateLimit({
      req,
      scope: 'bootstrap',
      identifier: email,
      event: 'failure',
    });
    return NextResponse.json(
      {
        ok: false,
        error: failRes.allowed
          ? 'Token de autorización temporal inválido.'
          : `Demasiados intentos fallidos. Bloqueado durante ${failRes.retryAfterSeconds} segundos.`,
        retryAfterSeconds: failRes.retryAfterSeconds,
      },
      { status: failRes.allowed ? 403 : 429 },
    );
  }

  const capabilities = await probeAdminIamCapabilities();
  if (!capabilities.iamAvailable) {
    return NextResponse.json(
      {
        ok: false,
        code: 'FIREBASE_IAM_UNAVAILABLE',
        error:
          'No es posible provisionar el primer Super Administrador automáticamente porque el servidor no tiene permisos IAM de Firebase Auth Admin y Firestore Admin en gen-lang-client-0487982132.',
        capabilities,
      },
      { status: 503 },
    );
  }

  const { db, auth } = getServerAdminRuntime();
  const masked = maskEmail(email);

  try {
    // 1. Check whether any active super_admin already exists (preserve existing owners)
    const existingSuper = await db
      .collection('admin_users')
      .where('role', '==', 'super_admin')
      .where('active', '==', true)
      .limit(1)
      .get();
    if (!existingSuper.empty) {
      await db
        .collection('security_events')
        .add({
          eventType: 'bootstrap_blocked',
          emailMasked: masked,
          outcome: 'blocked',
          details: 'Intento de aprovisionamiento rechazado: ya existe un super_admin activo.',
          source: 'server',
          createdAt: FieldValue.serverTimestamp(),
        })
        .catch(() => {});

      return NextResponse.json(
        {
          ok: false,
          code: 'SUPER_ADMIN_ALREADY_EXISTS',
          error:
            'Ya existe un Super Administrador activo. Por seguridad se conserva la cuenta actual y no se permite crear otro propietario mediante configuración inicial.',
        },
        { status: 409 },
      );
    }

    // 2. Ensure Firebase Auth user exists (or create it safely on the server)
    let authUser;
    try {
      authUser = await auth.getUserByEmail(email);
      authUser = await auth.updateUser(authUser.uid, {
        password,
        displayName,
        emailVerified: true,
        disabled: false,
      });
    } catch {
      authUser = await auth.createUser({
        email,
        password,
        displayName,
        emailVerified: true,
        disabled: false,
      });
    }

    // 3. Generate initial cryptographic emergency recovery code (single-use)
    const plainCode = generateEmergencyRecoveryCode();
    const { codeId, salt, codeHash, algorithm } = hashEmergencyCode(plainCode);
    const nowIso = new Date().toISOString();

    // 4. Atomic Firestore transaction claiming bootstrap lock + writing super_admin + recovery hash
    await db.runTransaction(async (tx) => {
      const bootRef = db.collection('system_bootstrap').doc('super_admin');
      const bootSnap = await tx.get(bootRef);
      if (bootSnap.exists && bootSnap.data()?.claimed === true) {
        throw new Error('BOOTSTRAP_ALREADY_CLAIMED');
      }

      tx.set(bootRef, {
        claimed: true,
        claimedByUid: authUser.uid,
        claimedAtIso: nowIso,
        createdAt: FieldValue.serverTimestamp(),
      });

      tx.set(db.collection('admin_users').doc(authUser.uid), {
        uid: authUser.uid,
        email,
        displayName: displayName.slice(0, 120),
        role: 'super_admin',
        active: true,
        createdBy: 'server_bootstrap',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(db.collection('admin_recovery_codes').doc(authUser.uid), {
        uid: authUser.uid,
        codeId,
        codeHash,
        salt,
        algorithm,
        active: true,
        createdByUid: authUser.uid,
        lastRotatedReason: 'Generación inicial durante configuración de Super Administrador',
        generatedAt: nowIso,
        usedAt: null,
        invalidatedAt: null,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    // 5. Assign Custom Claims on trusted server + record audit & security logs
    await auth.setCustomUserClaims(authUser.uid, { role: 'super_admin' });
    await processAdminRateLimit({ req, scope: 'bootstrap', identifier: email, event: 'reset' });

    await Promise.all([
      db.collection('audit_logs').add({
        actorUid: authUser.uid,
        actorEmail: email,
        actorRole: 'super_admin',
        action: 'Configuración inicial de primer Super Administrador',
        targetCollection: 'admin_users',
        targetId: authUser.uid,
        details: `Provisionado mediante token temporal de un solo uso y Custom Claims asignados (${codeId})`,
        createdAt: FieldValue.serverTimestamp(),
      }),
      db.collection('security_events').add({
        eventType: 'bootstrap_super_admin',
        emailMasked: masked,
        targetUid: authUser.uid,
        actorUid: authUser.uid,
        outcome: 'success',
        details: `Super Administrador inicial provisionado y código de emergencia emitido (${codeId}).`,
        source: 'server',
        createdAt: FieldValue.serverTimestamp(),
      }),
    ]);

    return NextResponse.json({
      ok: true,
      uid: authUser.uid,
      email,
      displayName,
      codeId,
      recoveryCode: plainCode,
      generatedAt: nowIso,
      message:
        'Super Administrador creado correctamente. Guarda tu código de emergencia ahora (solo se mostrará una vez) y elimina ADMIN_SETUP_TOKEN en Vercel.',
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'BOOTSTRAP_ALREADY_CLAIMED') {
      return NextResponse.json(
        {
          ok: false,
          code: 'BOOTSTRAP_ALREADY_CLAIMED',
          error: 'La autorización de configuración inicial de un solo uso ya ha sido consumida.',
        },
        { status: 409 },
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'No se pudo completar la configuración inicial del administrador.',
      },
      { status: 500 },
    );
  }
}
