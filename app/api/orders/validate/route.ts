import { NextRequest, NextResponse } from 'next/server';
import firebaseConfig from '../../../../firebase-applet-config.json';
import { verifyFirebaseIdToken } from '@/lib/server-auth';
import type { OrderItemSnapshot } from '@/lib/types';

interface FirestoreRestValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  nullValue?: null;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

function decodeValue(val: FirestoreRestValue | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('nullValue' in val) return null;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map((item) => decodeValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeDocFields(fields: Record<string, FirestoreRestValue> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeValue(v);
  }
  return out;
}

export async function POST(req: NextRequest) {
  const caller = await verifyFirebaseIdToken(req);
  if (!caller || !caller.emailVerified) {
    return NextResponse.json(
      { ok: false, error: 'Inicia sesión con tu correo verificado para validar tu pedido.' },
      { status: 401 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'Solicitud JSON inválida.' }, { status: 400 });
  }

  const rawItems = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [];
  if (rawItems.length === 0 || rawItems.length > 25) {
    return NextResponse.json(
      { ok: false, error: 'El carrito debe contener entre 1 y 25 líneas de producto.' },
      { status: 400 },
    );
  }

  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  const baseFsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents`;

  const validatedItems: OrderItemSnapshot[] = [];
  let subtotalEur = 0;

  for (const raw of rawItems) {
    const productId = String(raw.productId || '').trim();
    const quantity = Math.floor(Number(raw.quantity || 0));
    const selectedVariantName = typeof raw.variant === 'string' ? raw.variant.trim() : '';

    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(productId) || quantity < 1 || quantity > 50) {
      return NextResponse.json(
        { ok: false, error: 'Producto o cantidad no válida en el carrito.' },
        { status: 400 },
      );
    }

    const prodRes = await fetch(`${baseFsUrl}/products/${encodeURIComponent(productId)}`, {
      headers: { Authorization: `Bearer ${caller.idToken}` },
      cache: 'no-store',
    });
    if (!prodRes.ok) {
      return NextResponse.json(
        { ok: false, error: `Uno de los productos del carrito ya no está disponible (${productId}).` },
        { status: 400 },
      );
    }

    const prodDoc = (await prodRes.json()) as { fields?: Record<string, FirestoreRestValue> };
    const p = decodeDocFields(prodDoc.fields);
    if (p.status !== 'published') {
      return NextResponse.json(
        { ok: false, error: `El producto "${String(p.name || productId)}" no está publicado actualmente.` },
        { status: 400 },
      );
    }

    const variants = Array.isArray(p.variants) ? (p.variants as Array<Record<string, unknown>>) : [];
    const matchedVariant = selectedVariantName
      ? variants.find((v) => String(v.name || '').trim() === selectedVariantName)
      : undefined;

    if (selectedVariantName && variants.length > 0 && !matchedVariant) {
      return NextResponse.json(
        { ok: false, error: `La variante "${selectedVariantName}" ya no está disponible.` },
        { status: 400 },
      );
    }

    const variantStock =
      matchedVariant && typeof matchedVariant.stock === 'number' ? matchedVariant.stock : null;
    const productStock = typeof p.stock === 'number' ? p.stock : null;
    const effectiveStock = variantStock !== null ? variantStock : productStock;

    if (effectiveStock !== null && effectiveStock < quantity) {
      return NextResponse.json(
        {
          ok: false,
          error: `Stock insuficiente para "${String(p.name || productId)}" (disponible: ${effectiveStock}).`,
        },
        { status: 400 },
      );
    }

    const promoPrice =
      typeof p.promoPriceEur === 'number' && p.promoPriceEur > 0 && p.promoPriceEur < Number(p.priceEur)
        ? Number(p.promoPriceEur)
        : null;
    const variantPrice =
      matchedVariant && typeof matchedVariant.priceEur === 'number' && matchedVariant.priceEur > 0
        ? Number(matchedVariant.priceEur)
        : null;
    const unitPriceEur = Number((variantPrice ?? promoPrice ?? Number(p.priceEur)).toFixed(2));
    if (!Number.isFinite(unitPriceEur) || unitPriceEur <= 0) {
      return NextResponse.json(
        { ok: false, error: `Precio inválido para "${String(p.name || productId)}".` },
        { status: 400 },
      );
    }

    const lineTotalEur = Number((unitPriceEur * quantity).toFixed(2));
    subtotalEur = Number((subtotalEur + lineTotalEur).toFixed(2));

    const images = Array.isArray(p.images) ? (p.images as string[]) : [];
    const resolvedVariantId =
      matchedVariant && typeof matchedVariant.dropeaVariantId === 'number'
        ? matchedVariant.dropeaVariantId
        : variants[0] && typeof variants[0].dropeaVariantId === 'number'
          ? variants[0].dropeaVariantId
          : null;

    validatedItems.push({
      productId,
      dropeaId: String(p.dropeaId || ''),
      dropeaVariantId: resolvedVariantId,
      sku: String(matchedVariant?.sku || p.sku || ''),
      name: String(p.name || '').slice(0, 180),
      variant: selectedVariantName,
      quantity,
      unitPriceEur,
      lineTotalEur,
      imageUrl: images[0] || '',
    });
  }

  let appliedPromoCode: string | null = null;
  let discountEur = 0;
  const rawPromo = typeof body.promoCode === 'string' ? body.promoCode.trim().toUpperCase() : '';

  if (rawPromo) {
    try {
      const promosRes = await fetch(
        `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents:runQuery`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${caller.idToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: 'promotions' }],
              where: {
                compositeFilter: {
                  op: 'AND',
                  filters: [
                    {
                      fieldFilter: {
                        field: { fieldPath: 'active' },
                        op: 'EQUAL',
                        value: { booleanValue: true },
                      },
                    },
                    {
                      fieldFilter: {
                        field: { fieldPath: 'code' },
                        op: 'EQUAL',
                        value: { stringValue: rawPromo },
                      },
                    },
                  ],
                },
              },
              limit: 1,
            },
          }),
          cache: 'no-store',
        },
      );

      if (promosRes.ok) {
        const rows = (await promosRes.json()) as Array<{
          document?: { fields?: Record<string, FirestoreRestValue> };
        }>;
        const promoFields = rows.find((r) => r.document?.fields)?.document?.fields;
        if (promoFields) {
          const promo = decodeDocFields(promoFields);
          const minOrder = Number(promo.minOrderEur || 0);
          const discountVal = Number(promo.discountValue || 0);
          if (subtotalEur >= minOrder && discountVal > 0) {
            appliedPromoCode = rawPromo;
            if (promo.discountType === 'percentage') {
              discountEur = Number(((subtotalEur * Math.min(100, discountVal)) / 100).toFixed(2));
            } else {
              discountEur = Number(Math.min(subtotalEur, discountVal).toFixed(2));
            }
          }
        }
      }
    } catch {
      // Ignore promo query failures cleanly
    }
  }

  const shippingEur = 0;
  const totalEur = Math.max(1, Number((subtotalEur - discountEur + shippingEur).toFixed(2)));

  return NextResponse.json({
    ok: true,
    items: validatedItems,
    subtotalEur,
    discountEur,
    shippingEur,
    totalEur,
    promoCode: appliedPromoCode,
  });
}
