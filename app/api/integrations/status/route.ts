import { NextRequest, NextResponse } from 'next/server';
import { checkStaffRole, verifyFirebaseIdToken } from '@/lib/server-auth';
import {
  getDropeaSafeConfig,
  getOfficialStoreProfile,
  getWebhookPublicUrls,
  runDropeaHmacSelfTest,
} from '@/lib/dropea-server';

export async function GET(req: NextRequest) {
  const caller = await verifyFirebaseIdToken(req);
  if (!caller || !caller.emailVerified) {
    return NextResponse.json({ ok: false, error: 'Autenticación requerida.' }, { status: 401 });
  }
  const isStaff = await checkStaffRole(caller, [
    'super_admin',
    'admin',
    'order_manager',
    'product_manager',
  ]);
  if (!isStaff) {
    return NextResponse.json({ ok: false, error: 'Acceso denegado.' }, { status: 403 });
  }

  const safeConfig = getDropeaSafeConfig();
  const webhookUrls = getWebhookPublicUrls(req.nextUrl.origin);
  const storeProfile = getOfficialStoreProfile(req.nextUrl.origin);
  const hmacSelfTest = runDropeaHmacSelfTest();

  return NextResponse.json({
    ok: true,
    ...safeConfig,
    ...webhookUrls,
    storeProfile,
    hmacSelfTest,
  });
}
