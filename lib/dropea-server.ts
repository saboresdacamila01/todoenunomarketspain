import crypto from 'node:crypto';
import type {
  DropeaCategoryItem,
  DropeaShopRecord,
  DropeaSyncStatus,
  InternalOrderStatus,
} from './types';

export const DEFAULT_DROPEA_SPAIN_BASE = 'https://es.public-api.dropea.com';
export const OFFICIAL_STORE_NAME = 'Todo En Uno Market';
export const OFFICIAL_STORE_EMAIL = 'todoenunomarket1@gmail.com';

export interface SafeDropeaConfig {
  dropeaConfigured: boolean;
  dropeaApiBaseConfigured: boolean;
  baseUrl: string;
  baseUrlSource: 'DROPEA_API_BASE' | 'DROPEA_API_BASE_URL' | 'official_es_default';
  dropeaWebhookSecretConfigured: boolean;
  exchangeRateApiKeyConfigured: boolean;
  market: 'ES';
  currency: 'EUR';
}

export function getDropeaBaseUrl(): {
  baseUrl: string;
  configuredExplicitly: boolean;
  source: 'DROPEA_API_BASE' | 'DROPEA_API_BASE_URL' | 'official_es_default';
} {
  const primary = process.env.DROPEA_API_BASE?.trim();
  const legacy = process.env.DROPEA_API_BASE_URL?.trim();
  const raw = primary || legacy || DEFAULT_DROPEA_SPAIN_BASE;
  const cleaned = raw.replace(/\/+$/, '').replace(/\/dropshipper$/i, '');

  return {
    baseUrl: cleaned || DEFAULT_DROPEA_SPAIN_BASE,
    configuredExplicitly: Boolean(primary || legacy),
    source: primary
      ? 'DROPEA_API_BASE'
      : legacy
        ? 'DROPEA_API_BASE_URL'
        : 'official_es_default',
  };
}

export function getDropeaSafeConfig(): SafeDropeaConfig {
  const baseInfo = getDropeaBaseUrl();
  return {
    dropeaConfigured: Boolean(process.env.DROPEA_API_KEY?.trim()),
    dropeaApiBaseConfigured: baseInfo.configuredExplicitly,
    baseUrl: baseInfo.baseUrl,
    baseUrlSource: baseInfo.source,
    dropeaWebhookSecretConfigured: Boolean(process.env.DROPEA_WEBHOOK_SECRET?.trim()),
    exchangeRateApiKeyConfigured: Boolean(process.env.EXCHANGE_RATE_API_KEY?.trim()),
    market: 'ES',
    currency: 'EUR',
  };
}

export function getWebhookPublicUrls(requestOrigin?: string): {
  baseOrigin: string;
  ordersWebhookUrl: string;
  issuesWebhookUrl: string;
} {
  const envOrigin =
    process.env.APP_URL?.trim() ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : '');
  const cleanOrigin = (
    envOrigin ||
    requestOrigin ||
    'https://todoenunomarket.vercel.app'
  ).replace(/\/+$/, '');

  return {
    baseOrigin: cleanOrigin,
    ordersWebhookUrl: `${cleanOrigin}/api/webhooks/dropea/orders`,
    issuesWebhookUrl: `${cleanOrigin}/api/webhooks/dropea/issues`,
  };
}

export function getOfficialStoreProfile(requestOrigin?: string): {
  storeName: string;
  storeEmail: string;
  storeUrl: string;
  storeType: 'GENERIC';
} {
  const { baseOrigin } = getWebhookPublicUrls(requestOrigin);
  return {
    storeName: OFFICIAL_STORE_NAME,
    storeEmail: OFFICIAL_STORE_EMAIL,
    storeUrl: baseOrigin,
    storeType: 'GENERIC',
  };
}

export function getDropeaSecretsServerOnly(): {
  apiKey: string;
  webhookSecret: string;
  baseUrl: string;
} {
  return {
    apiKey: process.env.DROPEA_API_KEY?.trim() || '',
    webhookSecret: process.env.DROPEA_WEBHOOK_SECRET?.trim() || '',
    baseUrl: getDropeaBaseUrl().baseUrl,
  };
}

export function computeDropeaHmacSignature(rawBody: Buffer | string, secretUtf8: string): string {
  const digest = crypto.createHmac('sha256', secretUtf8).update(rawBody).digest('base64');
  return `sha256=${digest}`;
}

export function verifyDropeaWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | null | undefined,
  secretUtf8?: string,
): { valid: boolean; reason?: string } {
  const secret = (secretUtf8 ?? process.env.DROPEA_WEBHOOK_SECRET ?? '').trim();
  if (!secret) {
    return {
      valid: false,
      reason: 'DROPEA_WEBHOOK_SECRET no está configurada en el servidor.',
    };
  }
  const provided = (signatureHeader || '').trim();
  if (!provided || !provided.startsWith('sha256=')) {
    return {
      valid: false,
      reason: 'Cabecera X-Dropea-Signature ausente o sin prefijo sha256=.',
    };
  }

  const expected = computeDropeaHmacSignature(rawBody, secret);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) {
    return { valid: false, reason: 'Firma HMAC inválida (longitud no coincidente).' };
  }
  const match = crypto.timingSafeEqual(a, b);
  return match ? { valid: true } : { valid: false, reason: 'Firma HMAC inválida.' };
}

export function runDropeaHmacSelfTest(): {
  passed: boolean;
  negativeCheckPassed: boolean;
  expectedFormat: string;
  details: string;
} {
  const sampleSecret = '6f2e8a1b9c04d3e7f8a21b4c5d6e7f809a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d';
  const sampleBody =
    '{"topic":"order.created","market":"ES","event_id":"11111111-2222-4333-8444-555555555555","event_at":"2026-06-01T12:00:00.000Z","resource_id":1001,"resource":{"order_id":1001}}';
  const sig = computeDropeaHmacSignature(sampleBody, sampleSecret);
  const pos = verifyDropeaWebhookSignature(Buffer.from(sampleBody, 'utf8'), sig, sampleSecret);
  const neg = verifyDropeaWebhookSignature(
    Buffer.from(`${sampleBody} `, 'utf8'),
    sig,
    sampleSecret,
  );
  return {
    passed: pos.valid,
    negativeCheckPassed: !neg.valid,
    expectedFormat: 'sha256=<base64(HMAC-SHA256(raw_body, secret_utf8))>',
    details:
      pos.valid && !neg.valid
        ? 'Validación HMAC-SHA256 en bytes crudos verificada con comparación en tiempo constante.'
        : 'Fallo en verificación local HMAC-SHA256.',
  };
}

export interface DropeaApiResult<T = unknown> {
  ok: boolean;
  httpStatus: number;
  data: T | null;
  message: string;
  failureCode?: string;
  failureType?: string;
  rateLimitRemaining?: number | null;
  timedOut?: boolean;
  isSagaTimeout?: boolean;
  idempotencyKey?: string;
}

export async function dropeaFetch<T = unknown>(
  endpointPath: string,
  options?: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    idempotencyKey?: string;
    timeoutMs?: number;
  },
): Promise<DropeaApiResult<T>> {
  const { apiKey, baseUrl } = getDropeaSecretsServerOnly();
  if (!apiKey) {
    return {
      ok: false,
      httpStatus: 0,
      data: null,
      message: 'DROPEA_API_KEY no está configurada en el servidor.',
      failureCode: 'MISSING_API_KEY',
    };
  }

  const method = options?.method || 'GET';
  const needsIdempotency = ['POST', 'PATCH', 'PUT', 'DELETE'].includes(method);
  const idemKey = needsIdempotency
    ? (options?.idempotencyKey || crypto.randomUUID()).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 255)
    : undefined;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
  };
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (idemKey) {
    headers['Idempotency-Key'] = idemKey;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options?.timeoutMs ?? 18000);

  try {
    const cleanPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
    const res = await fetch(`${baseUrl}${cleanPath}`, {
      method,
      headers,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
      cache: 'no-store',
    });

    const rateRemRaw = res.headers.get('x-ratelimit-remaining');
    const rateLimitRemaining = rateRemRaw !== null ? Number(rateRemRaw) : null;

    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = null;
    }

    const failure = (parsed?.failure as Record<string, unknown> | undefined) || undefined;
    const envelopeData = (parsed?.data !== undefined ? parsed.data : parsed) as T | null;

    if (res.status === 504) {
      return {
        ok: false,
        httpStatus: 504,
        data: envelopeData,
        message: String(
          parsed?.message ||
            'La operación excedió los 15 s (HTTP 504). Debe consultarse el estado mediante GET /dropshipper/operations/{operation_id}.',
        ),
        failureCode: String(failure?.code || 'GATEWAY_TIMEOUT'),
        failureType: String(failure?.type || 'TIMEOUT'),
        rateLimitRemaining,
        isSagaTimeout: true,
        idempotencyKey: idemKey,
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        httpStatus: res.status,
        data: envelopeData,
        message: String(
          failure?.message || parsed?.message || `Dropea respondió HTTP ${res.status}.`,
        ),
        failureCode: failure?.code ? String(failure.code) : undefined,
        failureType: failure?.type ? String(failure.type) : undefined,
        rateLimitRemaining,
        idempotencyKey: idemKey,
      };
    }

    return {
      ok: true,
      httpStatus: res.status,
      data: envelopeData,
      message: String(parsed?.message || 'Operación completada en Dropea.'),
      rateLimitRemaining,
      idempotencyKey: idemKey,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      httpStatus: 0,
      data: null,
      message: isAbort
        ? 'Tiempo de espera agotado al contactar con la API de Dropea.'
        : 'Error de red al conectar con la API de Dropea.',
      timedOut: isAbort,
      idempotencyKey: idemKey,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function extractPaginatedItems<T = Record<string, unknown>>(data: unknown): T[] {
  if (Array.isArray(data)) return data as T[];
  if (!data || typeof data !== 'object') return [];
  const obj = data as Record<string, unknown>;
  for (const key of ['items', 'shops', 'products', 'orders', 'issues', 'webhooks', 'categories']) {
    if (Array.isArray(obj[key])) return obj[key] as T[];
  }
  return [];
}

export function extractPaginationMeta(data: unknown): {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
} | null {
  if (!data || typeof data !== 'object') return null;
  const pag = (data as Record<string, unknown>).pagination;
  if (!pag || typeof pag !== 'object') return null;
  const p = pag as Record<string, unknown>;
  const page = Number(p.page || 1);
  const limit = Number(p.limit || 20);
  const total = Number(p.total || 0);
  const totalPages = Number(p.total_pages ?? p.totalPages ?? (limit > 0 ? Math.ceil(total / limit) : 1));
  return { page, limit, total, totalPages };
}

export function mapDropeaShop(raw: Record<string, unknown>): DropeaShopRecord {
  const src = (raw.shop && typeof raw.shop === 'object'
    ? raw.shop
    : raw) as Record<string, unknown>;
  const dvRaw = src.domain_verification as Record<string, unknown> | undefined | null;
  return {
    id: Number(src.id || 0),
    name: String(src.name || OFFICIAL_STORE_NAME),
    domain: String(src.domain || ''),
    email: src.email ? String(src.email) : null,
    storeType: String(src.store_type || 'GENERIC'),
    status: String(src.status || 'UNKNOWN'),
    active: Boolean(src.active),
    domainVerification: dvRaw
      ? {
          status: String(dvRaw.status || 'PENDING'),
          txtRecordName: dvRaw.txt_record_name ? String(dvRaw.txt_record_name) : null,
          txtRecordValue: dvRaw.txt_record_value ? String(dvRaw.txt_record_value) : null,
          lastCheckResult: dvRaw.last_check_result ? String(dvRaw.last_check_result) : null,
          autoCheckUntil: dvRaw.auto_check_until ? String(dvRaw.auto_check_until) : null,
        }
      : null,
    createdAt: src.created_at ? String(src.created_at) : null,
    updatedAt: src.updated_at ? String(src.updated_at) : null,
  };
}

export function mapDropeaCategory(raw: Record<string, unknown>): DropeaCategoryItem {
  return {
    categoryId: Number(raw.category_id ?? raw.id ?? 0),
    name: String(raw.name || ''),
    parentId:
      raw.parent_id !== undefined && raw.parent_id !== null ? Number(raw.parent_id) : null,
  };
}

export function buildDropeaMediaProxyUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  // Rewrite protected Dropea media endpoints (/api/media/file/product/{24hex}/{mediaId})
  // to our backend proxy route /api/dropea/media/[pid]/[mid] so Bearer token stays on server.
  const match = trimmed.match(
    /(?:https?:\/\/[^/]+)?\/api\/media\/file\/product\/([a-fA-F0-9]{24})\/([A-Za-z0-9._-]{1,200})(?:\?.*)?$/i,
  );
  if (match) {
    return `/api/dropea/media/${match[1]}/${encodeURIComponent(match[2])}`;
  }
  return trimmed;
}

export function extractDropeaProductCandidate(input: string): {
  valid: boolean;
  numericId: number | null;
  rawCandidate: string;
  isUrl: boolean;
  reason?: string;
} {
  const trimmed = input.trim();
  if (!trimmed) {
    return { valid: false, numericId: null, rawCandidate: '', isUrl: false, reason: 'Entrada vacía.' };
  }

  if (/^\d{1,12}$/.test(trimmed)) {
    return { valid: true, numericId: Number(trimmed), rawCandidate: trimmed, isUrl: false };
  }

  if (/^[A-Za-z0-9_.-]{2,120}$/.test(trimmed) && !trimmed.includes('://')) {
    return { valid: true, numericId: null, rawCandidate: trimmed, isUrl: false };
  }

  try {
    const parsed = new URL(trimmed);
    if (!['https:', 'http:'].includes(parsed.protocol)) {
      return {
        valid: false,
        numericId: null,
        rawCandidate: '',
        isUrl: true,
        reason: 'Protocolo no permitido.',
      };
    }
    const host = parsed.hostname.toLowerCase();
    // SSRF / domain check: block internal/loopback hosts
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
        numericId: null,
        rawCandidate: '',
        isUrl: true,
        reason: 'Host no permitido por seguridad.',
      };
    }

    const segments = parsed.pathname.split('/').filter(Boolean);
    for (let i = segments.length - 1; i >= 0; i--) {
      const seg = segments[i];
      if (/^\d{1,12}$/.test(seg)) {
        return { valid: true, numericId: Number(seg), rawCandidate: seg, isUrl: true };
      }
      const trailingIdMatch = seg.match(/-(\d{2,12})$/);
      if (trailingIdMatch) {
        return {
          valid: true,
          numericId: Number(trailingIdMatch[1]),
          rawCandidate: trailingIdMatch[1],
          isUrl: true,
        };
      }
    }
    const last = segments[segments.length - 1] || parsed.searchParams.get('id') || '';
    if (last && /^[A-Za-z0-9_.-]{2,120}$/.test(last)) {
      return { valid: true, numericId: null, rawCandidate: last, isUrl: true };
    }
  } catch {
    return {
      valid: false,
      numericId: null,
      rawCandidate: '',
      isUrl: false,
      reason: 'Formato de enlace o ID no reconocido.',
    };
  }

  return {
    valid: false,
    numericId: null,
    rawCandidate: '',
    isUrl: true,
    reason: 'No se encontró un ID o SKU numérico en el enlace.',
  };
}

export interface MappedDropeaProduct {
  dropeaId: string;
  sku: string;
  name: string;
  description: string;
  dropeaCategoryId: number | null;
  tags: string[];
  isFeatured: boolean;
  supplierPriceEur: number | null;
  recommendedSalePriceEur: number | null;
  stock: number | null;
  images: string[];
  videos: string[];
  variants: Array<{
    id: string;
    dropeaVariantId: number | null;
    name: string;
    sku: string;
    priceEur?: number;
    supplierPriceEur?: number;
    recommendedSalePriceEur?: number;
    stock?: number;
    imageUrl?: string;
    options?: Record<string, string>;
    weight?: number;
    ean?: string;
  }>;
  warranty?: string;
  logisticsNote: string;
  logisticsDetails?: {
    outboundPriceEur?: number | null;
    refusedPriceEur?: number | null;
    extraUnitPriceEur?: number | null;
    extraUnitRefusedPriceEur?: number | null;
    manufacturerName?: string | null;
    manufacturerCountry?: string | null;
    manufacturerEmail?: string | null;
  };
  statusRaw?: string;
}

export function mapDropeaProduct(rawInput: Record<string, unknown>): MappedDropeaProduct {
  const raw = (
    rawInput.product && typeof rawInput.product === 'object' ? rawInput.product : rawInput
  ) as Record<string, unknown>;

  const idVal = raw.id ?? raw.product_id ?? '';
  const media = (raw.media as Record<string, unknown> | undefined) || {};
  const rawImages = Array.isArray(media.images)
    ? media.images
    : Array.isArray(raw.images)
      ? raw.images
      : [];
  const rawVideos = Array.isArray(media.videos)
    ? media.videos
    : Array.isArray(raw.videos)
      ? raw.videos
      : [];

  const images = rawImages
    .map((img) => {
      if (typeof img === 'string') return buildDropeaMediaProxyUrl(img);
      if (img && typeof img === 'object') {
        const obj = img as Record<string, unknown>;
        return buildDropeaMediaProxyUrl(String(obj.url || obj.src || obj.path || ''));
      }
      return '';
    })
    .filter(Boolean);

  const videos = rawVideos
    .map((v) => {
      if (typeof v === 'string') return buildDropeaMediaProxyUrl(v);
      if (v && typeof v === 'object') {
        const obj = v as Record<string, unknown>;
        return buildDropeaMediaProxyUrl(String(obj.url || obj.src || ''));
      }
      return '';
    })
    .filter(Boolean);

  const rawVariants = Array.isArray(raw.variants) ? raw.variants : [];
  const mappedVariants = rawVariants.map((v, idx) => {
    const obj = (v as Record<string, unknown>) || {};
    const vId =
      typeof obj.variant_id === 'number'
        ? obj.variant_id
        : typeof obj.id === 'number'
          ? obj.id
          : null;
    const wholesale =
      typeof obj.price === 'number' && obj.price > 0 ? Number(obj.price) : undefined;
    const pvpr =
      typeof obj.recommended_sale_price === 'number' && obj.recommended_sale_price > 0
        ? Number(obj.recommended_sale_price)
        : undefined;
    const rawOptions =
      obj.options && typeof obj.options === 'object' && !Array.isArray(obj.options)
        ? Object.fromEntries(
            Object.entries(obj.options as Record<string, unknown>).map(([k, val]) => [
              k,
              String(val),
            ]),
          )
        : undefined;
    const rawVarImg = typeof obj.image_url === 'string' ? buildDropeaMediaProxyUrl(obj.image_url) : undefined;
    return {
      id: vId !== null ? `var_${vId}` : `var_${idx + 1}`,
      dropeaVariantId: vId,
      name: String(obj.name || `Variante ${idx + 1}`),
      sku: String(obj.sku || ''),
      priceEur: pvpr,
      supplierPriceEur: wholesale,
      recommendedSalePriceEur: pvpr,
      stock: typeof obj.stock === 'number' ? obj.stock : undefined,
      imageUrl: rawVarImg || undefined,
      options: rawOptions,
      weight: typeof obj.weight === 'number' ? obj.weight : undefined,
      ean: typeof obj.ean === 'string' ? obj.ean : undefined,
    };
  });

  const firstVar = mappedVariants[0];
  const sku = String(raw.sku || firstVar?.sku || idVal || '');
  const stockValues = mappedVariants
    .map((v) => v.stock)
    .filter((s): s is number => typeof s === 'number');
  const stock =
    typeof raw.stock === 'number'
      ? raw.stock
      : stockValues.length > 0
        ? stockValues.reduce((acc, s) => acc + s, 0)
        : null;

  const supplierPriceEur =
    firstVar?.supplierPriceEur ??
    (typeof raw.price === 'number' && raw.price > 0 ? Number(raw.price) : null);
  const recommendedSalePriceEur =
    firstVar?.recommendedSalePriceEur ??
    (typeof raw.recommended_sale_price === 'number' && raw.recommended_sale_price > 0
      ? Number(raw.recommended_sale_price)
      : null);

  const variantImg = mappedVariants.find((v) => v.imageUrl)?.imageUrl;
  const finalImages =
    images.length > 0 ? images : variantImg ? [variantImg] : [];

  // Parse Dropea v2 fulfillment_price object or legacy number
  const fpRaw = raw.fulfillment_price;
  let outboundPriceEur: number | null = null;
  let refusedPriceEur: number | null = null;
  let extraUnitPriceEur: number | null = null;
  let extraUnitRefusedPriceEur: number | null = null;
  let fulfillmentNote = '';

  if (typeof fpRaw === 'number') {
    outboundPriceEur = fpRaw;
    fulfillmentNote = `Fulfillment Dropea: ${fpRaw} EUR`;
  } else if (fpRaw && typeof fpRaw === 'object') {
    const fp = fpRaw as Record<string, unknown>;
    outboundPriceEur =
      typeof fp.fulfillment_outbound_price === 'number' ? fp.fulfillment_outbound_price : null;
    refusedPriceEur =
      typeof fp.fulfillment_refused_price === 'number' ? fp.fulfillment_refused_price : null;
    extraUnitPriceEur =
      typeof fp.extra_unit_price === 'number' ? fp.extra_unit_price : null;
    extraUnitRefusedPriceEur =
      typeof fp.extra_unit_refused_price === 'number' ? fp.extra_unit_refused_price : null;
    const fpParts: string[] = [];
    if (outboundPriceEur !== null) fpParts.push(`Envío: ${outboundPriceEur} EUR`);
    if (refusedPriceEur !== null) fpParts.push(`Rehúse: ${refusedPriceEur} EUR`);
    if (extraUnitPriceEur !== null) fpParts.push(`Ud. extra: +${extraUnitPriceEur} EUR`);
    if (fpParts.length > 0) fulfillmentNote = `Logística Dropea (${fpParts.join(' · ')})`;
  }

  // Parse Dropea v2 manufacturer object or legacy string
  const mfgRaw = raw.manufacturer;
  let manufacturerName: string | null = null;
  let manufacturerCountry: string | null = null;
  let manufacturerEmail: string | null = null;
  let mfgNote = '';

  if (typeof mfgRaw === 'string' && mfgRaw.trim()) {
    manufacturerName = mfgRaw.trim();
    mfgNote = `Fabricante: ${manufacturerName}`;
  } else if (mfgRaw && typeof mfgRaw === 'object') {
    const m = mfgRaw as Record<string, unknown>;
    manufacturerName = m.name ? String(m.name) : m.eu_name ? String(m.eu_name) : null;
    manufacturerCountry = m.country ? String(m.country) : null;
    manufacturerEmail = m.email ? String(m.email) : m.eu_email ? String(m.eu_email) : null;
    if (manufacturerName) {
      mfgNote = `Fabricante: ${manufacturerName}${manufacturerCountry ? ` (${manufacturerCountry})` : ''}`;
    }
  }

  const logisticsNote = [fulfillmentNote, mfgNote].filter(Boolean).join(' · ');

  return {
    dropeaId: String(idVal),
    sku,
    name: String(raw.name || raw.title || ''),
    description: String(raw.description || ''),
    dropeaCategoryId:
      typeof raw.category_id === 'number' ? raw.category_id : null,
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
    isFeatured: Boolean(raw.is_featured),
    supplierPriceEur,
    recommendedSalePriceEur,
    stock,
    images: finalImages,
    videos,
    variants: mappedVariants,
    warranty: typeof raw.warranty_policy === 'string' ? raw.warranty_policy : undefined,
    logisticsNote,
    logisticsDetails:
      outboundPriceEur !== null ||
      refusedPriceEur !== null ||
      manufacturerName !== null
        ? {
            outboundPriceEur,
            refusedPriceEur,
            extraUnitPriceEur,
            extraUnitRefusedPriceEur,
            manufacturerName,
            manufacturerCountry,
            manufacturerEmail,
          }
        : undefined,
    statusRaw: raw.status ? String(raw.status) : undefined,
  };
}

export function mapDropeaStatusToApp(
  rawStatus: string | null | undefined,
  subStatus?: string | null | undefined,
): { dropeaStatus: DropeaSyncStatus; internalStatus?: InternalOrderStatus } {
  const s = (rawStatus || '').toUpperCase().trim();
  const sub = (subStatus || '').toUpperCase().trim();

  if (s === 'PENDING' || s === 'IN_REVIEW' || s === 'INCOMPLETE') {
    return { dropeaStatus: 'pending_dropea_approval', internalStatus: 'pending_confirmation' };
  }
  if (s === 'CONFIRMED') {
    return { dropeaStatus: 'approved_in_dropea', internalStatus: 'confirmed' };
  }
  if (s === 'PROCESSING') {
    return { dropeaStatus: 'preparing', internalStatus: 'preparing' };
  }
  if (s === 'SHIPPING') {
    if (sub === 'DELIVERED' || sub === 'PAID') {
      return { dropeaStatus: 'delivered', internalStatus: 'delivered' };
    }
    return { dropeaStatus: 'shipped_to_customer', internalStatus: 'shipped' };
  }
  if (s === 'FINISH' || s === 'DELIVERED') {
    if (sub === 'CANCELLED' || sub === 'REFUSED') {
      return { dropeaStatus: 'rejected', internalStatus: 'cancelled' };
    }
    return { dropeaStatus: 'delivered', internalStatus: 'delivered' };
  }
  if (s === 'CANCELLED' || s === 'REJECTED') {
    return { dropeaStatus: 'rejected', internalStatus: 'cancelled' };
  }
  if (s === 'ERROR') {
    return { dropeaStatus: 'error' };
  }
  return { dropeaStatus: 'sent' };
}

export function formatSpainPhone(rawPhone: string): {
  full: string;
  phoneCountry: 'ES';
  areaCode?: string;
  localNumber?: string;
} {
  const digits = rawPhone.replace(/[^\d+]/g, '');
  if (digits.startsWith('+34') && digits.length >= 12) {
    return {
      full: digits,
      phoneCountry: 'ES',
      areaCode: '+34',
      localNumber: digits.slice(3),
    };
  }
  if (digits.startsWith('+')) {
    return { full: digits, phoneCountry: 'ES' };
  }
  const justDigits = digits.replace(/\D/g, '');
  if (justDigits.startsWith('34') && justDigits.length === 11) {
    return {
      full: `+${justDigits}`,
      phoneCountry: 'ES',
      areaCode: '+34',
      localNumber: justDigits.slice(2),
    };
  }
  if (justDigits.length === 9) {
    return {
      full: `+34${justDigits}`,
      phoneCountry: 'ES',
      areaCode: '+34',
      localNumber: justDigits,
    };
  }
  return { full: rawPhone.trim(), phoneCountry: 'ES' };
}

export function splitSpainName(fullName: string): { firstName: string; lastName: string } {
  const clean = fullName.trim().replace(/\s+/g, ' ');
  const parts = clean.split(' ');
  if (parts.length <= 1) {
    return { firstName: clean || 'Cliente', lastName: 'España' };
  }
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
  };
}

export function formatSpainShippingAddressLines(
  address: string,
  deliveryReference?: string,
): { addressLine1: string; addressLine2?: string } {
  // Dropea validates address_line_1 + ", " + address_line_2 <= 100 chars for ES
  const clean1 = address.trim().replace(/\s+/g, ' ');
  const clean2 = (deliveryReference || '').trim().replace(/\s+/g, ' ');
  if (!clean2) {
    return { addressLine1: clean1.slice(0, 98) };
  }
  if (clean1.length + 2 + clean2.length <= 100) {
    return { addressLine1: clean1, addressLine2: clean2 };
  }
  const max1 = Math.min(clean1.length, 75);
  const line1 = clean1.slice(0, max1);
  const remaining = Math.max(0, 98 - line1.length - 2);
  if (remaining >= 4) {
    return { addressLine1: line1, addressLine2: clean2.slice(0, remaining) };
  }
  return { addressLine1: clean1.slice(0, 98) };
}

export interface EndpointCapabilityEntry {
  endpoint: string;
  scope: string;
  category: 'working_or_ready' | 'requires_authorization' | 'unavailable_custom_store';
  summary: string;
}

export const DROPEA_CUSTOM_STORE_CAPABILITY_MATRIX: EndpointCapabilityEntry[] = [
  {
    endpoint: 'GET /dropshipper/products',
    scope: 'dp:products:read',
    category: 'working_or_ready',
    summary: 'Consulta catálogo España, búsqueda, paginación y filtro por categorías.',
  },
  {
    endpoint: 'GET /dropshipper/products/{id}',
    scope: 'dp:products:read',
    category: 'working_or_ready',
    summary: 'Detalle completo, variantes, stock, costes, fulfillment y garantía.',
  },
  {
    endpoint: 'GET /dropshipper/products/categories',
    scope: 'dp:products:read',
    category: 'working_or_ready',
    summary: 'Listado oficial de categorías de Dropea España.',
  },
  {
    endpoint: 'GET /api/media/file/product/{product_id}/{media_id}',
    scope: 'Bearer API Key (proxy servidor)',
    category: 'working_or_ready',
    summary: 'Descarga segura de fotografías y vídeos de producto vía backend.',
  },
  {
    endpoint: 'GET /dropshipper/me · GET /dropshipper/shops · GET /dropshipper/shops/{id}',
    scope: 'dp:users:read · dp:stores:read',
    category: 'working_or_ready',
    summary: 'Consulta cuenta, tiendas registradas, estado y verificación DNS TXT.',
  },
  {
    endpoint: 'GET /dropshipper/coverage · GET /dropshipper/catalogs/carriers',
    scope: 'dp:coverage:read · catalogs:carriers',
    category: 'working_or_ready',
    summary: 'Cobertura España (ES) y transportistas oficiales disponibles.',
  },
  {
    endpoint: 'GET /dropshipper/orders · GET /dropshipper/issues · GET /dropshipper/webhooks',
    scope: 'dp:orders:read · dp:issues:read · dp:webhooks:read',
    category: 'working_or_ready',
    summary: 'Lectura de pedidos, incidencias de envío y suscripciones webhook.',
  },
  {
    endpoint: 'POST /dropshipper/shops',
    scope: 'dp:stores:create + cuenta y contrato activos',
    category: 'requires_authorization',
    summary: 'Registra tienda externa tipo GENERIC ("Otra") enviando { url, email } + Idempotency-Key.',
  },
  {
    endpoint: 'POST /dropshipper/shops/{id}/domain-verification/check',
    scope: 'dp:stores:update + cuenta autorizada',
    category: 'requires_authorization',
    summary: 'Comprueba registro DNS TXT oficial y devuelve last_check_result.',
  },
  {
    endpoint: 'POST /dropshipper/shops/{id}/products/link · /unlink',
    scope: 'dp:stores:link + tienda activa',
    category: 'requires_authorization',
    summary: 'Enlaza o desenlaza productos/variantes de Dropea con una tienda GENERIC.',
  },
  {
    endpoint: 'POST /dropshipper/orders',
    scope: 'dp:orders:create + tienda ACTIVE + cuenta verificada vía API',
    category: 'requires_authorization',
    summary: 'Envía pedidos COD en estado PENDING tras comprobar permisos reales en Dropea.',
  },
  {
    endpoint: 'POST /dropshipper/shops/{id}/products',
    scope: 'Solo tiendas SHOPIFY',
    category: 'unavailable_custom_store',
    summary: 'No disponible para tiendas GENERIC (devuelve HTTP 422 STORE_TYPE_NOT_SUPPORTED).',
  },
  {
    endpoint: 'PUT /dropshipper/shops/{id}/sync',
    scope: 'Solo tiendas SHOPIFY',
    category: 'unavailable_custom_store',
    summary: 'No disponible para tiendas GENERIC (devuelve HTTP 400 STORE_NOT_SHOPIFY).',
  },
];

export async function verifyConnectionAndPermissionsReadOnly(requestOrigin?: string) {
  const safeCfg = getDropeaSafeConfig();
  const storeProfile = getOfficialStoreProfile(requestOrigin);

  if (!safeCfg.dropeaConfigured) {
    return {
      ok: false,
      configured: false,
      apiAuthorized: false,
      config: safeCfg,
      storeProfile,
      user: null,
      shops: [] as DropeaShopRecord[],
      primaryShop: null as DropeaShopRecord | null,
      categories: [] as DropeaCategoryItem[],
      carriers: [] as Array<Record<string, unknown>>,
      spainCoverageSample: [] as Array<Record<string, unknown>>,
      webhooks: [] as Array<Record<string, unknown>>,
      permissions: [],
      capabilityMatrix: DROPEA_CUSTOM_STORE_CAPABILITY_MATRIX,
      message:
        'DROPEA_API_KEY no está configurada en este entorno de servidor. Configura DROPEA_API_KEY en las variables de entorno para verificar en vivo tu cuenta aprobada de Dropea España.',
    };
  }

  const [meRes, shopsRes, carriersRes, coverageRes, prodRes, catRes, ordRes, issueRes, whRes] =
    await Promise.all([
      dropeaFetch<Record<string, unknown>>('/dropshipper/me'),
      dropeaFetch<unknown>('/dropshipper/shops'),
      dropeaFetch<unknown>('/dropshipper/catalogs/carriers'),
      dropeaFetch<unknown>('/dropshipper/coverage?country=ES&page=1&limit=10'),
      dropeaFetch<unknown>('/dropshipper/products?page=1&limit=1'),
      dropeaFetch<unknown>('/dropshipper/products/categories'),
      dropeaFetch<unknown>('/dropshipper/orders?page=1&limit=1'),
      dropeaFetch<unknown>('/dropshipper/issues?page=1&limit=1'),
      dropeaFetch<unknown>('/dropshipper/webhooks'),
    ]);

  const probeStatus = (r: DropeaApiResult<unknown>) =>
    r.ok ? ('granted' as const) : r.httpStatus === 401 || r.httpStatus === 403 ? ('denied' as const) : ('error' as const);

  const permissions = [
    {
      scope: 'dp:users:read',
      endpoint: 'GET /dropshipper/me',
      status: probeStatus(meRes),
      httpStatus: meRes.httpStatus,
      detail: meRes.message,
    },
    {
      scope: 'dp:stores:read',
      endpoint: 'GET /dropshipper/shops',
      status: probeStatus(shopsRes),
      httpStatus: shopsRes.httpStatus,
      detail: shopsRes.message,
    },
    {
      scope: 'catalogs:carriers',
      endpoint: 'GET /dropshipper/catalogs/carriers',
      status: probeStatus(carriersRes),
      httpStatus: carriersRes.httpStatus,
      detail: carriersRes.message,
    },
    {
      scope: 'dp:coverage:read',
      endpoint: 'GET /dropshipper/coverage?country=ES',
      status: probeStatus(coverageRes),
      httpStatus: coverageRes.httpStatus,
      detail: coverageRes.message,
    },
    {
      scope: 'dp:products:read',
      endpoint: 'GET /dropshipper/products',
      status: probeStatus(prodRes),
      httpStatus: prodRes.httpStatus,
      detail: prodRes.message,
    },
    {
      scope: 'dp:products:read (categorías)',
      endpoint: 'GET /dropshipper/products/categories',
      status: probeStatus(catRes),
      httpStatus: catRes.httpStatus,
      detail: catRes.message,
    },
    {
      scope: 'dp:orders:read',
      endpoint: 'GET /dropshipper/orders',
      status: probeStatus(ordRes),
      httpStatus: ordRes.httpStatus,
      detail: ordRes.message,
    },
    {
      scope: 'dp:issues:read',
      endpoint: 'GET /dropshipper/issues',
      status: probeStatus(issueRes),
      httpStatus: issueRes.httpStatus,
      detail: issueRes.message,
    },
    {
      scope: 'dp:webhooks:read',
      endpoint: 'GET /dropshipper/webhooks',
      status: probeStatus(whRes),
      httpStatus: whRes.httpStatus,
      detail: whRes.message,
    },
  ];

  const rawShops = shopsRes.ok ? extractPaginatedItems<Record<string, unknown>>(shopsRes.data) : [];
  const mappedShops: DropeaShopRecord[] = [];
  for (const s of rawShops) {
    const basic = mapDropeaShop(s);
    if (basic.id > 0) {
      // GET /dropshipper/shops/{id} includes full domain_verification TXT record fields
      const detailRes = await dropeaFetch<Record<string, unknown>>(`/dropshipper/shops/${basic.id}`);
      if (detailRes.ok && detailRes.data) {
        mappedShops.push(mapDropeaShop(detailRes.data));
      } else {
        mappedShops.push(basic);
      }
    }
  }

  const normalizedTargetDomain = (() => {
    try {
      return new URL(storeProfile.storeUrl).hostname.toLowerCase();
    } catch {
      return storeProfile.storeUrl.toLowerCase();
    }
  })();

  const primaryShop =
    mappedShops.find((s) => s.domain.toLowerCase().includes(normalizedTargetDomain)) ||
    mappedShops.find((s) => s.email?.toLowerCase() === OFFICIAL_STORE_EMAIL.toLowerCase()) ||
    mappedShops[0] ||
    null;

  const categories = catRes.ok
    ? extractPaginatedItems<Record<string, unknown>>(catRes.data)
        .map(mapDropeaCategory)
        .filter((c) => c.categoryId > 0 && c.name)
    : [];

  const anyAuthSuccess = meRes.ok || shopsRes.ok || prodRes.ok || ordRes.ok;

  return {
    ok: anyAuthSuccess,
    configured: true,
    apiAuthorized: anyAuthSuccess,
    config: safeCfg,
    storeProfile,
    user: meRes.ok ? meRes.data : null,
    shops: mappedShops,
    primaryShop,
    categories,
    carriers: carriersRes.ok ? extractPaginatedItems<Record<string, unknown>>(carriersRes.data) : [],
    spainCoverageSample: coverageRes.ok
      ? extractPaginatedItems<Record<string, unknown>>(coverageRes.data)
      : [],
    webhooks: whRes.ok ? extractPaginatedItems<Record<string, unknown>>(whRes.data) : [],
    permissions,
    capabilityMatrix: DROPEA_CUSTOM_STORE_CAPABILITY_MATRIX,
    message: anyAuthSuccess
      ? 'Conexión autenticada verificada en modo lectura con la API de Dropea España.'
      : meRes.message || 'No se pudo autenticar contra la API de Dropea.',
  };
}
