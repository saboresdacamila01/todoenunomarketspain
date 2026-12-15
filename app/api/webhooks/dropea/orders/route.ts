import { NextRequest, NextResponse } from 'next/server';
import {
  getDropeaSafeConfig,
  mapDropeaStatusToApp,
  verifyDropeaWebhookSignature,
} from '@/lib/dropea-server';
import {
  getWebhookLedgerSnapshot,
  recordWebhookEvent,
  recordWebhookRejection,
} from '@/lib/webhook-ledger';

const ALLOWED_ORDER_TOPICS = new Set([
  'order.created',
  'order.status.changed',
  'order.cancelled',
]);

export async function GET() {
  const cfg = getDropeaSafeConfig();
  const ledger = await getWebhookLedgerSnapshot();
  return NextResponse.json({
    ok: true,
    endpoint: 'orders',
    acceptedTopics: Array.from(ALLOWED_ORDER_TOPICS),
    secretConfigured: cfg.dropeaWebhookSecretConfigured,
    signatureHeader: 'X-Dropea-Signature',
    health: ledger.endpointsHealth.orders,
  });
}

export async function POST(req: NextRequest) {
  const receivedAt = new Date().toISOString();
  const rawBuffer = Buffer.from(await req.arrayBuffer());
  const sigHeader = req.headers.get('x-dropea-signature');
  const topicHeader = (req.headers.get('x-dropea-topic') || '').trim();
  const eventIdHeader = (req.headers.get('x-dropea-event-id') || '').trim();

  const sigCheck = verifyDropeaWebhookSignature(rawBuffer, sigHeader);
  if (!sigCheck.valid) {
    const cfg = getDropeaSafeConfig();
    const status = cfg.dropeaWebhookSecretConfigured ? 401 : 503;
    await recordWebhookRejection({
      receivedAt,
      endpoint: 'orders',
      reason: sigCheck.reason || 'Firma inválida.',
      topic: topicHeader || undefined,
      eventId: eventIdHeader || undefined,
      httpStatus: status,
    });
    return NextResponse.json(
      { ok: false, error: sigCheck.reason || 'Firma X-Dropea-Signature inválida.' },
      { status },
    );
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBuffer.toString('utf8')) as Record<string, unknown>;
  } catch {
    await recordWebhookRejection({
      receivedAt,
      endpoint: 'orders',
      reason: 'Payload JSON malformado.',
      topic: topicHeader || undefined,
      eventId: eventIdHeader || undefined,
      httpStatus: 400,
    });
    return NextResponse.json({ ok: false, error: 'JSON malformado.' }, { status: 400 });
  }

  const topic = String(payload.topic || topicHeader || '').trim();
  const eventId = String(payload.event_id || eventIdHeader || '').trim();
  const resource = payload.resource as Record<string, unknown> | undefined;
  const resourceId = payload.resource_id ?? resource?.id ?? resource?.order_id;

  if (!topic || !ALLOWED_ORDER_TOPICS.has(topic) || !eventId || !resource || !resourceId) {
    await recordWebhookRejection({
      receivedAt,
      endpoint: 'orders',
      reason: `Topic o estructura de pedido inválida (topic=${topic || 'vacío'}).`,
      topic: topic || undefined,
      eventId: eventId || undefined,
      httpStatus: 400,
    });
    return NextResponse.json(
      { ok: false, error: 'Topic o payload de webhook de pedido inválido.' },
      { status: 400 },
    );
  }

  const rawStatus = resource.status ? String(resource.status) : null;
  const subStatus = resource.sub_status ? String(resource.sub_status) : null;
  const externalOrderId = resource.external_order_id
    ? String(resource.external_order_id)
    : null;
  const dropeaOrderId = String(resource.id ?? resource.order_id ?? resourceId);
  const trackingNumber = resource.tracking_number ? String(resource.tracking_number) : null;
  const trackingUrl = resource.tracking_url ? String(resource.tracking_url) : null;
  const mapped = mapDropeaStatusToApp(rawStatus, subStatus);

  const result = await recordWebhookEvent({
    event: {
      id: eventId,
      eventId,
      endpoint: 'orders',
      topic,
      market: String(payload.market || 'ES'),
      resourceId: dropeaOrderId,
      externalOrderId,
      rawStatus,
      subStatus,
      trackingNumber,
      trackingUrl,
      signatureValid: true,
      outcome: 'processed',
      details: `Evento ${topic} (${rawStatus || 'sin estado'}${subStatus ? ` / ${subStatus}` : ''})`,
      eventAt: payload.event_at ? String(payload.event_at) : undefined,
      receivedAt,
    },
    orderPatch: {
      externalDropeaId: dropeaOrderId,
      orderNumber: externalOrderId,
      dropeaStatus: topic === 'order.cancelled' ? 'rejected' : mapped.dropeaStatus,
      dropeaRawStatus: rawStatus,
      dropeaSubStatus: subStatus,
      trackingNumber,
      trackingUrl,
    },
  });

  return NextResponse.json({
    ok: true,
    duplicate: result.duplicate,
    eventId,
    topic,
  });
}
