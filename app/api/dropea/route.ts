import { NextRequest, NextResponse } from 'next/server';
import firebaseConfig from '../../../firebase-applet-config.json';
import { checkStaffRole, verifyFirebaseIdToken, type VerifiedCaller } from '@/lib/server-auth';
import {
  dropeaFetch,
  extractDropeaProductCandidate,
  extractPaginatedItems,
  extractPaginationMeta,
  formatSpainPhone,
  formatSpainShippingAddressLines,
  getDropeaSafeConfig,
  getDropeaSecretsServerOnly,
  getOfficialStoreProfile,
  getWebhookPublicUrls,
  mapDropeaCategory,
  mapDropeaProduct,
  mapDropeaShop,
  mapDropeaStatusToApp,
  OFFICIAL_STORE_EMAIL,
  runDropeaHmacSelfTest,
  splitSpainName,
  verifyConnectionAndPermissionsReadOnly,
  type MappedDropeaProduct,
} from '@/lib/dropea-server';
import {
  getWebhookLedgerSnapshot,
  markLedgerReconciled,
  recordOrderTransmitResult,
} from '@/lib/webhook-ledger';

async function fetchAuthorizedFirestoreOrder(
  caller: VerifiedCaller,
  orderId: string,
  allowStaff = false,
): Promise<{
  owned: boolean;
  orderNumber?: string;
  items?: Array<Record<string, unknown>>;
  customerSnapshot?: Record<string, unknown>;
}> {
  if (!orderId || !/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)) return { owned: false };
  try {
    const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents/orders/${encodeURIComponent(orderId)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${caller.idToken}` },
      cache: 'no-store',
    });
    if (!res.ok) return { owned: false };
    const doc = await res.json();
    const fields = doc?.fields || {};
    if (!allowStaff && fields?.userId?.stringValue !== caller.uid) {
      return { owned: false };
    }
    const rawItems = (fields?.items?.arrayValue?.values || []) as Array<{
      mapValue?: { fields?: Record<string, Record<string, unknown>> };
    }>;
    const parsedItems = rawItems.map((entry) => {
      const f = entry?.mapValue?.fields || {};
      return {
        productId: f.productId?.stringValue || '',
        dropeaId: f.dropeaId?.stringValue || '',
        dropeaVariantId:
          f.dropeaVariantId?.integerValue !== undefined
            ? Number(f.dropeaVariantId.integerValue)
            : f.dropeaVariantId?.doubleValue !== undefined
              ? Number(f.dropeaVariantId.doubleValue)
              : null,
        sku: f.sku?.stringValue || '',
        name: f.name?.stringValue || '',
        variant: f.variant?.stringValue || '',
        quantity: Number(f.quantity?.integerValue ?? f.quantity?.doubleValue ?? 1),
        unitPriceEur: Number(f.unitPriceEur?.doubleValue ?? f.unitPriceEur?.integerValue ?? 0),
      };
    });
    const cs = fields?.customerSnapshot?.mapValue?.fields || {};
    const parsedCustomer = {
      fullName: cs.fullName?.stringValue || '',
      email: cs.email?.stringValue || '',
      phone: cs.phone?.stringValue || '',
      country: cs.country?.stringValue || 'España',
      state: cs.state?.stringValue || '',
      city: cs.city?.stringValue || '',
      postalCode: cs.postalCode?.stringValue || '',
      address: cs.address?.stringValue || '',
      deliveryReference: cs.deliveryReference?.stringValue || '',
    };
    return {
      owned: true,
      orderNumber: fields?.orderNumber?.stringValue || '',
      items: parsedItems,
      customerSnapshot: parsedCustomer,
    };
  } catch {
    return { owned: false };
  }
}

async function resolveDefaultStoreId(): Promise<{
  storeId: number | null;
  unauthorized?: boolean;
  error?: string;
}> {
  const shopsRes = await dropeaFetch<unknown>('/dropshipper/shops');
  if (!shopsRes.ok) {
    const isAuthBlock = shopsRes.httpStatus === 401 || shopsRes.httpStatus === 403;
    return {
      storeId: null,
      unauthorized: isAuthBlock,
      error: isAuthBlock
        ? 'La API Key de Dropea fue rechazada (HTTP ' + shopsRes.httpStatus + '). Revisa la clave o sus permisos en Dropea.'
        : shopsRes.message || 'No se pudo consultar tiendas en Dropea España.',
    };
  }

  const shops = extractPaginatedItems<Record<string, unknown>>(shopsRes.data).map(mapDropeaShop);
  if (shops.length === 0) {
    return {
      storeId: null,
      error:
        'No se encontró ninguna tienda (store_id) registrada en tu cuenta de Dropea España.',
    };
  }

  const activeShop = shops.find((s) => s.status === 'ACTIVE' && s.id >= 1);
  if (!activeShop) {
    const first = shops[0];
    return {
      storeId: null,
      error: `La tienda #${first.id} en Dropea está en estado ${first.status} (debe estar ACTIVE antes de enviar pedidos).`,
    };
  }

  return { storeId: activeShop.id };
}

async function resolveNumericVariantId(item: Record<string, unknown>): Promise<number | null> {
  const direct = Number(item.dropeaVariantId);
  if (Number.isInteger(direct) && direct >= 1) {
    return direct;
  }

  const dropeaProductId = String(item.dropeaId || '').trim();
  if (!/^\d+$/.test(dropeaProductId)) {
    return null;
  }

  const prodRes = await dropeaFetch<Record<string, unknown>>(
    `/dropshipper/products/${encodeURIComponent(dropeaProductId)}`,
  );
  if (!prodRes.ok || !prodRes.data) return null;

  const mapped = mapDropeaProduct(prodRes.data);
  if (mapped.variants.length === 0) return null;

  const targetSku = String(item.sku || '').trim().toLowerCase();
  const targetVarName = String(item.variant || '').trim().toLowerCase();

  const matchBySku = targetSku
    ? mapped.variants.find((v) => v.sku.toLowerCase() === targetSku && v.dropeaVariantId)
    : undefined;
  if (matchBySku?.dropeaVariantId) return matchBySku.dropeaVariantId;

  const matchByName = targetVarName
    ? mapped.variants.find((v) => v.name.toLowerCase() === targetVarName && v.dropeaVariantId)
    : undefined;
  if (matchByName?.dropeaVariantId) return matchByName.dropeaVariantId;

  if (mapped.variants.length === 1 && mapped.variants[0].dropeaVariantId) {
    return mapped.variants[0].dropeaVariantId;
  }

  return null;
}

function isPublicStoreUrl(urlStr: string): { valid: boolean; reason?: string } {
  try {
    const u = new URL(urlStr);
    if (!['https:', 'http:'].includes(u.protocol)) {
      return { valid: false, reason: 'La URL pública debe usar http o https.' };
    }
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host === '::1'
    ) {
      return {
        valid: false,
        reason: 'La URL de la tienda debe ser un dominio público accesible desde Internet.',
      };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: 'URL de tienda inválida.' };
  }
}

export async function POST(req: NextRequest) {
  const caller = await verifyFirebaseIdToken(req);
  if (!caller || !caller.emailVerified) {
    return NextResponse.json(
      { ok: false, error: 'Autenticación requerida.' },
      { status: 401 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'Cuerpo JSON inválido.' }, { status: 400 });
  }

  const action = String(body.action || '').trim();
  const safeConfig = getDropeaSafeConfig();
  const { apiKey } = getDropeaSecretsServerOnly();
  const webhookUrls = getWebhookPublicUrls(req.nextUrl.origin);
  const storeProfile = getOfficialStoreProfile(req.nextUrl.origin);

  if (action === 'status') {
    const isStaff = await checkStaffRole(caller, [
      'super_admin',
      'admin',
      'product_manager',
      'order_manager',
      'employee',
    ]);
    if (!isStaff) {
      return NextResponse.json({ ok: false, error: 'Acceso denegado.' }, { status: 403 });
    }
    const ledger = await getWebhookLedgerSnapshot();
    return NextResponse.json({
      ok: true,
      ...safeConfig,
      ...webhookUrls,
      storeProfile,
      endpointsHealth: ledger.endpointsHealth,
      message: safeConfig.dropeaConfigured
        ? 'Credencial DROPEA_API_KEY configurada en servidor. Usa la verificación en vivo para comprobar permisos y estado real de la cuenta.'
        : 'DROPEA_API_KEY no configurada en este entorno de servidor.',
    });
  }

  if (action === 'verify-hmac-self-test') {
    const isStaff = await checkStaffRole(caller, [
      'super_admin',
      'admin',
      'order_manager',
      'product_manager',
    ]);
    if (!isStaff) {
      return NextResponse.json({ ok: false, error: 'Acceso denegado.' }, { status: 403 });
    }
    return NextResponse.json({
      ok: true,
      ...runDropeaHmacSelfTest(),
      webhookSecretConfigured: safeConfig.dropeaWebhookSecretConfigured,
    });
  }

  if (action === 'verify-connection') {
    const isStaff = await checkStaffRole(caller, [
      'super_admin',
      'admin',
      'order_manager',
      'product_manager',
    ]);
    if (!isStaff) {
      return NextResponse.json({ ok: false, error: 'Acceso denegado.' }, { status: 403 });
    }
    const verification = await verifyConnectionAndPermissionsReadOnly(req.nextUrl.origin);
    return NextResponse.json({
      ...verification,
      ...webhookUrls,
    });
  }

  if (action === 'register-generic-shop') {
    const isAdminUser = await checkStaffRole(caller, ['super_admin', 'admin']);
    if (!isAdminUser) {
      return NextResponse.json(
        { ok: false, error: 'Se requiere rol de Administrador para registrar la tienda en Dropea.' },
        { status: 403 },
      );
    }

    if (!apiKey) {
      return NextResponse.json({
        ok: false,
        configured: false,
        blocked: true,
        message: 'DROPEA_API_KEY no está configurada en el servidor.',
      });
    }

    const targetUrl = String(body.url || storeProfile.storeUrl).trim();
    const targetEmail = OFFICIAL_STORE_EMAIL;
    const urlValidation = isPublicStoreUrl(targetUrl);
    if (!urlValidation.valid) {
      return NextResponse.json(
        { ok: false, error: urlValidation.reason, message: urlValidation.reason },
        { status: 400 },
      );
    }

    // Pre-flight read-only check before any write operation
    const [meRes, existingShopsRes] = await Promise.all([
      dropeaFetch<Record<string, unknown>>('/dropshipper/me'),
      dropeaFetch<unknown>('/dropshipper/shops'),
    ]);

    if (!meRes.ok && (meRes.httpStatus === 401 || meRes.httpStatus === 403)) {
      return NextResponse.json({
        ok: false,
        blocked: true,
        httpStatus: meRes.httpStatus,
        message:
          'La cuenta o API Key no está autorizada todavía en Dropea (HTTP ' +
          meRes.httpStatus +
          '). No se intentó crear la tienda.',
      });
    }

    const existingShops = existingShopsRes.ok
      ? extractPaginatedItems<Record<string, unknown>>(existingShopsRes.data).map(mapDropeaShop)
      : [];

    const targetHost = new URL(targetUrl).hostname.toLowerCase();
    const already = existingShops.find(
      (s) =>
        s.domain.toLowerCase().includes(targetHost) ||
        s.email?.toLowerCase() === targetEmail.toLowerCase(),
    );

    if (already) {
      const detailRes = await dropeaFetch<Record<string, unknown>>(`/dropshipper/shops/${already.id}`);
      const fullShop = detailRes.ok && detailRes.data ? mapDropeaShop(detailRes.data) : already;
      return NextResponse.json({
        ok: true,
        alreadyRegistered: true,
        shop: fullShop,
        storeProfile,
        message: `La tienda externa ya existe en Dropea (#${fullShop.id}, estado ${fullShop.status}).`,
      });
    }

    const idemKey = `shop_${targetHost.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60)}`;
    const createRes = await dropeaFetch<Record<string, unknown>>('/dropshipper/shops', {
      method: 'POST',
      body: {
        url: targetUrl,
        email: targetEmail,
      },
      idempotencyKey: idemKey,
      timeoutMs: 20000,
    });

    if (createRes.isSagaTimeout) {
      const opId = String(createRes.data?.operation_id || idemKey);
      for (let attempt = 0; attempt < 3; attempt++) {
        await new Promise((r) => setTimeout(r, 1500));
        const opRes = await dropeaFetch<Record<string, unknown>>(
          `/dropshipper/operations/${encodeURIComponent(opId)}`,
        );
        if (opRes.ok && opRes.data?.status === 'completed') {
          const resultObj = (opRes.data.result as Record<string, unknown> | undefined) || opRes.data;
          const shop = mapDropeaShop(resultObj);
          const detailRes =
            shop.id > 0
              ? await dropeaFetch<Record<string, unknown>>(`/dropshipper/shops/${shop.id}`)
              : null;
          const finalShop = detailRes?.ok && detailRes.data ? mapDropeaShop(detailRes.data) : shop;
          return NextResponse.json({
            ok: true,
            shop: finalShop,
            storeProfile,
            message: `Tienda externa registrada en Dropea (#${finalShop.id}, estado ${finalShop.status}).`,
          });
        }
      }
      return NextResponse.json({
        ok: false,
        httpStatus: 504,
        operationId: opId,
        message: `La creación superó 15 s (HTTP 504). Consulta tiendas antes de reintentar (operación ${opId}).`,
      });
    }

    if (!createRes.ok || !createRes.data) {
      return NextResponse.json({
        ok: false,
        httpStatus: createRes.httpStatus,
        failureCode: createRes.failureCode,
        message: createRes.message,
      });
    }

    const createdShop = mapDropeaShop(createRes.data);
    const detailRes =
      createdShop.id > 0
        ? await dropeaFetch<Record<string, unknown>>(`/dropshipper/shops/${createdShop.id}`)
        : null;
    const finalShop = detailRes?.ok && detailRes.data ? mapDropeaShop(detailRes.data) : createdShop;

    return NextResponse.json({
      ok: true,
      shop: finalShop,
      storeProfile,
      message: `Tienda registrada en Dropea (#${finalShop.id}, estado ${finalShop.status}). Revisa verificación de email y registros DNS TXT si aplica.`,
    });
  }

  if (action === 'check-shop-domain') {
    const isAdminUser = await checkStaffRole(caller, ['super_admin', 'admin']);
    if (!isAdminUser) {
      return NextResponse.json({ ok: false, error: 'Acceso denegado.' }, { status: 403 });
    }
    const shopId = Number(body.shopId || 0);
    if (!Number.isInteger(shopId) || shopId < 1 || !apiKey) {
      return NextResponse.json({
        ok: false,
        message: !apiKey
          ? 'DROPEA_API_KEY no configurada.'
          : 'Se requiere un store_id numérico válido.',
      });
    }

    const checkRes = await dropeaFetch<Record<string, unknown>>(
      `/dropshipper/shops/${shopId}/domain-verification/check`,
      {
        method: 'POST',
        idempotencyKey: `dns_${shopId}_${Date.now()}`,
      },
    );

    if (!checkRes.ok || !checkRes.data) {
      return NextResponse.json({
        ok: false,
        httpStatus: checkRes.httpStatus,
        failureCode: checkRes.failureCode,
        message: checkRes.message,
      });
    }

    const dv = (checkRes.data.domain_verification as Record<string, unknown> | undefined) || null;
    return NextResponse.json({
      ok: true,
      shopId: Number(checkRes.data.id || shopId),
      status: String(checkRes.data.status || 'UNKNOWN'),
      domainVerification: dv
        ? {
            status: String(dv.status || 'PENDING'),
            txtRecordName: dv.txt_record_name ? String(dv.txt_record_name) : null,
            txtRecordValue: dv.txt_record_value ? String(dv.txt_record_value) : null,
            lastCheckResult: dv.last_check_result ? String(dv.last_check_result) : null,
            autoCheckUntil: dv.auto_check_until ? String(dv.auto_check_until) : null,
          }
        : null,
      message: `Resultado DNS en Dropea: ${String(dv?.last_check_result || checkRes.data.status || 'Comprobado')}`,
    });
  }

  if (action === 'list-categories') {
    const isProductStaff = await checkStaffRole(caller, [
      'super_admin',
      'admin',
      'product_manager',
      'employee',
    ]);
    if (!isProductStaff) {
      return NextResponse.json({ ok: false, error: 'Se requiere rol de catálogo.' }, { status: 403 });
    }
    if (!apiKey) {
      return NextResponse.json({
        ok: false,
        configured: false,
        categories: [],
        message: 'DROPEA_API_KEY no configurada en el servidor.',
      });
    }

    const res = await dropeaFetch<unknown>('/dropshipper/products/categories');
    if (!res.ok) {
      return NextResponse.json({
        ok: false,
        configured: true,
        httpStatus: res.httpStatus,
        categories: [],
        message: res.message,
      });
    }

    const categories = extractPaginatedItems<Record<string, unknown>>(res.data)
      .map(mapDropeaCategory)
      .filter((c) => c.categoryId > 0 && c.name);

    return NextResponse.json({
      ok: true,
      configured: true,
      categories,
    });
  }

  if (action === 'list-products') {
    const isProductStaff = await checkStaffRole(caller, [
      'super_admin',
      'admin',
      'product_manager',
      'employee',
    ]);
    if (!isProductStaff) {
      return NextResponse.json({ ok: false, error: 'Se requiere rol de catálogo.' }, { status: 403 });
    }
    if (!apiKey) {
      return NextResponse.json({
        ok: false,
        configured: false,
        products: [],
        pagination: null,
        message: 'DROPEA_API_KEY no configurada en el servidor.',
      });
    }

    const search = String(body.search || '').trim();
    const category = String(body.category || '').trim();
    const page = Math.max(1, Number(body.page || 1));
    const limit = Math.min(50, Math.max(1, Number(body.limit || 18)));
    const qs = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    if (search) qs.set('search', search);
    if (category && /^[\d,]+$/.test(category)) qs.set('category', category);

    const res = await dropeaFetch<unknown>(`/dropshipper/products?${qs.toString()}`);
    if (!res.ok) {
      return NextResponse.json({
        ok: false,
        configured: true,
        httpStatus: res.httpStatus,
        products: [],
        pagination: null,
        message: res.message,
      });
    }

    const rawItems = extractPaginatedItems<Record<string, unknown>>(res.data);
    const items = rawItems.map(mapDropeaProduct);
    const pagination = extractPaginationMeta(res.data);

    return NextResponse.json({
      ok: true,
      configured: true,
      products: items,
      pagination,
    });
  }

  if (action === 'get-product-detail') {
    const isProductStaff = await checkStaffRole(caller, [
      'super_admin',
      'admin',
      'product_manager',
      'employee',
    ]);
    if (!isProductStaff) {
      return NextResponse.json({ ok: false, error: 'Se requiere rol de catálogo.' }, { status: 403 });
    }
    const dropeaId = String(body.dropeaId || '').trim();
    if (!dropeaId || !apiKey) {
      return NextResponse.json({
        ok: false,
        configured: Boolean(apiKey),
        message: !apiKey ? 'DROPEA_API_KEY no configurada.' : 'Falta dropeaId.',
      });
    }

    const detailRes = await dropeaFetch<Record<string, unknown>>(
      `/dropshipper/products/${encodeURIComponent(dropeaId)}`,
    );
    if (!detailRes.ok || !detailRes.data) {
      return NextResponse.json({
        ok: false,
        configured: true,
        httpStatus: detailRes.httpStatus,
        message: detailRes.message,
      });
    }

    return NextResponse.json({
      ok: true,
      configured: true,
      product: mapDropeaProduct(detailRes.data),
    });
  }

  if (action === 'sync-products') {
    const isProductStaff = await checkStaffRole(caller, [
      'super_admin',
      'admin',
      'product_manager',
    ]);
    if (!isProductStaff) {
      return NextResponse.json(
        { ok: false, error: 'Se requiere rol de gestión de catálogo.' },
        { status: 403 },
      );
    }

    const syncedAt = new Date().toISOString();
    if (!apiKey) {
      return NextResponse.json({
        ok: false,
        configured: false,
        syncedAt,
        products: [],
        message:
          'DROPEA_API_KEY no está configurada en el servidor. No se puede consultar stock ni coste en Dropea.',
      });
    }

    const dropeaIds = Array.isArray(body.dropeaIds)
      ? Array.from(new Set(body.dropeaIds.map((x) => String(x).trim()).filter(Boolean))).slice(
          0,
          40,
        )
      : [];

    if (dropeaIds.length === 0) {
      return NextResponse.json({
        ok: false,
        configured: true,
        syncedAt,
        products: [],
        message: 'No hay productos con dropea_product_id válido para sincronizar.',
      });
    }

    const numericIds = dropeaIds.filter((id) => /^\d+$/.test(id));
    const nonNumericIds = dropeaIds.filter((id) => !/^\d+$/.test(id));
    const mappedList: MappedDropeaProduct[] = [];
    const errors: Array<{ dropeaId: string; error: string }> = [];

    if (numericIds.length > 0) {
      const batchRes = await dropeaFetch<unknown>(
        `/dropshipper/products?id=${encodeURIComponent(numericIds.join(','))}&limit=${Math.min(50, numericIds.length)}`,
      );
      if (!batchRes.ok) {
        return NextResponse.json({
          ok: false,
          configured: true,
          httpStatus: batchRes.httpStatus,
          syncedAt,
          products: [],
          message: batchRes.message,
        });
      }
      const batchItems = extractPaginatedItems<Record<string, unknown>>(batchRes.data);
      for (const raw of batchItems) {
        mappedList.push(mapDropeaProduct(raw));
      }
    }

    for (const extId of nonNumericIds) {
      const singleRes = await dropeaFetch<Record<string, unknown>>(
        `/dropshipper/products/${encodeURIComponent(extId)}`,
      );
      if (singleRes.ok && singleRes.data) {
        mappedList.push(mapDropeaProduct(singleRes.data));
      } else {
        errors.push({ dropeaId: extId, error: singleRes.message });
      }
    }

    const foundSet = new Set(mappedList.map((p) => p.dropeaId));
    const missingIds = dropeaIds.filter((id) => !foundSet.has(id));

    return NextResponse.json({
      ok: true,
      configured: true,
      syncedAt,
      products: mappedList,
      missingIds,
      errors,
      message: `Consulta completada: ${mappedList.length} producto(s) verificados en Dropea España.`,
    });
  }

  if (action === 'resolve-product') {
    const isProductStaff = await checkStaffRole(caller, [
      'super_admin',
      'admin',
      'product_manager',
    ]);
    if (!isProductStaff) {
      return NextResponse.json(
        { ok: false, error: 'Se requiere rol de gestión de catálogo.' },
        { status: 403 },
      );
    }

    const urlOrId = String(body.urlOrId || '').trim();
    const candidate = extractDropeaProductCandidate(urlOrId);
    if (!candidate.valid) {
      return NextResponse.json(
        {
          ok: false,
          manualRequired: true,
          message:
            candidate.reason ||
            'No se pudo extraer un identificador o SKU válido. Introduce el ID numérico o SKU manualmente.',
        },
        { status: 400 },
      );
    }

    if (!apiKey) {
      return NextResponse.json({
        ok: false,
        configured: false,
        manualRequired: true,
        extractedId: candidate.rawCandidate,
        message:
          'DROPEA_API_KEY no está configurada en el servidor. Puedes continuar introduciendo los datos reales del producto manualmente desde tu panel de Dropea (no se inventan datos).',
      });
    }

    if (candidate.numericId !== null) {
      const detailRes = await dropeaFetch<Record<string, unknown>>(
        `/dropshipper/products/${encodeURIComponent(String(candidate.numericId))}`,
      );
      if (detailRes.ok && detailRes.data) {
        return NextResponse.json({
          ok: true,
          configured: true,
          manualRequired: false,
          product: mapDropeaProduct(detailRes.data),
        });
      }
      return NextResponse.json({
        ok: false,
        configured: true,
        manualRequired: true,
        extractedId: candidate.rawCandidate,
        httpStatus: detailRes.httpStatus,
        message: `${detailRes.message} Completa los datos manualmente o prueba otro ID/SKU.`,
      });
    }

    // SKU o texto -> buscar por /dropshipper/products?search=...
    const searchRes = await dropeaFetch<unknown>(
      `/dropshipper/products?search=${encodeURIComponent(candidate.rawCandidate)}&limit=10`,
    );
    const searchItems = searchRes.ok
      ? extractPaginatedItems<Record<string, unknown>>(searchRes.data)
      : [];

    if (searchItems.length > 0) {
      const targetUpper = candidate.rawCandidate.toUpperCase();
      const matched =
        searchItems.find((p) => {
          const vars = Array.isArray(p.variants) ? p.variants : [];
          return vars.some(
            (v) => String((v as Record<string, unknown>).sku || '').toUpperCase() === targetUpper,
          );
        }) || searchItems[0];

      const prodId = matched?.id ?? matched?.product_id;
      if (prodId) {
        const detailRes = await dropeaFetch<Record<string, unknown>>(
          `/dropshipper/products/${encodeURIComponent(String(prodId))}`,
        );
        if (detailRes.ok && detailRes.data) {
          return NextResponse.json({
            ok: true,
            configured: true,
            manualRequired: false,
            product: mapDropeaProduct(detailRes.data),
          });
        }
      }
      return NextResponse.json({
        ok: true,
        configured: true,
        manualRequired: false,
        product: mapDropeaProduct(matched),
      });
    }

    return NextResponse.json({
      ok: false,
      configured: true,
      manualRequired: true,
      extractedId: candidate.rawCandidate,
      httpStatus: searchRes.httpStatus,
      message: `No se encontró ningún producto en Dropea España con referencia "${candidate.rawCandidate}".`,
    });
  }

  if (action === 'check-order-by-ref') {
    const isOrderStaff = await checkStaffRole(caller, ['super_admin', 'admin', 'order_manager']);
    if (!isOrderStaff) {
      return NextResponse.json({ ok: false, error: 'Acceso denegado.' }, { status: 403 });
    }
    const orderNumber = String(body.orderNumber || '').trim();
    if (!orderNumber || !apiKey) {
      return NextResponse.json({
        ok: false,
        configured: Boolean(apiKey),
        found: false,
        message: !apiKey
          ? 'DROPEA_API_KEY no configurada.'
          : 'Falta la referencia externa del pedido.',
      });
    }

    const checkRes = await dropeaFetch<unknown>(
      `/dropshipper/orders?external_order_id=${encodeURIComponent(orderNumber)}&limit=5`,
    );
    if (!checkRes.ok) {
      return NextResponse.json({
        ok: false,
        configured: true,
        found: false,
        httpStatus: checkRes.httpStatus,
        message: checkRes.message,
      });
    }

    const ordersList = extractPaginatedItems<Record<string, unknown>>(checkRes.data);
    const match = ordersList[0] || null;
    if (!match) {
      return NextResponse.json({
        ok: true,
        configured: true,
        found: false,
        message: `No existe ningún pedido previo en Dropea con external_order_id "${orderNumber}". Puedes reenviar con seguridad.`,
      });
    }

    const extId = String(match.id ?? match.order_id ?? '');
    const rawStatus = match.status ? String(match.status) : null;
    const subStatus = match.sub_status ? String(match.sub_status) : null;
    const mapped = mapDropeaStatusToApp(rawStatus, subStatus);

    return NextResponse.json({
      ok: true,
      configured: true,
      found: true,
      externalDropeaId: extId,
      dropeaStatus: mapped.dropeaStatus,
      internalStatus: mapped.internalStatus,
      rawStatus,
      subStatus,
      trackingNumber: match.tracking_number ? String(match.tracking_number) : null,
      trackingUrl: match.tracking_url ? String(match.tracking_url) : null,
      message: `Pedido ya existente en Dropea (ID ${extId}, estado ${rawStatus || 'desconocido'}). Enlazado para evitar duplicados.`,
    });
  }

  if (action === 'create-order') {
    const orderId = String(body.orderId || '').trim();
    const orderNumber = String(body.orderNumber || '').trim();
    const existingExternalId = body.existingExternalId
      ? String(body.existingExternalId).trim()
      : null;

    const isOrderStaff = await checkStaffRole(caller, ['super_admin', 'admin', 'order_manager']);
    const orderRecord = orderId
      ? await fetchAuthorizedFirestoreOrder(caller, orderId, isOrderStaff)
      : { owned: false };

    if (!isOrderStaff && !orderRecord.owned) {
      return NextResponse.json(
        { ok: false, error: 'No autorizado para transmitir este pedido.' },
        { status: 403 },
      );
    }

    if (!orderId || !orderNumber) {
      return NextResponse.json(
        { ok: false, error: 'Identificador o número de pedido faltante.' },
        { status: 400 },
      );
    }

    if (existingExternalId) {
      return NextResponse.json({
        ok: false,
        duplicatePrevented: true,
        message: `Este pedido ya tiene el ID externo ${existingExternalId}. Reenvío bloqueado para evitar duplicados.`,
      });
    }

    const attemptIso = new Date().toISOString();

    if (!apiKey) {
      await recordOrderTransmitResult({
        orderId,
        orderNumber,
        dropeaStatus: 'requires_manual',
        lastTransmitAttemptAt: attemptIso,
        lastErrorMessage: 'DROPEA_API_KEY pendiente de configuración en el servidor.',
      });
      return NextResponse.json({
        ok: false,
        configured: false,
        dropeaStatus: 'requires_manual',
        lastTransmitAttemptAt: attemptIso,
        message:
          'Pedido guardado en Firestore. DROPEA_API_KEY no está configurada en este entorno; utiliza gestión logística manual.',
      });
    }

    // 1. Verificar duplicados y autorización real en Dropea ANTES de crear
    const preCheck = await dropeaFetch<unknown>(
      `/dropshipper/orders?external_order_id=${encodeURIComponent(orderNumber)}&limit=3`,
    );
    if (!preCheck.ok && (preCheck.httpStatus === 401 || preCheck.httpStatus === 403)) {
      const blockMsg =
        'La cuenta de Dropea aún no está autorizada (HTTP ' +
        preCheck.httpStatus +
        '). Pedido mantenido en Firestore sin intentar escritura en Dropea.';
      await recordOrderTransmitResult({
        orderId,
        orderNumber,
        dropeaStatus: 'requires_manual',
        lastTransmitAttemptAt: attemptIso,
        lastErrorMessage: blockMsg,
      });
      return NextResponse.json({
        ok: false,
        configured: true,
        blocked: true,
        dropeaStatus: 'requires_manual',
        lastTransmitAttemptAt: attemptIso,
        message: blockMsg,
      });
    }

    const preCheckItems = preCheck.ok
      ? extractPaginatedItems<Record<string, unknown>>(preCheck.data)
      : [];
    if (preCheckItems.length > 0) {
      const existingOrd = preCheckItems[0];
      const foundId = String(existingOrd.id ?? existingOrd.order_id ?? '');
      const rawStatus = existingOrd.status ? String(existingOrd.status) : 'PENDING';
      const subStatus = existingOrd.sub_status ? String(existingOrd.sub_status) : null;
      const mapped = mapDropeaStatusToApp(rawStatus, subStatus);
      if (foundId) {
        await recordOrderTransmitResult({
          orderId,
          orderNumber,
          externalDropeaId: foundId,
          dropeaStatus: mapped.dropeaStatus,
          dropeaRawStatus: rawStatus,
          dropeaSubStatus: subStatus,
          trackingNumber: existingOrd.tracking_number
            ? String(existingOrd.tracking_number)
            : null,
          trackingUrl: existingOrd.tracking_url ? String(existingOrd.tracking_url) : null,
          lastTransmitAttemptAt: attemptIso,
          lastErrorMessage: null,
        });
        return NextResponse.json({
          ok: true,
          configured: true,
          alreadyExistedInDropea: true,
          dropeaStatus: mapped.dropeaStatus,
          dropeaRawStatus: rawStatus,
          dropeaSubStatus: subStatus,
          externalDropeaId: foundId,
          lastTransmitAttemptAt: attemptIso,
          message: `El pedido ya estaba registrado en Dropea con ID ${foundId} (${rawStatus}). Enlazado sin crear duplicado.`,
        });
      }
    }

    // 2. Resolver store_id oficial y verificar que la tienda está ACTIVE en Dropea
    const explicitStoreId = Number(body.storeId || 0);
    const storeResolved =
      Number.isInteger(explicitStoreId) && explicitStoreId >= 1
        ? { storeId: explicitStoreId }
        : await resolveDefaultStoreId();

    if (!storeResolved.storeId) {
      const errMsg =
        storeResolved.error || 'No se pudo obtener un store_id activo en Dropea.';
      await recordOrderTransmitResult({
        orderId,
        orderNumber,
        dropeaStatus: 'requires_manual',
        lastTransmitAttemptAt: attemptIso,
        lastErrorMessage: errMsg,
      });
      return NextResponse.json({
        ok: false,
        configured: true,
        dropeaStatus: 'requires_manual',
        lastTransmitAttemptAt: attemptIso,
        message: errMsg,
      });
    }

    // 3. Resolver variant_id numérico de cada artículo usando los ítems verificados en Firestore cuando existan
    const rawItems =
      orderRecord.owned && orderRecord.items && orderRecord.items.length > 0
        ? orderRecord.items
        : Array.isArray(body.items)
          ? (body.items as Array<Record<string, unknown>>)
          : [];
    const lineItems: Array<{ variant_id: number; quantity: number; unit_price: number }> = [];
    for (const item of rawItems) {
      const variantId = await resolveNumericVariantId(item);
      if (!variantId) {
        const msg = `El artículo "${String(item.name || item.sku || '')}" no tiene un variant_id numérico de Dropea asignado. Asígnalo en Catálogo o usa contingencia manual.`;
        await recordOrderTransmitResult({
          orderId,
          orderNumber,
          dropeaStatus: 'requires_manual',
          lastTransmitAttemptAt: attemptIso,
          lastErrorMessage: msg,
        });
        return NextResponse.json({
          ok: false,
          configured: true,
          dropeaStatus: 'requires_manual',
          lastTransmitAttemptAt: attemptIso,
          message: msg,
        });
      }
      lineItems.push({
        variant_id: variantId,
        quantity: Math.max(1, Math.floor(Number(item.quantity) || 1)),
        unit_price: Number(Number(item.unitPriceEur || 0).toFixed(2)),
      });
    }

    const cust =
      (orderRecord.owned && orderRecord.customerSnapshot) ||
      (body.customerSnapshot as Record<string, unknown>) ||
      {};
    const { firstName, lastName } = splitSpainName(String(cust.fullName || 'Cliente España'));
    const phoneInfo = formatSpainPhone(String(cust.phone || ''));
    const { addressLine1, addressLine2 } = formatSpainShippingAddressLines(
      String(cust.address || ''),
      cust.deliveryReference ? String(cust.deliveryReference) : undefined,
    );

    const dropeaPayload = {
      store_id: storeResolved.storeId,
      payment_method: 'COD',
      external_order_id: orderNumber,
      line_items: lineItems,
      customer_details: {
        name: String(cust.fullName || `${firstName} ${lastName}`).trim(),
        email: String(cust.email || '').trim(),
        phone: phoneInfo.full,
        phone_country: 'ES',
        ...(phoneInfo.areaCode ? { area_code: phoneInfo.areaCode } : {}),
        ...(phoneInfo.localNumber ? { phone_number: phoneInfo.localNumber } : {}),
        shipping_address: {
          first_name: firstName,
          last_name: lastName,
          address_line_1: addressLine1,
          ...(addressLine2 ? { address_line_2: addressLine2 } : {}),
          city: String(cust.city || '').trim(),
          state: String(cust.state || '').trim(),
          postal_code: String(cust.postalCode || '').trim(),
          country: 'ES',
        },
      },
    };

    // IMPORTANTE: POST /dropshipper/orders crea el pedido en estado PENDING.
    // NUNCA llamar a POST /dropshipper/orders/{id}/confirm ni /cancel.
    const idemKey = `ord_${orderId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)}`;
    const createRes = await dropeaFetch<Record<string, unknown>>('/dropshipper/orders', {
      method: 'POST',
      body: dropeaPayload,
      idempotencyKey: idemKey,
      timeoutMs: 20000,
    });

    if (createRes.isSagaTimeout) {
      const opId = String(createRes.data?.operation_id || idemKey);
      for (let attempt = 0; attempt < 3; attempt++) {
        await new Promise((r) => setTimeout(r, 1500));
        const opRes = await dropeaFetch<Record<string, unknown>>(
          `/dropshipper/operations/${encodeURIComponent(opId)}`,
        );
        if (opRes.ok && opRes.data?.status === 'completed') {
          const opResult = (opRes.data.result as Record<string, unknown> | undefined) || opRes.data;
          const externalId = String(opResult.id ?? opResult.order_id ?? '');
          if (externalId) {
            await recordOrderTransmitResult({
              orderId,
              orderNumber,
              externalDropeaId: externalId,
              dropeaStatus: 'pending_dropea_approval',
              dropeaRawStatus: String(opResult.status || 'PENDING'),
              lastTransmitAttemptAt: attemptIso,
              lastErrorMessage: null,
            });
            return NextResponse.json({
              ok: true,
              configured: true,
              dropeaStatus: 'pending_dropea_approval',
              dropeaRawStatus: String(opResult.status || 'PENDING'),
              externalDropeaId: externalId,
              lastTransmitAttemptAt: attemptIso,
              message:
                'Pedido creado en Dropea en cola PENDING (confirmado tras operación asíncrona). Requiere aprobación manual en Dropea.',
            });
          }
        }
        if (opRes.ok && opRes.data?.status === 'failed') {
          const failMsg = String(opRes.data.error || createRes.message);
          await recordOrderTransmitResult({
            orderId,
            orderNumber,
            dropeaStatus: 'error',
            lastTransmitAttemptAt: attemptIso,
            lastErrorMessage: failMsg,
          });
          return NextResponse.json({
            ok: false,
            configured: true,
            dropeaStatus: 'error',
            lastTransmitAttemptAt: attemptIso,
            message: `Dropea rechazó el pedido tras verificación de operación: ${failMsg}`,
          });
        }
      }

      await recordOrderTransmitResult({
        orderId,
        orderNumber,
        dropeaStatus: 'inconclusive',
        lastTransmitAttemptAt: attemptIso,
        lastErrorMessage: `Operación ${opId} aún en curso (HTTP 504). Verifica antes de reenviar.`,
      });
      return NextResponse.json({
        ok: false,
        configured: true,
        dropeaStatus: 'inconclusive',
        operationId: opId,
        lastTransmitAttemptAt: attemptIso,
        message:
          'La solicitud superó los 15 s (HTTP 504) y sigue procesándose. Usa "Verificar en Dropea antes de reenviar" en Pedidos para evitar duplicados.',
      });
    }

    if (!createRes.ok) {
      const status = createRes.timedOut ? 'inconclusive' : 'error';
      await recordOrderTransmitResult({
        orderId,
        orderNumber,
        dropeaStatus: status,
        lastTransmitAttemptAt: attemptIso,
        lastErrorMessage: createRes.message,
      });
      return NextResponse.json({
        ok: false,
        configured: true,
        dropeaStatus: status,
        httpStatus: createRes.httpStatus,
        failureCode: createRes.failureCode,
        lastTransmitAttemptAt: attemptIso,
        message: createRes.timedOut
          ? 'No se recibió confirmación a tiempo de Dropea. Verifica por external_order_id antes de reintentar.'
          : `Dropea rechazó la creación (HTTP ${createRes.httpStatus}): ${createRes.message}`,
      });
    }

    const createdData = createRes.data || {};
    const externalId = String(createdData.id ?? createdData.order_id ?? '');
    if (!externalId) {
      await recordOrderTransmitResult({
        orderId,
        orderNumber,
        dropeaStatus: 'inconclusive',
        lastTransmitAttemptAt: attemptIso,
        lastErrorMessage: 'Dropea respondió 2xx sin identificador numérico de pedido.',
      });
      return NextResponse.json({
        ok: false,
        configured: true,
        dropeaStatus: 'inconclusive',
        lastTransmitAttemptAt: attemptIso,
        message:
          'Respuesta de Dropea sin identificador de pedido claro. Comprueba en Dropea antes de reenviar.',
      });
    }

    const rawStatus = createdData.status ? String(createdData.status) : 'PENDING';
    const subStatus = createdData.sub_status ? String(createdData.sub_status) : 'PENDING';

    await recordOrderTransmitResult({
      orderId,
      orderNumber,
      externalDropeaId: externalId,
      dropeaStatus: 'pending_dropea_approval',
      dropeaRawStatus: rawStatus,
      dropeaSubStatus: subStatus,
      lastTransmitAttemptAt: attemptIso,
      lastErrorMessage: null,
    });

    return NextResponse.json({
      ok: true,
      configured: true,
      dropeaStatus: 'pending_dropea_approval',
      dropeaRawStatus: rawStatus,
      dropeaSubStatus: subStatus,
      externalDropeaId: externalId,
      lastTransmitAttemptAt: attemptIso,
      message:
        'Pedido creado en Dropea en estado PENDING (sin auto-aprobación). Revísalo y apruébalo manualmente en Dropea.',
    });
  }

  if (action === 'sync-order') {
    const isOrderStaff = await checkStaffRole(caller, ['super_admin', 'admin', 'order_manager']);
    if (!isOrderStaff) {
      return NextResponse.json({ ok: false, error: 'Acceso denegado.' }, { status: 403 });
    }
    const externalId = String(body.externalDropeaId || '').trim();
    if (!externalId || !apiKey) {
      return NextResponse.json({
        ok: false,
        message: !apiKey
          ? 'DROPEA_API_KEY no configurada.'
          : 'No hay un ID externo de Dropea registrado para consultar.',
      });
    }

    const res = await dropeaFetch<Record<string, unknown>>(
      `/dropshipper/orders/${encodeURIComponent(externalId)}`,
    );
    if (!res.ok || !res.data) {
      return NextResponse.json({
        ok: false,
        httpStatus: res.httpStatus,
        message: res.message,
      });
    }

    const ord = (res.data.order && typeof res.data.order === 'object'
      ? res.data.order
      : res.data) as Record<string, unknown>;
    const rawStatus = ord.status ? String(ord.status) : 'desconocido';
    const subStatus = ord.sub_status ? String(ord.sub_status) : null;
    const mapped = mapDropeaStatusToApp(rawStatus, subStatus);
    const trackingNumber = ord.tracking_number ? String(ord.tracking_number) : null;
    const trackingUrl = ord.tracking_url ? String(ord.tracking_url) : null;

    return NextResponse.json({
      ok: true,
      rawStatus,
      subStatus,
      dropeaStatus: mapped.dropeaStatus,
      internalStatus: mapped.internalStatus,
      trackingNumber,
      trackingUrl,
      carrier: ord.carrier ? String(ord.carrier) : null,
    });
  }

  if (action === 'list-issues') {
    const isOrderStaff = await checkStaffRole(caller, ['super_admin', 'admin', 'order_manager']);
    if (!isOrderStaff) {
      return NextResponse.json({ ok: false, error: 'Acceso denegado.' }, { status: 403 });
    }
    const ledger = await getWebhookLedgerSnapshot();
    const webhookIssues = Object.values(ledger.issues);

    if (!apiKey) {
      return NextResponse.json({
        ok: true,
        configured: false,
        apiIssues: [],
        webhookIssues,
        message: 'DROPEA_API_KEY no configurada; se muestran las incidencias recibidas por webhook.',
      });
    }

    const res = await dropeaFetch<unknown>('/dropshipper/issues?limit=25');
    return NextResponse.json({
      ok: res.ok,
      configured: true,
      apiIssues: res.ok ? extractPaginatedItems<Record<string, unknown>>(res.data) : [],
      webhookIssues,
      message: res.ok ? 'Incidencias consultadas en Dropea.' : res.message,
    });
  }

  if (action === 'webhook-ledger') {
    const isStaff = await checkStaffRole(caller, ['super_admin', 'admin', 'order_manager']);
    if (!isStaff) {
      return NextResponse.json({ ok: false, error: 'Acceso denegado.' }, { status: 403 });
    }
    const ledger = await getWebhookLedgerSnapshot();
    return NextResponse.json({
      ok: true,
      ...webhookUrls,
      secretConfigured: safeConfig.dropeaWebhookSecretConfigured,
      ledger,
    });
  }

  if (action === 'mark-webhooks-reconciled') {
    const isOrderStaff = await checkStaffRole(caller, ['super_admin', 'admin', 'order_manager']);
    if (!isOrderStaff) {
      return NextResponse.json({ ok: false, error: 'Acceso denegado.' }, { status: 403 });
    }
    await markLedgerReconciled({
      eventIds: Array.isArray(body.eventIds) ? body.eventIds.map(String) : [],
      orderKeys: Array.isArray(body.orderKeys) ? body.orderKeys.map(String) : [],
    });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: false, error: 'Acción no soportada.' }, { status: 400 });
}
