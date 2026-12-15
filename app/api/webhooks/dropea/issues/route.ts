import { NextRequest, NextResponse } from 'next/server';
import { getDropeaSafeConfig, verifyDropeaWebhookSignature } from '@/lib/dropea-server';
import {
  getWebhookLedgerSnapshot,
  recordWebhookEvent,
  recordWebhookRejection,
} from '@/lib/webhook-ledger';

const ALLOWED_ISSUE_TOPICS = new Set([
  'issue.created',
  'issue.status.changed',
  'issue.resolved',
]);

export async function GET() {
  const cfg = getDropeaSafeConfig();
  const ledger = await getWebhookLedgerSnapshot();
  return NextResponse.json({
    ok: true,
    endpoint: 'issues',
    acceptedTopics: Array.from(ALLOWED_ISSUE_TOPICS),
    secretConfigured: cfg.dropeaWebhookSecretConfigured,
    signatureHeader: 'X-Dropea-Signature',
    health: ledger.endpointsHealth.issues,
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
      endpoint: 'issues',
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
      endpoint: 'issues',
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
  const issueNum = Number(resource?.id ?? payload.resource_id ?? 0);

  if (!topic || !ALLOWED_ISSUE_TOPICS.has(topic) || !eventId || !resource || issueNum <= 0) {
    await recordWebhookRejection({
      receivedAt,
      endpoint: 'issues',
      reason: `Topic o estructura de incidencia inválida (topic=${topic || 'vacío'}).`,
      topic: topic || undefined,
      eventId: eventId || undefined,
      httpStatus: 400,
    });
    return NextResponse.json(
      { ok: false, error: 'Topic o payload de webhook de incidencia inválido.' },
      { status: 400 },
    );
  }

  const issueStatus = String(resource.status || 'OPEN');
  const issueType = String(resource.type || 'GENERAL_INCIDENCE');
  const trackingNumber = resource.tracking_number ? String(resource.tracking_number) : null;
  const externalOrderId = resource.order_id ? String(resource.order_id) : null;

  const result = await recordWebhookEvent({
    event: {
      id: eventId,
      eventId,
      endpoint: 'issues',
      topic,
      market: String(payload.market || 'ES'),
      resourceId: issueNum,
      externalOrderId,
      rawStatus: issueStatus,
      subStatus: issueType,
      trackingNumber,
      trackingUrl: null,
      signatureValid: true,
      outcome: 'processed',
      details: `Incidencia #${issueNum} (${issueType} -> ${issueStatus})`,
      eventAt: payload.event_at ? String(payload.event_at) : undefined,
      receivedAt,
    },
    issue: {
      id: `issue_${issueNum}`,
      issueId: issueNum,
      externalOrderId,
      trackingNumber,
      carrier: resource.carrier ? String(resource.carrier) : null,
      type: issueType,
      status: issueStatus,
      isActive: typeof resource.is_active === 'boolean' ? resource.is_active : topic !== 'issue.resolved',
      description: resource.description ? String(resource.description) : null,
      allowedOptions: Array.isArray(resource.allowed_resolution_options)
        ? resource.allowed_resolution_options.map((o) => String(o))
        : [],
    },
  });

  return NextResponse.json({
    ok: true,
    duplicate: result.duplicate,
    eventId,
    topic,
    issueId: issueNum,
  });
}
