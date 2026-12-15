import { NextRequest, NextResponse } from 'next/server';
import {
  resolveCallerStaffAccess,
  verifyFirebaseIdToken,
} from '@/lib/server-auth';

export async function GET(req: NextRequest) {
  const caller = await verifyFirebaseIdToken(req);
  if (!caller) {
    return NextResponse.json(
      {
        ok: false,
        authenticated: false,
        error: 'Sesión no válida o caducada. Inicia sesión nuevamente.',
      },
      { status: 401 },
    );
  }

  const access = await resolveCallerStaffAccess(caller);

  let diagnosticReason = '';
  if (!caller.emailVerified) {
    diagnosticReason =
      'Tu correo electrónico aún no está verificado en Firebase Authentication. Verifica tu bandeja de entrada antes de acceder al panel.';
  } else if (!access.authorized) {
    diagnosticReason =
      access.source === 'admin_users' && access.active === false
        ? 'Tu perfil administrativo está desactivado temporalmente.'
        : 'Tu cuenta está autenticada como cliente y no figura como personal autorizado en Todo En Uno Market.';
  }

  return NextResponse.json({
    ok: true,
    authenticated: true,
    uid: caller.uid,
    email: caller.email,
    displayName: caller.displayName,
    emailVerified: caller.emailVerified,
    signInProvider: caller.signInProvider || '',
    authorized: access.authorized,
    role: access.role,
    active: access.active,
    source: access.source,
    diagnosticReason,
  });
}
