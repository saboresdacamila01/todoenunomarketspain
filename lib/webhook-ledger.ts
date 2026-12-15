import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { DropeaIssueRecord, DropeaSyncStatus, WebhookEventRecord } from './types';

export interface WebhookValidationErrorEntry {
  receivedAt: string;
  endpoint: 'orders' | 'issues';
  reason: string;
  topic?: string;
  eventId?: string;
  httpStatus: number;
}

export interface OrderSyncStateEntry {
  orderId: string;
  orderNumber: string;
  externalDropeaId?: string | null;
  dropeaStatus: DropeaSyncStatus;
  dropeaRawStatus?: string | null;
  dropeaSubStatus?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  lastTransmitAttemptAt?: string | null;
  lastErrorMessage?: string | null;
  updatedAt: string;
  syncedToFirestore: boolean;
}

export interface EndpointHealthEntry {
  lastReceivedAt: string | null;
  lastTopic: string | null;
  totalReceived: number;
  totalRejected: number;
  totalDuplicates: number;
}

export interface DropeaWebhookLedgerData {
  events: WebhookEventRecord[];
  validationErrors: WebhookValidationErrorEntry[];
  orderSyncStates: Record<string, OrderSyncStateEntry>;
  issues: Record<string, DropeaIssueRecord>;
  endpointsHealth: {
    orders: EndpointHealthEntry;
    issues: EndpointHealthEntry;
  };
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const LEDGER_PATH = path.resolve(DATA_DIR, 'dropea-webhooks-ledger.json');

function defaultLedger(): DropeaWebhookLedgerData {
  return {
    events: [],
    validationErrors: [],
    orderSyncStates: {},
    issues: {},
    endpointsHealth: {
      orders: {
        lastReceivedAt: null,
        lastTopic: null,
        totalReceived: 0,
        totalRejected: 0,
        totalDuplicates: 0,
      },
      issues: {
        lastReceivedAt: null,
        lastTopic: null,
        totalReceived: 0,
        totalRejected: 0,
        totalDuplicates: 0,
      },
    },
  };
}

let writeLock: Promise<void> = Promise.resolve();

async function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const previous = writeLock;
  let release!: () => void;
  writeLock = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
  }
}

async function readLedgerUnsafe(): Promise<DropeaWebhookLedgerData> {
  try {
    const raw = await fs.readFile(LEDGER_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DropeaWebhookLedgerData>;
    const base = defaultLedger();
    return {
      events: Array.isArray(parsed.events) ? parsed.events : [],
      validationErrors: Array.isArray(parsed.validationErrors) ? parsed.validationErrors : [],
      orderSyncStates:
        parsed.orderSyncStates && typeof parsed.orderSyncStates === 'object'
          ? parsed.orderSyncStates
          : {},
      issues: parsed.issues && typeof parsed.issues === 'object' ? parsed.issues : {},
      endpointsHealth: {
        orders: {
          ...base.endpointsHealth.orders,
          ...(parsed.endpointsHealth?.orders || {}),
        },
        issues: {
          ...base.endpointsHealth.issues,
          ...(parsed.endpointsHealth?.issues || {}),
        },
      },
    };
  } catch {
    return defaultLedger();
  }
}

async function writeLedgerUnsafe(data: DropeaWebhookLedgerData): Promise<void> {
  if (!LEDGER_PATH.startsWith(DATA_DIR)) {
    throw new Error('Invalid ledger storage path');
  }
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmpPath = `${LEDGER_PATH}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, LEDGER_PATH);
}

export async function getWebhookLedgerSnapshot(): Promise<DropeaWebhookLedgerData> {
  return readLedgerUnsafe();
}

export async function recordWebhookEvent(params: {
  event: Omit<WebhookEventRecord, 'reconciledToFirestore'>;
  issue?: DropeaIssueRecord | null;
  orderPatch?: {
    externalDropeaId?: string | null;
    orderNumber?: string | null;
    dropeaStatus?: DropeaSyncStatus;
    dropeaRawStatus?: string | null;
    dropeaSubStatus?: string | null;
    trackingNumber?: string | null;
    trackingUrl?: string | null;
  } | null;
}): Promise<{ duplicate: boolean; stored: WebhookEventRecord }> {
  return withLock(async () => {
    const ledger = await readLedgerUnsafe();
    const existing = ledger.events.find(
      (e) => e.eventId === params.event.eventId && e.outcome === 'processed',
    );
    const ep = params.event.endpoint;
    const nowIso = new Date().toISOString();

    if (existing) {
      ledger.endpointsHealth[ep].totalReceived += 1;
      ledger.endpointsHealth[ep].totalDuplicates += 1;
      ledger.endpointsHealth[ep].lastReceivedAt = nowIso;
      ledger.endpointsHealth[ep].lastTopic = params.event.topic;

      const dupEntry: WebhookEventRecord = {
        ...params.event,
        id: `${params.event.eventId}_dup_${Date.now()}`,
        outcome: 'duplicate',
        reconciledToFirestore: true,
      };
      ledger.events = [dupEntry, ...ledger.events].slice(0, 300);
      await writeLedgerUnsafe(ledger);
      return { duplicate: true, stored: dupEntry };
    }

    const stored: WebhookEventRecord = {
      ...params.event,
      reconciledToFirestore: false,
    };

    ledger.endpointsHealth[ep].totalReceived += 1;
    ledger.endpointsHealth[ep].lastReceivedAt = nowIso;
    ledger.endpointsHealth[ep].lastTopic = params.event.topic;
    ledger.events = [stored, ...ledger.events].slice(0, 300);

    if (params.issue) {
      ledger.issues[params.issue.id] = params.issue;
    }

    if (params.orderPatch && (params.orderPatch.externalDropeaId || params.orderPatch.orderNumber)) {
      const key =
        params.orderPatch.orderNumber ||
        `ext_${params.orderPatch.externalDropeaId || params.event.resourceId}`;
      const prev = ledger.orderSyncStates[key];
      ledger.orderSyncStates[key] = {
        orderId: prev?.orderId || '',
        orderNumber: params.orderPatch.orderNumber || prev?.orderNumber || '',
        externalDropeaId:
          params.orderPatch.externalDropeaId ?? prev?.externalDropeaId ?? null,
        dropeaStatus:
          params.orderPatch.dropeaStatus || prev?.dropeaStatus || 'pending_dropea_approval',
        dropeaRawStatus: params.orderPatch.dropeaRawStatus ?? prev?.dropeaRawStatus ?? null,
        dropeaSubStatus: params.orderPatch.dropeaSubStatus ?? prev?.dropeaSubStatus ?? null,
        trackingNumber: params.orderPatch.trackingNumber ?? prev?.trackingNumber ?? null,
        trackingUrl: params.orderPatch.trackingUrl ?? prev?.trackingUrl ?? null,
        lastTransmitAttemptAt: prev?.lastTransmitAttemptAt ?? null,
        lastErrorMessage: prev?.lastErrorMessage ?? null,
        updatedAt: nowIso,
        syncedToFirestore: false,
      };
    }

    await writeLedgerUnsafe(ledger);
    return { duplicate: false, stored };
  });
}

export async function recordWebhookRejection(
  entry: WebhookValidationErrorEntry,
): Promise<void> {
  return withLock(async () => {
    const ledger = await readLedgerUnsafe();
    const ep = entry.endpoint;
    ledger.endpointsHealth[ep].totalReceived += 1;
    ledger.endpointsHealth[ep].totalRejected += 1;
    ledger.endpointsHealth[ep].lastReceivedAt = entry.receivedAt;
    ledger.validationErrors = [entry, ...ledger.validationErrors].slice(0, 100);
    await writeLedgerUnsafe(ledger);
  });
}

export async function recordOrderTransmitResult(
  entry: Omit<OrderSyncStateEntry, 'updatedAt' | 'syncedToFirestore'> & {
    syncedToFirestore?: boolean;
  },
): Promise<void> {
  return withLock(async () => {
    const ledger = await readLedgerUnsafe();
    const key = entry.orderNumber || entry.orderId;
    const prev = ledger.orderSyncStates[key];
    ledger.orderSyncStates[key] = {
      orderId: entry.orderId || prev?.orderId || '',
      orderNumber: entry.orderNumber || prev?.orderNumber || '',
      externalDropeaId: entry.externalDropeaId ?? prev?.externalDropeaId ?? null,
      dropeaStatus: entry.dropeaStatus,
      dropeaRawStatus: entry.dropeaRawStatus ?? prev?.dropeaRawStatus ?? null,
      dropeaSubStatus: entry.dropeaSubStatus ?? prev?.dropeaSubStatus ?? null,
      trackingNumber: entry.trackingNumber ?? prev?.trackingNumber ?? null,
      trackingUrl: entry.trackingUrl ?? prev?.trackingUrl ?? null,
      lastTransmitAttemptAt: entry.lastTransmitAttemptAt ?? prev?.lastTransmitAttemptAt ?? null,
      lastErrorMessage: entry.lastErrorMessage ?? null,
      updatedAt: new Date().toISOString(),
      syncedToFirestore: Boolean(entry.syncedToFirestore),
    };
    await writeLedgerUnsafe(ledger);
  });
}

export async function markLedgerReconciled(params: {
  eventIds?: string[];
  orderKeys?: string[];
}): Promise<void> {
  return withLock(async () => {
    const ledger = await readLedgerUnsafe();
    const evSet = new Set(params.eventIds || []);
    const ordSet = new Set(params.orderKeys || []);
    if (evSet.size > 0) {
      ledger.events = ledger.events.map((e) =>
        evSet.has(e.id) || evSet.has(e.eventId)
          ? { ...e, reconciledToFirestore: true }
          : e,
      );
    }
    for (const k of ordSet) {
      if (ledger.orderSyncStates[k]) {
        ledger.orderSyncStates[k].syncedToFirestore = true;
      }
    }
    await writeLedgerUnsafe(ledger);
  });
}
