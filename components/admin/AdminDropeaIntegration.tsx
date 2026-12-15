'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Globe,
  KeyRound,
  Lock,
  Mail,
  Package,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  Webhook,
} from 'lucide-react';
import { DROPEA_STATUS_LABELS } from '@/lib/constants';
import {
  fetchDropeaConnectionState,
  fetchDropeaIssuesAdmin,
  fetchIntegrationsAdmin,
  fetchWebhookEventsAdmin,
  publishStoreSettings,
  recordAuditLog,
  recordSyncLog,
  recordWebhookEventAdmin,
  saveDropeaConnectionState,
  saveIntegrationStatus,
  updateOrderAdmin,
  upsertDropeaIssueAdmin,
} from '@/lib/store-service';
import type {
  DropeaConnectionState,
  DropeaIssueRecord,
  DropeaShopRecord,
  DropeaSyncStatus,
  OrderRecord,
  ProductRecord,
  StoreSettings,
  WebhookEventRecord,
} from '@/lib/types';

interface PermissionProbe {
  scope: string;
  endpoint: string;
  status: 'granted' | 'denied' | 'error';
  httpStatus: number;
  detail: string;
}

interface CapabilityMatrixEntry {
  endpoint: string;
  scope: string;
  category: 'working_or_ready' | 'requires_authorization' | 'unavailable_custom_store';
  summary: string;
}

interface EndpointHealth {
  lastReceivedAt: string | null;
  lastTopic: string | null;
  totalReceived: number;
  totalRejected: number;
  totalDuplicates: number;
}

interface OrderSyncPatch {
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

const DEFAULT_STORE_PROFILE = {
  storeName: 'Todo En Uno Market',
  storeEmail: 'todoenunomarket1@gmail.com',
  storeUrl: '',
  storeType: 'GENERIC' as const,
};

const REGISTRATION_STATUS_LABELS: Record<string, string> = {
  NOT_REGISTERED: 'No registrada aún en Dropea',
  PENDING_VERIFICATION: 'Pendiente de verificación de email',
  PENDING_DOMAIN_VERIFICATION: 'Pendiente de verificación DNS TXT',
  ACTIVE: 'Tienda activa en Dropea',
  INACTIVE: 'Tienda inactiva',
  DELETED: 'Tienda eliminada',
  UNKNOWN: 'Pendiente de comprobación',
};

const DOMAIN_STATUS_LABELS: Record<string, string> = {
  NOT_STARTED: 'Pendiente de registro',
  PENDING: 'Pendiente de verificación DNS',
  VERIFIED: 'Dominio verificado',
};

export function AdminDropeaIntegration({
  orders,
  products,
  settings,
  getIdToken,
  actorUid,
  actorEmail,
  onReload,
  onNavigateTab,
}: {
  orders: OrderRecord[];
  products: ProductRecord[];
  settings: StoreSettings;
  getIdToken: () => Promise<string | null>;
  actorUid: string;
  actorEmail: string;
  onReload: () => Promise<void>;
  onNavigateTab: (tab: 'catalogo' | 'pedidos') => void;
}) {
  const [loading, setLoading] = useState(true);
  const [verifyingConn, setVerifyingConn] = useState(false);
  const [registeringShop, setRegisteringShop] = useState(false);
  const [checkingDns, setCheckingDns] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [testingHmac, setTestingHmac] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [copiedMsg, setCopiedMsg] = useState('');

  const [envStatus, setEnvStatus] = useState<{
    dropeaConfigured: boolean;
    dropeaApiBaseConfigured: boolean;
    baseUrl: string;
    baseUrlSource: string;
    dropeaWebhookSecretConfigured: boolean;
    exchangeRateApiKeyConfigured: boolean;
    ordersWebhookUrl: string;
    issuesWebhookUrl: string;
  }>({
    dropeaConfigured: false,
    dropeaApiBaseConfigured: false,
    baseUrl: 'https://es.public-api.dropea.com',
    baseUrlSource: 'official_es_default',
    dropeaWebhookSecretConfigured: false,
    exchangeRateApiKeyConfigured: false,
    ordersWebhookUrl: '/api/webhooks/dropea/orders',
    issuesWebhookUrl: '/api/webhooks/dropea/issues',
  });

  const [connectionState, setConnectionState] = useState<DropeaConnectionState>({
    storeName: DEFAULT_STORE_PROFILE.storeName,
    storeEmail: DEFAULT_STORE_PROFILE.storeEmail,
    storeUrl: '',
    storeType: 'GENERIC',
    dropeaStoreId: null,
    registrationStatus: 'NOT_REGISTERED',
    emailVerified: null,
    domainVerificationStatus: 'NOT_STARTED',
    txtRecordName: null,
    txtRecordValue: null,
    lastDomainCheckResult: null,
    autoCheckUntil: null,
    apiAuthorized: false,
    accountAuthorizedByDropea: false,
    accountBlockReason:
      'Cuenta pendiente de revisión fiscal y habilitación contractual por parte de Dropea.',
    lastSyncAt: null,
    lastSyncError: null,
  });

  const [capabilityMatrix, setCapabilityMatrix] = useState<CapabilityMatrixEntry[]>([]);

  const [hmacSelfTest, setHmacSelfTest] = useState<{
    passed: boolean;
    negativeCheckPassed: boolean;
    expectedFormat: string;
    details: string;
  } | null>(null);

  const [connectionProbe, setConnectionProbe] = useState<{
    checked: boolean;
    ok: boolean;
    message: string;
    user: Record<string, unknown> | null;
    shops: DropeaShopRecord[];
    primaryShop: DropeaShopRecord | null;
    carriers: Array<Record<string, unknown>>;
    spainCoverageSample: Array<Record<string, unknown>>;
    webhooks: Array<Record<string, unknown>>;
    permissions: PermissionProbe[];
  }>({
    checked: false,
    ok: false,
    message: '',
    user: null,
    shops: [],
    primaryShop: null,
    carriers: [],
    spainCoverageSample: [],
    webhooks: [],
    permissions: [],
  });

  const [ledgerEvents, setLedgerEvents] = useState<WebhookEventRecord[]>([]);
  const [firestoreEvents, setFirestoreEvents] = useState<WebhookEventRecord[]>([]);
  const [validationErrors, setValidationErrors] = useState<
    Array<{
      receivedAt: string;
      endpoint: string;
      reason: string;
      topic?: string;
      eventId?: string;
      httpStatus: number;
    }>
  >([]);
  const [endpointsHealth, setEndpointsHealth] = useState<{
    orders: EndpointHealth;
    issues: EndpointHealth;
  } | null>(null);
  const [pendingOrderPatches, setPendingOrderPatches] = useState<Record<string, OrderSyncPatch>>({});
  const [apiIssues, setApiIssues] = useState<Array<Record<string, unknown>>>([]);
  const [firestoreIssues, setFirestoreIssues] = useState<DropeaIssueRecord[]>([]);
  const [ledgerIssues, setLedgerIssues] = useState<Record<string, DropeaIssueRecord>>({});

  // Checklist España guardado en Firestore
  const [spainCoverageVerified, setSpainCoverageVerified] = useState(false);
  const [spainCodVerified, setSpainCodVerified] = useState(false);
  const [spainTariffsVerified, setSpainTariffsVerified] = useState(false);
  const [dropeaStoreId, setDropeaStoreId] = useState<string>('');
  const [integrationNotes, setIntegrationNotes] = useState('');
  const [savingChecklist, setSavingChecklist] = useState(false);

  const loadAllIntegrationData = useCallback(async () => {
    setLoading(true);
    try {
      const token = await getIdToken();
      if (!token) return;

      const [statusRes, ledgerRes, issuesRes, fsInt, fsConn, fsWh, fsIssues] = await Promise.all([
        fetch('/api/integrations/status', {
          headers: { Authorization: `Bearer ${token}` },
        }).then((r) => (r.ok ? r.json() : null)),
        fetch('/api/dropea', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action: 'webhook-ledger' }),
        }).then((r) => (r.ok ? r.json() : null)),
        fetch('/api/dropea', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action: 'list-issues' }),
        }).then((r) => (r.ok ? r.json() : null)),
        fetchIntegrationsAdmin().catch(() => []),
        fetchDropeaConnectionState().catch(() => null),
        fetchWebhookEventsAdmin().catch(() => []),
        fetchDropeaIssuesAdmin().catch(() => []),
      ]);

      const resolvedOrigin =
        String(statusRes?.storeProfile?.storeUrl || statusRes?.baseOrigin || '').trim() ||
        (typeof window !== 'undefined' ? window.location.origin : '');

      if (statusRes?.ok) {
        setEnvStatus({
          dropeaConfigured: Boolean(statusRes.dropeaConfigured),
          dropeaApiBaseConfigured: Boolean(statusRes.dropeaApiBaseConfigured),
          baseUrl: String(statusRes.baseUrl || 'https://es.public-api.dropea.com'),
          baseUrlSource: String(statusRes.baseUrlSource || 'official_es_default'),
          dropeaWebhookSecretConfigured: Boolean(statusRes.dropeaWebhookSecretConfigured),
          exchangeRateApiKeyConfigured: Boolean(statusRes.exchangeRateApiKeyConfigured),
          ordersWebhookUrl: String(statusRes.ordersWebhookUrl || '/api/webhooks/dropea/orders'),
          issuesWebhookUrl: String(statusRes.issuesWebhookUrl || '/api/webhooks/dropea/issues'),
        });
        if (statusRes.hmacSelfTest) setHmacSelfTest(statusRes.hmacSelfTest);
      }

      if (fsConn) {
        setConnectionState({
          ...fsConn,
          storeName: DEFAULT_STORE_PROFILE.storeName,
          storeEmail: DEFAULT_STORE_PROFILE.storeEmail,
          storeUrl: resolvedOrigin || fsConn.storeUrl || '',
          storeType: 'GENERIC',
        });
        if (fsConn.dropeaStoreId && !dropeaStoreId) {
          setDropeaStoreId(String(fsConn.dropeaStoreId));
        }
      } else {
        setConnectionState((prev) => ({
          ...prev,
          storeUrl: resolvedOrigin || prev.storeUrl,
        }));
      }

      if (ledgerRes?.ok && ledgerRes.ledger) {
        setLedgerEvents(Array.isArray(ledgerRes.ledger.events) ? ledgerRes.ledger.events : []);
        setValidationErrors(
          Array.isArray(ledgerRes.ledger.validationErrors)
            ? ledgerRes.ledger.validationErrors
            : [],
        );
        setEndpointsHealth(ledgerRes.ledger.endpointsHealth || null);
        setPendingOrderPatches(ledgerRes.ledger.orderSyncStates || {});
        setLedgerIssues(ledgerRes.ledger.issues || {});
      }

      if (issuesRes?.apiIssues) {
        setApiIssues(Array.isArray(issuesRes.apiIssues) ? issuesRes.apiIssues : []);
      }

      setFirestoreEvents(fsWh);
      setFirestoreIssues(fsIssues);

      const dropeaDoc = fsInt.find((i) => i.id === 'dropea') as
        | {
            spainCoverageVerified?: boolean;
            spainCodVerified?: boolean;
            spainTariffsVerified?: boolean;
            dropeaStoreId?: number | null;
            notes?: string;
          }
        | undefined;
      if (dropeaDoc) {
        setSpainCoverageVerified(Boolean(dropeaDoc.spainCoverageVerified));
        setSpainCodVerified(Boolean(dropeaDoc.spainCodVerified));
        setSpainTariffsVerified(Boolean(dropeaDoc.spainTariffsVerified));
        setDropeaStoreId(dropeaDoc.dropeaStoreId ? String(dropeaDoc.dropeaStoreId) : '');
        setIntegrationNotes(dropeaDoc.notes || '');
      }
    } finally {
      setLoading(false);
    }
  }, [getIdToken, dropeaStoreId]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      await Promise.resolve();
      if (!active) return;
      await loadAllIntegrationData();
    };
    void init();
    return () => {
      active = false;
    };
  }, [loadAllIntegrationData]);

  const handleCopy = async (label: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedMsg(`${label} copiado al portapapeles.`);
      setTimeout(() => setCopiedMsg(''), 2500);
    } catch {
      // ignore
    }
  };

  const persistConnectionFromShop = async (
    shop: DropeaShopRecord | null,
    apiAuthorized: boolean,
    syncErr: string | null,
    storeUrlOverride?: string,
  ) => {
    const emailVerified =
      shop === null
        ? null
        : shop.status !== 'PENDING_VERIFICATION';
    const nextState: DropeaConnectionState = {
      ...connectionState,
      storeName: DEFAULT_STORE_PROFILE.storeName,
      storeEmail: DEFAULT_STORE_PROFILE.storeEmail,
      storeUrl: storeUrlOverride || connectionState.storeUrl,
      storeType: 'GENERIC',
      dropeaStoreId: shop?.id ?? connectionState.dropeaStoreId ?? null,
      registrationStatus: shop ? shop.status : 'NOT_REGISTERED',
      emailVerified,
      domainVerificationStatus: shop?.domainVerification?.status || (shop ? 'PENDING' : 'NOT_STARTED'),
      txtRecordName: shop?.domainVerification?.txtRecordName ?? null,
      txtRecordValue: shop?.domainVerification?.txtRecordValue ?? null,
      lastDomainCheckResult: shop?.domainVerification?.lastCheckResult ?? null,
      autoCheckUntil: shop?.domainVerification?.autoCheckUntil ?? null,
      apiAuthorized,
      lastSyncAt: new Date().toISOString(),
      lastSyncError: syncErr,
    };
    setConnectionState(nextState);
    if (shop?.id) {
      setDropeaStoreId(String(shop.id));
    }
    await saveDropeaConnectionState(nextState).catch(() => {});
  };

  const handleVerifyConnection = async () => {
    setVerifyingConn(true);
    setFeedback('');
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sesión expirada.');
      const res = await fetch('/api/dropea', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'verify-connection' }),
      });
      const data = await res.json();
      const shops = Array.isArray(data.shops) ? (data.shops as DropeaShopRecord[]) : [];
      const primaryShop = (data.primaryShop as DropeaShopRecord | null) || shops[0] || null;
      if (Array.isArray(data.capabilityMatrix)) {
        setCapabilityMatrix(data.capabilityMatrix as CapabilityMatrixEntry[]);
      }

      setConnectionProbe({
        checked: true,
        ok: Boolean(data.ok),
        message: String(data.message || ''),
        user: data.user || null,
        shops,
        primaryShop,
        carriers: Array.isArray(data.carriers) ? data.carriers : [],
        spainCoverageSample: Array.isArray(data.spainCoverageSample)
          ? data.spainCoverageSample
          : [],
        webhooks: Array.isArray(data.webhooks) ? data.webhooks : [],
        permissions: Array.isArray(data.permissions) ? data.permissions : [],
      });

      await persistConnectionFromShop(
        primaryShop,
        Boolean(data.apiAuthorized),
        data.ok ? null : String(data.message || 'Sin autorización'),
        data.storeProfile?.storeUrl,
      );

      setFeedback(data.message || 'Verificación en modo lectura finalizada.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Error al verificar conexión.');
    } finally {
      setVerifyingConn(false);
    }
  };

  const handleToggleAccountAuthorization = async (authorized: boolean) => {
    const next: DropeaConnectionState = {
      ...connectionState,
      accountAuthorizedByDropea: authorized,
      accountBlockReason: authorized
        ? 'Cuenta confirmada manualmente tras revisión fiscal y activación contractual en Dropea.'
        : 'Cuenta pendiente de revisión fiscal y habilitación contractual por parte de Dropea.',
    };
    setConnectionState(next);
    await saveDropeaConnectionState(next).catch(() => {});
    await recordAuditLog({
      actorUid,
      actorEmail,
      action: authorized
        ? 'Confirmar habilitación contractual Dropea'
        : 'Marcar cuenta Dropea pendiente de habilitación',
      targetCollection: 'settings_drafts',
      targetId: 'dropea_connection',
      details: next.accountBlockReason,
    });
  };

  const handleRegisterGenericShop = async () => {
    if (!connectionState.accountAuthorizedByDropea) {
      setFeedback(
        'Operación bloqueada: confirma primero que Dropea ha aprobado la revisión fiscal y contractual antes de intentar escrituras.',
      );
      return;
    }
    setRegisteringShop(true);
    setFeedback('');
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sesión expirada.');
      const res = await fetch('/api/dropea', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'register-generic-shop',
          confirmAccountAuthorized: connectionState.accountAuthorizedByDropea,
          url: connectionState.storeUrl,
        }),
      });
      const data = await res.json();
      if (data.ok && data.shop) {
        const shop = data.shop as DropeaShopRecord;
        await persistConnectionFromShop(shop, true, null, data.storeProfile?.storeUrl);
        await recordAuditLog({
          actorUid,
          actorEmail,
          action: 'Registrar tienda externa GENERIC en Dropea',
          targetCollection: 'settings_drafts',
          targetId: 'dropea_connection',
          details: `store_id=${shop.id} · status=${shop.status}`,
        });
      } else {
        await persistConnectionFromShop(
          connectionProbe.primaryShop,
          connectionState.apiAuthorized,
          String(data.message || 'Error al registrar tienda'),
        );
      }
      setFeedback(String(data.message || 'Operación completada.'));
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Error al registrar tienda externa.');
    } finally {
      setRegisteringShop(false);
    }
  };

  const handleCheckDomainTxt = async () => {
    const targetShopId = connectionState.dropeaStoreId || Number(dropeaStoreId || 0);
    if (!targetShopId || !connectionState.accountAuthorizedByDropea) {
      setFeedback(
        'Para comprobar DNS TXT necesitas un store_id registrado y la cuenta habilitada contractualmente.',
      );
      return;
    }
    setCheckingDns(true);
    setFeedback('');
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sesión expirada.');
      const res = await fetch('/api/dropea', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'check-shop-domain',
          confirmAccountAuthorized: connectionState.accountAuthorizedByDropea,
          shopId: targetShopId,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        const dv = data.domainVerification as DropeaShopRecord['domainVerification'];
        const next: DropeaConnectionState = {
          ...connectionState,
          registrationStatus: String(data.status || connectionState.registrationStatus),
          emailVerified:
            String(data.status || '') !== 'PENDING_VERIFICATION'
              ? true
              : connectionState.emailVerified,
          domainVerificationStatus: dv?.status || connectionState.domainVerificationStatus,
          txtRecordName: dv?.txtRecordName ?? connectionState.txtRecordName,
          txtRecordValue: dv?.txtRecordValue ?? connectionState.txtRecordValue,
          lastDomainCheckResult: dv?.lastCheckResult ?? null,
          autoCheckUntil: dv?.autoCheckUntil ?? connectionState.autoCheckUntil,
          lastSyncAt: new Date().toISOString(),
          lastSyncError: null,
        };
        setConnectionState(next);
        await saveDropeaConnectionState(next).catch(() => {});
      }
      setFeedback(String(data.message || 'Verificación DNS completada.'));
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Error al comprobar DNS TXT.');
    } finally {
      setCheckingDns(false);
    }
  };

  const handleRunHmacSelfTest = async () => {
    setTestingHmac(true);
    try {
      const token = await getIdToken();
      if (!token) return;
      const res = await fetch('/api/dropea', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'verify-hmac-self-test' }),
      });
      const data = await res.json();
      if (data.ok) {
        setHmacSelfTest(data);
        setFeedback(
          data.passed && data.negativeCheckPassed
            ? 'Test oficial HMAC-SHA256 superado (positivo y rechazo de payload alterado).'
            : 'Test HMAC-SHA256 con advertencias.',
        );
      }
    } finally {
      setTestingHmac(false);
    }
  };

  const handleSaveSpainChecklist = async () => {
    setSavingChecklist(true);
    setFeedback('');
    try {
      const allDone = spainCoverageVerified && spainCodVerified && spainTariffsVerified;
      const parsedStoreId =
        dropeaStoreId.trim() && /^\d+$/.test(dropeaStoreId.trim())
          ? Number(dropeaStoreId.trim())
          : null;
      await saveIntegrationStatus({
        provider: 'dropea',
        configured: envStatus.dropeaConfigured,
        spainCoverageVerified,
        spainCodVerified,
        spainTariffsVerified,
        dropeaStoreId: parsedStoreId,
        notes: integrationNotes,
      });
      await publishStoreSettings({
        ...settings,
        defaultCountry: 'España',
        dropeaSpainVerified:
          allDone &&
          connectionState.accountAuthorizedByDropea &&
          connectionState.registrationStatus === 'ACTIVE',
      });
      await recordAuditLog({
        actorUid,
        actorEmail,
        action: 'Actualizar configuración Dropea España',
        targetCollection: 'integrations',
        targetId: 'dropea',
        details: allDone ? 'Checklist España completo' : 'Checklist guardado',
      });
      setFeedback('Checklist de operación España y store_id guardados en Firestore.');
      await onReload();
    } finally {
      setSavingChecklist(false);
    }
  };

  const pendingReconciliationCount = useMemo(() => {
    const evCount = ledgerEvents.filter((e) => !e.reconciledToFirestore).length;
    const ordCount = Object.values(pendingOrderPatches).filter((o) => !o.syncedToFirestore).length;
    return evCount + ordCount;
  }, [ledgerEvents, pendingOrderPatches]);

  const handleReconcileWithFirestore = async () => {
    setReconciling(true);
    setFeedback('');
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sesión expirada.');

      const reconciledEventIds: string[] = [];
      const reconciledOrderKeys: string[] = [];
      let updatedOrders = 0;

      for (const ev of ledgerEvents) {
        if (!ev.reconciledToFirestore) {
          await recordWebhookEventAdmin(ev);
          reconciledEventIds.push(ev.id);
        }
      }

      for (const iss of Object.values(ledgerIssues)) {
        const matchedOrder = orders.find(
          (o) =>
            (iss.externalOrderId && o.externalDropeaId === iss.externalOrderId) ||
            (iss.trackingNumber && o.trackingNumber === iss.trackingNumber),
        );
        await upsertDropeaIssueAdmin({
          ...iss,
          orderNumber: matchedOrder?.orderNumber || iss.orderNumber || null,
        });
      }

      for (const [key, patch] of Object.entries(pendingOrderPatches)) {
        if (patch.syncedToFirestore) continue;
        const target = orders.find(
          (o) =>
            (patch.orderId && o.id === patch.orderId) ||
            (patch.orderNumber && o.orderNumber === patch.orderNumber) ||
            (patch.externalDropeaId && o.externalDropeaId === patch.externalDropeaId),
        );
        if (target) {
          await updateOrderAdmin({
            orderId: target.id,
            dropeaStatus: patch.dropeaStatus,
            externalDropeaId: patch.externalDropeaId ?? target.externalDropeaId ?? null,
            dropeaRawStatus: patch.dropeaRawStatus ?? target.dropeaRawStatus ?? null,
            dropeaSubStatus: patch.dropeaSubStatus ?? target.dropeaSubStatus ?? null,
            trackingNumber: patch.trackingNumber ?? target.trackingNumber ?? null,
            trackingUrl: patch.trackingUrl ?? target.trackingUrl ?? null,
            lastTransmitAttemptAt:
              patch.lastTransmitAttemptAt ?? target.lastTransmitAttemptAt ?? null,
            lastErrorMessage: patch.lastErrorMessage ?? null,
            history: target.history || [],
            note: `Reconciliado con registro del servidor / webhook Dropea (${
              patch.dropeaRawStatus || patch.dropeaStatus
            })`,
            actorEmail,
          });
          await recordSyncLog({
            orderId: target.id,
            orderNumber: target.orderNumber,
            action: 'reconcile_server_webhook_state',
            status: patch.dropeaStatus,
            externalId: patch.externalDropeaId ?? target.externalDropeaId ?? null,
            message: `Estado reconciliado: ${patch.dropeaRawStatus || patch.dropeaStatus}`,
            actorUid,
          });
          updatedOrders += 1;
        }
        reconciledOrderKeys.push(key);
      }

      await fetch('/api/dropea', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'mark-webhooks-reconciled',
          eventIds: reconciledEventIds,
          orderKeys: reconciledOrderKeys,
        }),
      });

      setFeedback(
        `Sincronización completada: ${reconciledEventIds.length} evento(s) webhook y ${updatedOrders} pedido(s) actualizados en Firestore.`,
      );
      await Promise.all([loadAllIntegrationData(), onReload()]);
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'Error al reconciliar webhooks con Firestore.',
      );
    } finally {
      setReconciling(false);
    }
  };

  const productStats = useMemo(() => {
    const linked = products.filter((p) => Boolean(p.dropeaId?.trim())).length;
    const published = products.filter((p) => p.status === 'published').length;
    const drafts = products.filter((p) => p.status === 'draft' || p.status === 'review').length;
    return { total: products.length, linked, published, drafts };
  }, [products]);

  const orderStatusCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const o of orders) {
      map[o.dropeaStatus] = (map[o.dropeaStatus] || 0) + 1;
    }
    return map;
  }, [orders]);

  const combinedEvents = useMemo(() => {
    const seen = new Set<string>();
    const list: WebhookEventRecord[] = [];
    for (const ev of [...ledgerEvents, ...firestoreEvents]) {
      if (!seen.has(ev.id)) {
        seen.add(ev.id);
        list.push(ev);
      }
    }
    return list.slice(0, 50);
  }, [ledgerEvents, firestoreEvents]);

  const isIntegrationBlocked =
    !connectionState.accountAuthorizedByDropea ||
    !envStatus.dropeaConfigured ||
    !connectionState.apiAuthorized;

  const isFullyActive =
    !isIntegrationBlocked &&
    connectionState.registrationStatus === 'ACTIVE' &&
    connectionState.domainVerificationStatus === 'VERIFIED';

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-[#0B1B3A]">
            Conexión con Dropea — Tienda Externa (&ldquo;Otra&rdquo;)
          </h2>
          <p className="text-sm text-slate-500">
            Integración directa vía API REST v2 oficial de Dropea España (sin Shopify), registro de
            tienda externa, verificación DNS TXT, importación al catálogo y Webhooks HMAC-SHA256.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAllIntegrationData()}
          disabled={loading}
          className="px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B1B3A] inline-flex items-center gap-2 cursor-pointer self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Actualizar panel
        </button>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-[#0B1B3A] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}
      {copiedMsg && (
        <div className="p-3 rounded-xl bg-green-50 border border-green-200 text-xs text-green-800 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{copiedMsg}</span>
        </div>
      )}

      {/* 1. CONEXIÓN CON DROPEA COMO TIENDA EXTERNA "OTRA" (GENERIC) */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
              <Store className="w-5 h-5 text-[#FF6B00]" />
              Conexión con Dropea (Tienda Externa Tipo &ldquo;Otra&rdquo; / GENERIC)
            </h3>
            <p className="text-xs text-slate-500">
              Tienda personalizada en Next.js + Firebase Firestore. No requiere ni utiliza Shopify.
            </p>
          </div>
          <span
            className={`px-3 py-1.5 rounded-lg text-xs font-bold border self-start ${
              isFullyActive
                ? 'bg-green-50 border-green-200 text-green-800'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            {isFullyActive
              ? 'Integración Activa en Dropea ES'
              : 'Integración NO activa · Pendiente de habilitación / verificación'}
          </span>
        </div>

        {/* Aviso de cuenta pendiente de revisión fiscal y habilitación contractual */}
        <div
          className={`p-4 rounded-xl border text-xs space-y-3 ${
            connectionState.accountAuthorizedByDropea
              ? 'bg-blue-50/70 border-blue-200 text-[#0B1B3A]'
              : 'bg-amber-50 border-amber-300 text-amber-950'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                connectionState.accountAuthorizedByDropea ? 'text-[#0077FF]' : 'text-amber-700'
              }`}
            />
            <div className="space-y-1">
              <p className="font-bold">
                {connectionState.accountAuthorizedByDropea
                  ? 'Cuenta confirmada como habilitada por Dropea (escrituras desbloqueadas tras validación API)'
                  : 'Cuenta pendiente de revisión fiscal y habilitación contractual en Dropea'}
              </p>
              <p>
                {connectionState.accountAuthorizedByDropea
                  ? 'Antes de ejecutar cada escritura (registro de tienda o comprobación DNS), el backend valida en vivo la API Key contra /dropshipper/me y evita duplicados.'
                  : 'Mientras exista este bloqueo, el sistema no declara activa la integración ni intenta operaciones de escritura en Dropea. El resto de Todo En Uno Market (catálogo propio, carrito, pedidos COD y administración) sigue 100% operativo.'}
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer bg-white/80 px-3 py-2 rounded-lg border border-black/10">
            <input
              type="checkbox"
              checked={connectionState.accountAuthorizedByDropea}
              onChange={(e) => void handleToggleAccountAuthorization(e.target.checked)}
            />
            Confirmo que Dropea ya ha completado la revisión fiscal y habilitado contractualmente la cuenta
          </label>
        </div>

        {/* Datos oficiales de la tienda externa */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="text-slate-500 font-semibold flex items-center gap-1.5">
              <Store className="w-3.5 h-3.5 text-[#0B1B3A]" />
              Nombre de tienda (Tipo: Otra)
            </p>
            <p className="font-bold text-[#0B1B3A] text-sm">{connectionState.storeName}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="text-slate-500 font-semibold flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-[#0077FF]" />
              Email oficial de registro
            </p>
            <p className="font-mono font-bold text-[#0B1B3A]">{connectionState.storeEmail}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="text-slate-500 font-semibold flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-green-600" />
              Dominio público configurado
            </p>
            <p className="font-mono font-bold text-[#0077FF] break-all">
              {connectionState.storeUrl || 'No detectado (configura APP_URL)'}
            </p>
          </div>
        </div>

        {/* 6 Tarjetas de estado en tiempo real */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
            <p className="text-slate-500 font-semibold">1. Estado del registro de la tienda</p>
            <p className="font-bold text-[#0B1B3A]">
              {REGISTRATION_STATUS_LABELS[connectionState.registrationStatus] ||
                connectionState.registrationStatus}
            </p>
            <p className="font-mono text-[11px] text-slate-400">
              {connectionState.registrationStatus}
            </p>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
            <p className="text-slate-500 font-semibold">2. Verificación del email</p>
            <p
              className={`font-bold ${
                connectionState.emailVerified === true
                  ? 'text-green-700'
                  : connectionState.emailVerified === false
                    ? 'text-amber-700'
                    : 'text-slate-700'
              }`}
            >
              {connectionState.emailVerified === true
                ? 'Email verificado en Dropea'
                : connectionState.emailVerified === false
                  ? 'Pendiente de confirmar enlace en email'
                  : 'Pendiente de registrar tienda'}
            </p>
            <p className="text-[11px] text-slate-400 truncate">{connectionState.storeEmail}</p>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
            <p className="text-slate-500 font-semibold">3. Verificación del dominio</p>
            <p
              className={`font-bold ${
                connectionState.domainVerificationStatus === 'VERIFIED'
                  ? 'text-green-700'
                  : 'text-amber-700'
              }`}
            >
              {DOMAIN_STATUS_LABELS[connectionState.domainVerificationStatus] ||
                connectionState.domainVerificationStatus}
            </p>
            <p className="text-[11px] text-slate-400">
              Último DNS: {connectionState.lastDomainCheckResult || 'Sin comprobar'}
            </p>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
            <p className="text-slate-500 font-semibold">4. Identificador de tienda (store_id)</p>
            <p className="font-mono font-extrabold text-sm text-[#0B1B3A]">
              {connectionState.dropeaStoreId ? `#${connectionState.dropeaStoreId}` : 'Sin asignar'}
            </p>
            <p className="text-[11px] text-slate-400">Tipo: {connectionState.storeType}</p>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
            <p className="text-slate-500 font-semibold">5. Autorización de la API</p>
            <p
              className={`font-bold ${
                envStatus.dropeaConfigured && connectionState.apiAuthorized
                  ? 'text-green-700'
                  : 'text-amber-700'
              }`}
            >
              {!envStatus.dropeaConfigured
                ? 'DROPEA_API_KEY no configurada'
                : connectionState.apiAuthorized
                  ? 'API Key autorizada (lectura verificada)'
                  : 'No verificada o bloqueada (401/403)'}
            </p>
            <p className="text-[11px] text-slate-400 truncate">{envStatus.baseUrl}</p>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
            <p className="text-slate-500 font-semibold">6. Última sincronización</p>
            <p className="font-bold text-[#0B1B3A]">
              {connectionState.lastSyncAt
                ? new Date(connectionState.lastSyncAt).toLocaleString('es-ES')
                : 'Aún no ejecutada'}
            </p>
            <p className="text-[11px] text-rose-600 truncate">
              {connectionState.lastSyncError || 'Sin errores registrados'}
            </p>
          </div>
        </div>

        {/* Botones de acción de tienda externa */}
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => void handleVerifyConnection()}
            disabled={verifyingConn}
            className="px-4 py-2.5 rounded-lg bg-[#0B1B3A] hover:bg-[#132954] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <Activity className="w-4 h-4" />
            {verifyingConn ? 'Consultando API...' : 'Consultar estado real en Dropea (GET)'}
          </button>

          <button
            type="button"
            onClick={() => void handleRegisterGenericShop()}
            disabled={
              registeringShop ||
              !connectionState.accountAuthorizedByDropea ||
              !envStatus.dropeaConfigured
            }
            className="px-4 py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Store className="w-4 h-4" />
            {registeringShop
              ? 'Registrando tienda...'
              : 'Registrar tienda externa ("Otra") en Dropea'}
          </button>

          <button
            type="button"
            onClick={() => void handleCheckDomainTxt()}
            disabled={
              checkingDns ||
              !connectionState.accountAuthorizedByDropea ||
              !(connectionState.dropeaStoreId || dropeaStoreId)
            }
            className="px-4 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#0B1B3A] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Globe className="w-4 h-4 text-[#0077FF]" />
            {checkingDns ? 'Comprobando DNS...' : 'Verificar registro DNS TXT'}
          </button>
        </div>

        {/* Registros DNS TXT reales devueltos por Dropea API */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-bold text-[#0B1B3A] flex items-center gap-1.5">
              <Server className="w-4 h-4 text-[#0077FF]" />
              Registros DNS TXT oficiales devueltos por Dropea
            </h4>
            {connectionState.autoCheckUntil && (
              <span className="text-[11px] text-slate-500">
                Auto-verificación hasta:{' '}
                {new Date(connectionState.autoCheckUntil).toLocaleString('es-ES')}
              </span>
            )}
          </div>

          {connectionState.txtRecordName && connectionState.txtRecordValue ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-600">Tipo: TXT · Nombre / Host</span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy('Nombre registro TXT', connectionState.txtRecordName || '')
                      }
                      className="text-[#0077FF] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      Copiar
                    </button>
                  </div>
                  <p className="font-mono text-[#0B1B3A] break-all">
                    {connectionState.txtRecordName}
                  </p>
                </div>

                <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-600">Valor TXT</span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy('Valor registro TXT', connectionState.txtRecordValue || '')
                      }
                      className="text-[#0077FF] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      Copiar
                    </button>
                  </div>
                  <p className="font-mono text-[#0B1B3A] break-all">
                    {connectionState.txtRecordValue}
                  </p>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-200 text-slate-700 space-y-1">
                <p className="font-bold text-[#0B1B3A]">
                  Cómo añadir este registro TXT en tu proveedor DNS (Cloudflare, Namecheap, GoDaddy, DonDominio, etc.):
                </p>
                <ol className="list-decimal list-inside space-y-0.5">
                  <li>Accede a la zona DNS del dominio de tu tienda pública.</li>
                  <li>Crea un nuevo registro de tipo <strong>TXT</strong>.</li>
                  <li>
                    En <strong>Nombre / Host</strong> pega exactamente:{' '}
                    <code>{connectionState.txtRecordName}</code> (si tu panel añade el dominio raíz
                    automáticamente, introduce solo el subdominio relativo).
                  </li>
                  <li>
                    En <strong>Valor / Contenido</strong> pega exactamente:{' '}
                    <code>{connectionState.txtRecordValue}</code> con TTL automático o 300 s.
                  </li>
                  <li>
                    Espera unos minutos a la propagación DNS y pulsa{' '}
                    <strong>Verificar registro DNS TXT</strong>.
                  </li>
                </ol>
              </div>
            </div>
          ) : (
            <p className="text-slate-600">
              Dropea aún no ha devuelto registros DNS TXT para esta tienda (no se muestran valores
              inventados). Cuando la cuenta esté autorizada, registra la tienda o consulta{' '}
              <code>GET /dropshipper/shops/{'{id}'}</code> para obtener los valores reales de{' '}
              <code>txt_record_name</code> y <code>txt_record_value</code>.
            </p>
          )}
        </div>

        {/* Distinción de flujo para tienda externa personalizada (sin Shopify) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <p className="font-bold text-[#0B1B3A]">1. Consultar Dropea</p>
            <p className="text-slate-600 mt-0.5">
              Lectura directa del catálogo España vía <code>GET /dropshipper/products</code> y{' '}
              <code>/categories</code>.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <p className="font-bold text-[#0B1B3A]">2. Importar a Firestore</p>
            <p className="text-slate-600 mt-0.5">
              Cada producto seleccionado se guarda en Firestore únicamente como{' '}
              <strong>borrador</strong> con sus IDs de Dropea.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <p className="font-bold text-[#0B1B3A]">3. Publicar en la tienda</p>
            <p className="text-slate-600 mt-0.5">
              El administrador edita categoría, galería, descripción y precio EUR y publica
              manualmente.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <p className="font-bold text-[#0B1B3A]">4. Sincronizar cambios</p>
            <p className="text-slate-600 mt-0.5">
              Detecta cambios de stock y coste proveedor sin sobrescribir tu precio de venta EUR.
            </p>
          </div>
        </div>
      </section>

      {/* A. Estado de variables de entorno (booleanos) & verificación en modo lectura */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-[#0077FF]" />
            Variables de Entorno del Servidor y Permisos de API Key
          </h3>
          <button
            type="button"
            onClick={() => void handleVerifyConnection()}
            disabled={verifyingConn}
            className="px-4 py-2 rounded-lg bg-[#0B1B3A] hover:bg-[#132954] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 self-start"
          >
            <Activity className="w-4 h-4" />
            {verifyingConn ? 'Verificando API Dropea...' : 'Probar permisos reales (GET)'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="font-mono font-bold text-[#0B1B3A]">DROPEA_API_KEY</p>
            <p
              className={
                envStatus.dropeaConfigured
                  ? 'text-green-700 font-semibold'
                  : 'text-amber-700 font-semibold'
              }
            >
              {envStatus.dropeaConfigured
                ? 'Configurada en servidor'
                : 'Pendiente en Secrets del servidor'}
            </p>
            <p className="text-slate-500">Valor privado solo en backend</p>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="font-mono font-bold text-[#0B1B3A]">DROPEA_API_BASE</p>
            <p className="text-[#0077FF] font-semibold truncate">{envStatus.baseUrl}</p>
            <p className="text-slate-500">
              {envStatus.dropeaApiBaseConfigured
                ? `Desde ${envStatus.baseUrlSource}`
                : 'Endpoint oficial España (ES)'}
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="font-mono font-bold text-[#0B1B3A]">DROPEA_WEBHOOK_SECRET</p>
            <p
              className={
                envStatus.dropeaWebhookSecretConfigured
                  ? 'text-green-700 font-semibold'
                  : 'text-amber-700 font-semibold'
              }
            >
              {envStatus.dropeaWebhookSecretConfigured
                ? 'Configurada (HMAC-SHA256 activo)'
                : 'Pendiente en Secrets del servidor'}
            </p>
            <p className="text-slate-500">Validación exclusiva de Webhooks</p>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="font-mono font-bold text-[#0B1B3A]">EXCHANGE_RATE_API_KEY</p>
            <p className="text-slate-700 font-semibold">
              {envStatus.exchangeRateApiKeyConfigured
                ? 'Configurada (opcional FX)'
                : 'Opcional · No bloquea EUR ni Dropea'}
            </p>
            <p className="text-slate-500">Moneda principal: EUR (€)</p>
          </div>
        </div>

        {connectionProbe.checked && (
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p
                className={`text-xs font-bold ${
                  connectionProbe.ok ? 'text-green-700' : 'text-amber-800'
                }`}
              >
                {connectionProbe.message}
              </p>
              {connectionProbe.user && (
                <span className="text-xs text-slate-600">
                  Cuenta Dropea:{' '}
                  <strong>{String(connectionProbe.user.name || connectionProbe.user.email || '')}</strong>
                </span>
              )}
            </div>

            {connectionProbe.permissions.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                {connectionProbe.permissions.map((p) => (
                  <div
                    key={p.scope}
                    className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#0B1B3A]">{p.scope}</span>
                      <span
                        className={`font-bold ${
                          p.status === 'granted'
                            ? 'text-green-700'
                            : p.status === 'denied'
                              ? 'text-rose-600'
                              : 'text-amber-700'
                        }`}
                      >
                        {p.status === 'granted'
                          ? `OK (${p.httpStatus})`
                          : p.status === 'denied'
                            ? `DENEGADO (${p.httpStatus})`
                            : `HTTP ${p.httpStatus}`}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">{p.endpoint}</p>
                  </div>
                ))}
              </div>
            )}

            {connectionProbe.shops.length > 0 && (
              <div className="text-xs text-slate-700">
                <strong>Tiendas detectadas en Dropea:</strong>{' '}
                {connectionProbe.shops
                  .map((s) => `#${s.id} (${s.name} · ${s.storeType} · ${s.status})`)
                  .join(' · ')}
              </div>
            )}

            {connectionProbe.carriers.length > 0 && (
              <div className="text-xs text-slate-700">
                <strong>Transportistas disponibles:</strong>{' '}
                {connectionProbe.carriers
                  .map((c) => String(c.name || c.code || c.id))
                  .join(', ')}
              </div>
            )}
          </div>
        )}

        {capabilityMatrix.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <h4 className="text-xs font-bold text-[#0B1B3A]">
              Compatibilidad real de endpoints Dropea v2 para tiendas externas (&ldquo;Otra&rdquo; / GENERIC)
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3">Endpoint</th>
                    <th className="py-2 pr-3">Disponibilidad</th>
                    <th className="py-2">Detalle real</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {capabilityMatrix.map((row) => (
                    <tr key={row.endpoint}>
                      <td className="py-2 pr-3 font-mono font-semibold text-[#0B1B3A]">
                        {row.endpoint}
                      </td>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        <span
                          className={`font-bold ${
                            row.category === 'working_or_ready'
                              ? 'text-green-700'
                              : row.category === 'requires_authorization'
                                ? 'text-amber-700'
                                : 'text-rose-700'
                          }`}
                        >
                          {row.category === 'working_or_ready'
                            ? 'Disponible (Lectura)'
                            : row.category === 'requires_authorization'
                              ? 'Requiere autorización'
                              : 'Solo Shopify (No disponible)'}
                        </span>
                      </td>
                      <td className="py-2 text-slate-600">{row.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* B. Cobertura España, COD, EUR y Tienda */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
          <Truck className="w-5 h-5 text-green-600" />
          Operación España (ES), Contra Reembolso (COD) y Tarifas en EUR
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              store_id oficial en Dropea (para pedidos y enlace)
            </label>
            <input
              value={dropeaStoreId}
              onChange={(e) => setDropeaStoreId(e.target.value)}
              placeholder="Ej. 12 (detectado en GET /dropshipper/shops)"
              className="w-full h-10 px-3 rounded-lg border border-slate-200 text-xs font-mono"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Notas logísticas España / transportistas / almacenes
            </label>
            <input
              value={integrationNotes}
              onChange={(e) => setIntegrationNotes(e.target.value)}
              placeholder="CTT, TIPSA, GLS · Condiciones de entrega y reembolso en España..."
              className="w-full h-10 px-3 rounded-lg border border-slate-200 text-xs"
            />
          </div>
        </div>

        <div className="space-y-2 text-sm">
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={spainCoverageVerified}
              onChange={(e) => setSpainCoverageVerified(e.target.checked)}
            />
            Cobertura logística en España (ES) y transportistas verificados
          </label>
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={spainCodVerified}
              onChange={(e) => setSpainCodVerified(e.target.checked)}
            />
            Pago contra reembolso (COD) en España confirmado y habilitado
          </label>
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={spainTariffsVerified}
              onChange={(e) => setSpainTariffsVerified(e.target.checked)}
            />
            Tarifas en EUR (€) y márgenes comprobados (cumple floor ORDER_TOTAL_BELOW_COST)
          </label>
        </div>

        <button
          type="button"
          disabled={savingChecklist}
          onClick={() => void handleSaveSpainChecklist()}
          className="px-4 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold cursor-pointer"
        >
          {savingChecklist ? 'Guardando...' : 'Guardar verificación de España'}
        </button>
      </section>

      {/* C. Resumen de Catálogo y Pedidos + Regla de No Auto-aprobación */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
              <Package className="w-5 h-5 text-[#0077FF]" />
              Importar productos desde Dropea
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('catalogo')}
              className="text-xs font-bold text-[#0077FF] hover:underline cursor-pointer"
            >
              Abrir Importador →
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xl font-extrabold text-[#0B1B3A]">{productStats.total}</p>
              <p className="text-[11px] text-slate-500">Total catálogo</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xl font-extrabold text-[#0077FF]">{productStats.linked}</p>
              <p className="text-[11px] text-slate-500">Con ID Dropea</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xl font-extrabold text-green-700">{productStats.published}</p>
              <p className="text-[11px] text-slate-500">Publicados</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xl font-extrabold text-[#FF6B00]">{productStats.drafts}</p>
              <p className="text-[11px] text-slate-500">En borrador</p>
            </div>
          </div>
          <p className="text-xs text-slate-600">
            Los productos importados se guardan en Firestore como <strong>borrador</strong> con su{' '}
            <code>dropea_product_id</code>, <code>variant_id</code>, SKU, coste proveedor en EUR y
            stock real, y solo se publican cuando el administrador lo aprueba manualmente.
          </p>
        </section>

        <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
              <ShoppingBag className="w-5 h-5 text-[#FF6B00]" />
              Pedidos y Cola Manual Dropea
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('pedidos')}
              className="text-xs font-bold text-[#0077FF] hover:underline cursor-pointer"
            >
              Gestionar Pedidos →
            </button>
          </div>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>Política estricta:</strong> Los pedidos en Dropea solo se emiten cuando la
              tienda externa está <code>ACTIVE</code> y la cuenta autorizada, en estado{' '}
              <strong>PENDING</strong> sin llamadas automáticas a <code>/confirm</code> ni{' '}
              <code>/cancel</code>.
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
            {(
              [
                'pending_send',
                'pending_dropea_approval',
                'approved_in_dropea',
                'preparing',
                'shipped_to_customer',
                'delivered',
                'inconclusive',
                'error',
                'requires_manual',
                'created_manually',
              ] as DropeaSyncStatus[]
            ).map((st) => (
              <div
                key={st}
                className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
              >
                <span className="truncate text-slate-600">{DROPEA_STATUS_LABELS[st]}</span>
                <strong className="font-mono text-[#0B1B3A]">{orderStatusCounts[st] || 0}</strong>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* D. Webhooks Oficiales, Seguridad HMAC y Reconciliación */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
            <Webhook className="w-5 h-5 text-[#0077FF]" />
            Webhooks Oficiales de Dropea (Firma HMAC-SHA256)
          </h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleRunHmacSelfTest()}
              disabled={testingHmac}
              className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-[#0B1B3A] hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-green-600" />
              {testingHmac ? 'Probando...' : 'Verificar algoritmo HMAC'}
            </button>
            <button
              type="button"
              onClick={() => void handleReconcileWithFirestore()}
              disabled={reconciling}
              className="px-4 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reconciling ? 'animate-spin' : ''}`} />
              Sincronizar eventos con Firestore ({pendingReconciliationCount})
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[#0B1B3A]">
                1. Webhook de Pedidos (order.created, order.status.changed, order.cancelled)
              </span>
              <button
                type="button"
                onClick={() => void handleCopy('URL Webhook Pedidos', envStatus.ordersWebhookUrl)}
                className="px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                Copiar
              </button>
            </div>
            <p className="font-mono text-[11px] break-all text-[#0077FF] bg-white p-2 rounded border border-slate-200">
              {envStatus.ordersWebhookUrl}
            </p>
            {endpointsHealth && (
              <p className="text-slate-600">
                Recibidos: <strong>{endpointsHealth.orders.totalReceived}</strong> · Rechazados:{' '}
                <strong>{endpointsHealth.orders.totalRejected}</strong> · Duplicados:{' '}
                <strong>{endpointsHealth.orders.totalDuplicates}</strong>
              </p>
            )}
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[#0B1B3A]">
                2. Webhook de Incidencias (issue.created, issue.status.changed, issue.resolved)
              </span>
              <button
                type="button"
                onClick={() => void handleCopy('URL Webhook Incidencias', envStatus.issuesWebhookUrl)}
                className="px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                Copiar
              </button>
            </div>
            <p className="font-mono text-[11px] break-all text-[#0077FF] bg-white p-2 rounded border border-slate-200">
              {envStatus.issuesWebhookUrl}
            </p>
            {endpointsHealth && (
              <p className="text-slate-600">
                Recibidos: <strong>{endpointsHealth.issues.totalReceived}</strong> · Rechazados:{' '}
                <strong>{endpointsHealth.issues.totalRejected}</strong> · Duplicados:{' '}
                <strong>{endpointsHealth.issues.totalDuplicates}</strong>
              </p>
            )}
          </div>
        </div>

        {hmacSelfTest && (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Validación local HMAC:</strong> {hmacSelfTest.details} (
              <code>{hmacSelfTest.expectedFormat}</code>)
            </span>
            <span
              className={`font-bold ${
                hmacSelfTest.passed && hmacSelfTest.negativeCheckPassed
                  ? 'text-green-700'
                  : 'text-rose-600'
              }`}
            >
              {hmacSelfTest.passed && hmacSelfTest.negativeCheckPassed ? 'VERIFICADO' : 'ERROR'}
            </span>
          </div>
        )}

        {connectionProbe.webhooks.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-bold text-[#0B1B3A]">
              Suscripciones registradas en Dropea (GET /dropshipper/webhooks):
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3">Topic</th>
                    <th className="py-2 pr-3">URL</th>
                    <th className="py-2">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {connectionProbe.webhooks.map((wh, idx) => (
                    <tr key={String(wh.id || idx)}>
                      <td className="py-2 pr-3 font-mono font-semibold">{String(wh.topic)}</td>
                      <td className="py-2 pr-3 font-mono break-all">{String(wh.url)}</td>
                      <td className="py-2 font-bold">
                        {wh.active ? (
                          <span className="text-green-700">Activo</span>
                        ) : (
                          <span className="text-rose-600">Desactivado</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Últimos eventos recibidos */}
        <div className="space-y-2">
          <p className="text-xs font-bold text-[#0B1B3A]">
            Últimos eventos recibidos ({combinedEvents.length})
          </p>
          {combinedEvents.length === 0 ? (
            <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-4">
              Aún no se han recibido eventos Webhook en vivo. Cuando registres las URLs anteriores
              en tu panel de Dropea (<code>v2.app.dropea.com</code>), aparecerán aquí en tiempo real.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3">Recepción</th>
                    <th className="py-2 pr-3">Topic</th>
                    <th className="py-2 pr-3">Recurso / Ref.</th>
                    <th className="py-2 pr-3">Estado</th>
                    <th className="py-2">Firestore</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {combinedEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="py-2 pr-3 font-mono text-[11px] text-slate-500">
                        {new Date(ev.receivedAt).toLocaleString('es-ES')}
                      </td>
                      <td className="py-2 pr-3 font-mono font-semibold text-[#0B1B3A]">
                        {ev.topic}
                      </td>
                      <td className="py-2 pr-3 font-mono">
                        #{String(ev.resourceId)}
                        {ev.externalOrderId ? ` (${ev.externalOrderId})` : ''}
                      </td>
                      <td className="py-2 pr-3">{ev.details || ev.rawStatus || ev.outcome}</td>
                      <td className="py-2">
                        {ev.reconciledToFirestore ? (
                          <span className="text-green-700 font-semibold">Sincronizado</span>
                        ) : (
                          <span className="text-amber-700 font-semibold">Pendiente</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Errores de validación / firma */}
        {validationErrors.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <p className="text-xs font-bold text-rose-700 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" />
              Últimos rechazos de validación o firma ({validationErrors.length})
            </p>
            <div className="space-y-1.5 text-xs">
              {validationErrors.slice(0, 10).map((err, i) => (
                <div
                  key={i}
                  className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 flex flex-wrap justify-between gap-2"
                >
                  <span>
                    <strong>[{err.endpoint}]</strong> {err.reason}
                  </span>
                  <span className="font-mono text-[11px]">
                    HTTP {err.httpStatus} · {new Date(err.receivedAt).toLocaleString('es-ES')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* E. Incidencias Logísticas (Issues) */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
        <h3 className="text-base font-bold text-[#0B1B3A]">
          Incidencias de Transporte en Dropea ({firestoreIssues.length + apiIssues.length})
        </h3>
        {firestoreIssues.length === 0 &&
        Object.keys(ledgerIssues).length === 0 &&
        apiIssues.length === 0 ? (
          <p className="text-xs text-slate-500">
            No hay incidencias activas registradas actualmente.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">Incidencia</th>
                  <th className="py-2 pr-3">Tipo</th>
                  <th className="py-2 pr-3">Tracking / Pedido</th>
                  <th className="py-2 pr-3">Transportista</th>
                  <th className="py-2">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...firestoreIssues, ...Object.values(ledgerIssues)]
                  .filter(
                    (iss, idx, arr) => arr.findIndex((x) => x.issueId === iss.issueId) === idx,
                  )
                  .map((iss) => (
                    <tr key={iss.id}>
                      <td className="py-2 pr-3 font-mono font-bold">#{iss.issueId}</td>
                      <td className="py-2 pr-3">{iss.type}</td>
                      <td className="py-2 pr-3 font-mono">
                        {iss.trackingNumber || iss.orderNumber || iss.externalOrderId || 'N/D'}
                      </td>
                      <td className="py-2 pr-3">{iss.carrier || 'N/D'}</td>
                      <td className="py-2 font-semibold">{iss.status}</td>
                    </tr>
                  ))}
                {apiIssues.map((iss, idx) => (
                  <tr key={`api_${String(iss.id || idx)}`}>
                    <td className="py-2 pr-3 font-mono font-bold">#{String(iss.id)}</td>
                    <td className="py-2 pr-3">{String(iss.type || 'GENERAL_INCIDENCE')}</td>
                    <td className="py-2 pr-3 font-mono">
                      {String(iss.tracking_number || iss.order_id || 'N/D')}
                    </td>
                    <td className="py-2 pr-3">{String(iss.carrier || 'N/D')}</td>
                    <td className="py-2 font-semibold">{String(iss.status || 'OPEN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
