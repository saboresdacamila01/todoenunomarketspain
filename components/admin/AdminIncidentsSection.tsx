'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, ShieldAlert } from 'lucide-react';
import { DROPEA_STATUS_LABELS } from '@/lib/constants';
import {
  fetchDropeaIssuesAdmin,
  upsertDropeaIssueAdmin,
} from '@/lib/store-service';
import type { DropeaIssueRecord, OrderRecord } from '@/lib/types';

export function AdminIncidentsSection({
  orders,
  getIdToken,
  onNavigateTab,
}: {
  orders: OrderRecord[];
  getIdToken: () => Promise<string | null>;
  onNavigateTab: (tab: 'pedidos' | 'dropea') => void;
}) {
  const [loading, setLoading] = useState(true);
  const [firestoreIssues, setFirestoreIssues] = useState<DropeaIssueRecord[]>([]);
  const [apiIssues, setApiIssues] = useState<Array<Record<string, unknown>>>([]);
  const [validationErrors, setValidationErrors] = useState<
    Array<{
      receivedAt: string;
      endpoint: string;
      reason: string;
      httpStatus: number;
    }>
  >([]);
  const [feedback, setFeedback] = useState('');

  const loadIncidents = useCallback(async () => {
    setLoading(true);
    setFeedback('');
    try {
      const token = await getIdToken();
      const [fsIssues, apiRes, ledgerRes] = await Promise.all([
        fetchDropeaIssuesAdmin().catch(() => []),
        token
          ? fetch('/api/dropea', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ action: 'list-issues' }),
            }).then((r) => (r.ok ? r.json() : null))
          : Promise.resolve(null),
        token
          ? fetch('/api/dropea', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ action: 'webhook-ledger' }),
            }).then((r) => (r.ok ? r.json() : null))
          : Promise.resolve(null),
      ]);

      setFirestoreIssues(fsIssues);
      if (apiRes?.apiIssues && Array.isArray(apiRes.apiIssues)) {
        setApiIssues(apiRes.apiIssues as Array<Record<string, unknown>>);
      }
      if (ledgerRes?.ledger?.validationErrors) {
        setValidationErrors(ledgerRes.ledger.validationErrors);
      }
    } finally {
      setLoading(false);
    }
  }, [getIdToken]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      await Promise.resolve();
      if (!active) return;
      await loadIncidents();
    };
    void init();
    return () => {
      active = false;
    };
  }, [loadIncidents]);

  const orderIncidents = useMemo(
    () =>
      orders.filter((o) =>
        ['error', 'inconclusive', 'requires_manual', 'rejected'].includes(o.dropeaStatus),
      ),
    [orders],
  );

  const handleSaveApiIssueToFirestore = async (iss: Record<string, unknown>) => {
    const issueId = Number(iss.id || 0);
    if (!issueId) return;
    await upsertDropeaIssueAdmin({
      id: `issue_${issueId}`,
      issueId,
      orderNumber: null,
      externalOrderId: iss.order_id ? String(iss.order_id) : null,
      trackingNumber: iss.tracking_number ? String(iss.tracking_number) : null,
      carrier: iss.carrier ? String(iss.carrier) : null,
      type: String(iss.type || 'GENERAL_INCIDENCE'),
      status: String(iss.status || 'OPEN'),
      isActive: Boolean(iss.is_active ?? true),
      description: iss.description ? String(iss.description) : undefined,
    });
    setFeedback(`Incidencia #${issueId} guardada en Firestore para seguimiento.`);
    await loadIncidents();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-[#0B1B3A] flex items-center gap-2">
            <AlertTriangle className="w-6 h-6 text-[#FF6B00]" />
            Centro de Incidencias (Pedidos, Transporte y Webhooks)
          </h2>
          <p className="text-sm text-slate-500">
            Control centralizado de incidencias reportadas por Dropea, pedidos pendientes de
            intervención manual y errores técnicos registrados.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadIncidents()}
          disabled={loading}
          className="px-4 py-2 rounded-lg bg-[#0B1B3A] hover:bg-[#132954] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Actualizar incidencias
        </button>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-green-50 border border-green-200 text-xs text-green-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-500 font-semibold">Pedidos con incidencia Dropea</p>
          <p className="text-2xl font-extrabold text-rose-600 font-mono">{orderIncidents.length}</p>
          <p className="text-xs text-slate-500">Error, inconcluso, rechazo o manual</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-500 font-semibold">Incidencias de reparto (Dropea)</p>
          <p className="text-2xl font-extrabold text-[#FF6B00] font-mono">
            {firestoreIssues.length + apiIssues.length}
          </p>
          <p className="text-xs text-slate-500">Webhooks & API /dropshipper/issues</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-500 font-semibold">Rechazos de firma Webhook</p>
          <p className="text-2xl font-extrabold text-[#0B1B3A] font-mono">
            {validationErrors.length}
          </p>
          <p className="text-xs text-slate-500">Eventos bloqueados por HMAC</p>
        </div>
      </div>

      {/* Pedidos con error o contingencia manual */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-[#0B1B3A]">
            Pedidos que requieren revisión ({orderIncidents.length})
          </h3>
          <button
            type="button"
            onClick={() => onNavigateTab('pedidos')}
            className="text-xs font-bold text-[#0077FF] hover:underline cursor-pointer"
          >
            Ir a Pedidos →
          </button>
        </div>

        {orderIncidents.length === 0 ? (
          <p className="text-xs text-slate-500">
            No hay pedidos en estado de error, inconcluso o contingencia manual actualmente.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {orderIncidents.map((o) => (
              <div key={o.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-[#0B1B3A]">
                    #{o.orderNumber} · {o.customerSnapshot.fullName}
                  </p>
                  <p className="text-rose-700">
                    {DROPEA_STATUS_LABELS[o.dropeaStatus]}
                    {o.lastErrorMessage ? ` — ${o.lastErrorMessage}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab('pedidos')}
                  className="px-3 py-1.5 rounded-lg bg-[#0B1B3A] text-white font-semibold cursor-pointer"
                >
                  Gestionar
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Incidencias logísticas desde Dropea */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-[#0B1B3A]">
            Incidencias logísticas de transporte (Dropea)
          </h3>
          <button
            type="button"
            onClick={() => onNavigateTab('dropea')}
            className="text-xs font-bold text-[#0077FF] hover:underline cursor-pointer"
          >
            Ver Webhooks e Integración →
          </button>
        </div>

        {firestoreIssues.length === 0 && apiIssues.length === 0 ? (
          <p className="text-xs text-slate-500">
            No se detectaron incidencias activas en Firestore ni en la consulta directa a Dropea.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">ID Incidencia</th>
                  <th className="py-2 pr-3">Tipo</th>
                  <th className="py-2 pr-3">Tracking / Pedido</th>
                  <th className="py-2 pr-3">Transportista</th>
                  <th className="py-2 pr-3">Estado</th>
                  <th className="py-2 text-right">Origen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {firestoreIssues.map((iss) => (
                  <tr key={iss.id}>
                    <td className="py-2.5 pr-3 font-mono font-bold">#{iss.issueId}</td>
                    <td className="py-2.5 pr-3">{iss.type}</td>
                    <td className="py-2.5 pr-3 font-mono">
                      {iss.trackingNumber || iss.orderNumber || iss.externalOrderId || 'N/D'}
                    </td>
                    <td className="py-2.5 pr-3">{iss.carrier || 'N/D'}</td>
                    <td className="py-2.5 pr-3 font-semibold">{iss.status}</td>
                    <td className="py-2.5 text-right text-slate-500">Firestore</td>
                  </tr>
                ))}
                {apiIssues.map((iss, idx) => (
                  <tr key={`api_${String(iss.id || idx)}`}>
                    <td className="py-2.5 pr-3 font-mono font-bold">#{String(iss.id)}</td>
                    <td className="py-2.5 pr-3">{String(iss.type || 'GENERAL_INCIDENCE')}</td>
                    <td className="py-2.5 pr-3 font-mono">
                      {String(iss.tracking_number || iss.order_id || 'N/D')}
                    </td>
                    <td className="py-2.5 pr-3">{String(iss.carrier || 'N/D')}</td>
                    <td className="py-2.5 pr-3 font-semibold">{String(iss.status || 'OPEN')}</td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => void handleSaveApiIssueToFirestore(iss)}
                        className="text-[#0077FF] font-semibold hover:underline cursor-pointer"
                      >
                        Guardar en Firestore
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {validationErrors.length > 0 && (
        <section className="bg-white border border-rose-200 rounded-2xl p-5 space-y-2">
          <h3 className="text-sm font-bold text-rose-700 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4" />
            Intentos de Webhook rechazados ({validationErrors.length})
          </h3>
          <div className="space-y-1.5 text-xs">
            {validationErrors.slice(0, 10).map((err, i) => (
              <div
                key={i}
                className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 flex justify-between gap-2"
              >
                <span>
                  <strong>[{err.endpoint}]</strong> {err.reason}
                </span>
                <span className="font-mono">
                  HTTP {err.httpStatus} · {new Date(err.receivedAt).toLocaleString('es-ES')}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
