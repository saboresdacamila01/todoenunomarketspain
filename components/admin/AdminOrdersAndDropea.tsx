'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  Phone,
  RefreshCw,
  SearchCheck,
  Send,
} from 'lucide-react';
import {
  DROPEA_STATUS_LABELS,
  INTERNAL_ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
} from '@/lib/constants';
import { formatEurDirect } from '@/lib/currency';
import { recordAuditLog, recordSyncLog, updateOrderAdmin } from '@/lib/store-service';
import type {
  DropeaSyncStatus,
  InternalOrderStatus,
  OrderRecord,
  PaymentStatus,
} from '@/lib/types';

export function AdminOrdersAndDropea({
  orders,
  getIdToken,
  actorUid,
  actorEmail,
  onReload,
}: {
  orders: OrderRecord[];
  getIdToken: () => Promise<string | null>;
  actorUid: string;
  actorEmail: string;
  onReload: () => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [dropeaFilter, setDropeaFilter] = useState<string>('all');
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [manualDropeaId, setManualDropeaId] = useState('');
  const [manualNotesInput, setManualNotesInput] = useState('');
  const [copiedMsg, setCopiedMsg] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const [working, setWorking] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      const matchSearch =
        !q ||
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerSnapshot.fullName.toLowerCase().includes(q) ||
        o.customerSnapshot.email.toLowerCase().includes(q) ||
        (o.externalDropeaId || '').toLowerCase().includes(q);
      const matchInternal = statusFilter === 'all' || o.internalStatus === statusFilter;
      const matchDropea = dropeaFilter === 'all' || o.dropeaStatus === dropeaFilter;
      return matchSearch && matchInternal && matchDropea;
    });
  }, [orders, search, statusFilter, dropeaFilter]);

  const contingencyCount = useMemo(
    () =>
      orders.filter((o) =>
        ['error', 'inconclusive', 'requires_manual', 'pending_send'].includes(o.dropeaStatus),
      ).length,
    [orders],
  );

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsg(`${label} copiado al portapapeles.`);
      setTimeout(() => setCopiedMsg(''), 2500);
    } catch {
      // ignore
    }
  };

  const handleUpdateStatuses = async (
    order: OrderRecord,
    updates: {
      internalStatus?: InternalOrderStatus;
      paymentStatus?: PaymentStatus;
      dropeaStatus?: DropeaSyncStatus;
      note: string;
    },
  ) => {
    setWorking(true);
    setActionMsg('');
    try {
      await updateOrderAdmin({
        orderId: order.id,
        internalStatus: updates.internalStatus,
        paymentStatus: updates.paymentStatus,
        dropeaStatus: updates.dropeaStatus,
        history: order.history || [],
        note: updates.note,
        actorEmail,
      });
      await recordAuditLog({
        actorUid,
        actorEmail,
        action: 'Actualizar estado de pedido',
        targetCollection: 'orders',
        targetId: order.id,
        details: `${order.orderNumber}: ${updates.note}`,
      });
      setActionMsg('Estado actualizado en Firestore.');
      await onReload();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Error al actualizar estado.');
    } finally {
      setWorking(false);
    }
  };

  const handleSendToDropea = async (order: OrderRecord) => {
    if (order.externalDropeaId) {
      setActionMsg(
        `Envío bloqueado: el pedido ya tiene ID externo ${order.externalDropeaId} para evitar duplicados.`,
      );
      return;
    }

    setWorking(true);
    setActionMsg('');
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
          action: 'create-order',
          orderId: order.id,
          orderNumber: order.orderNumber,
          existingExternalId: order.externalDropeaId || null,
          customerSnapshot: order.customerSnapshot,
          items: order.items,
        }),
      });
      const data = await res.json();
      const nextStatus: DropeaSyncStatus = data.ok
        ? 'pending_dropea_approval'
        : (data.dropeaStatus as DropeaSyncStatus) || 'requires_manual';

      await updateOrderAdmin({
        orderId: order.id,
        dropeaStatus: nextStatus,
        externalDropeaId: data.externalDropeaId || null,
        dropeaRawStatus: data.dropeaRawStatus || null,
        dropeaSubStatus: data.dropeaSubStatus || null,
        lastTransmitAttemptAt: data.lastTransmitAttemptAt || new Date().toISOString(),
        lastErrorMessage: data.ok ? null : data.message || null,
        history: order.history || [],
        note: data.message || 'Intento de transmisión a Dropea España.',
        actorEmail,
      });

      await recordSyncLog({
        orderId: order.id,
        orderNumber: order.orderNumber,
        action: 'send_to_dropea_pending_queue',
        status: nextStatus,
        externalId: data.externalDropeaId || null,
        message: data.message,
        actorUid,
      });

      setActionMsg(data.message);
      await onReload();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Error al enviar a Dropea.');
    } finally {
      setWorking(false);
    }
  };

  const handleCheckDuplicateInDropea = async (order: OrderRecord) => {
    setWorking(true);
    setActionMsg('');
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
          action: 'check-order-by-ref',
          orderNumber: order.orderNumber,
        }),
      });
      const data = await res.json();
      if (data.ok && data.found && data.externalDropeaId) {
        await updateOrderAdmin({
          orderId: order.id,
          externalDropeaId: data.externalDropeaId,
          dropeaStatus: (data.dropeaStatus as DropeaSyncStatus) || 'pending_dropea_approval',
          internalStatus: data.internalStatus || order.internalStatus,
          dropeaRawStatus: data.rawStatus || null,
          dropeaSubStatus: data.subStatus || null,
          trackingNumber: data.trackingNumber || null,
          trackingUrl: data.trackingUrl || null,
          lastErrorMessage: null,
          history: order.history || [],
          note: `Verificado en Dropea por referencia ${order.orderNumber} (ID ${data.externalDropeaId}) para evitar duplicados.`,
          actorEmail,
        });
        await recordSyncLog({
          orderId: order.id,
          orderNumber: order.orderNumber,
          action: 'verify_duplicate_by_external_order_id',
          status: data.dropeaStatus || 'pending_dropea_approval',
          externalId: data.externalDropeaId,
          message: data.message,
          actorUid,
        });
        await onReload();
      }
      setActionMsg(data.message || 'Verificación completada.');
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Error al verificar duplicado en Dropea.');
    } finally {
      setWorking(false);
    }
  };

  const handleRegisterManualDropeaId = async (order: OrderRecord) => {
    if (!manualDropeaId.trim()) return;
    setWorking(true);
    setActionMsg('');
    try {
      const nowIso = new Date().toISOString();
      await updateOrderAdmin({
        orderId: order.id,
        dropeaStatus: 'created_manually',
        externalDropeaId: manualDropeaId.trim(),
        manualNotes: manualNotesInput.trim() || null,
        manualCreatedAt: nowIso,
        lastErrorMessage: null,
        history: order.history || [],
        note: `Pedido registrado manualmente en Dropea con ID: ${manualDropeaId.trim()}${
          manualNotesInput.trim() ? ` (${manualNotesInput.trim()})` : ''
        }`,
        actorEmail,
      });
      await recordSyncLog({
        orderId: order.id,
        orderNumber: order.orderNumber,
        action: 'manual_contingency_registration',
        status: 'created_manually',
        externalId: manualDropeaId.trim(),
        message: manualNotesInput.trim() || 'ID externo registrado manualmente por administrador.',
        actorUid,
      });
      setManualDropeaId('');
      setManualNotesInput('');
      setActionMsg('ID manual de Dropea y notas de contingencia guardados correctamente.');
      await onReload();
    } finally {
      setWorking(false);
    }
  };

  const handleSyncDropeaStatus = async (order: OrderRecord) => {
    if (!order.externalDropeaId) return;
    setWorking(true);
    setActionMsg('');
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
          action: 'sync-order',
          externalDropeaId: order.externalDropeaId,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        await updateOrderAdmin({
          orderId: order.id,
          dropeaStatus: (data.dropeaStatus as DropeaSyncStatus) || order.dropeaStatus,
          internalStatus: data.internalStatus || order.internalStatus,
          dropeaRawStatus: data.rawStatus || null,
          dropeaSubStatus: data.subStatus || null,
          trackingNumber: data.trackingNumber || null,
          trackingUrl: data.trackingUrl || null,
          history: order.history || [],
          note: `Sincronización Dropea: ${data.rawStatus}${data.subStatus ? ` / ${data.subStatus}` : ''}`,
          actorEmail,
        });
        await onReload();
        setActionMsg(
          `Estado actualizado desde Dropea (${order.externalDropeaId}): ${data.rawStatus}${
            data.subStatus ? ` / ${data.subStatus}` : ''
          }${data.trackingNumber ? ` · Seguimiento: ${data.trackingNumber}` : ''}`,
        );
      } else {
        setActionMsg(data.message);
      }
    } finally {
      setWorking(false);
    }
  };

  const exportCsv = () => {
    const header = [
      'Pedido',
      'Cliente',
      'Email',
      'Telefono',
      'Direccion',
      'Localidad',
      'ProvinciaES',
      'CP',
      'TotalEUR',
      'MetodoPago',
      'EstadoPago',
      'EstadoInterno',
      'EstadoDropea',
      'IDDropea',
    ].join(',');
    const rows = filtered.map((o) =>
      [
        `"${o.orderNumber}"`,
        `"${o.customerSnapshot.fullName.replace(/"/g, '""')}"`,
        `"${o.customerSnapshot.email}"`,
        `"${o.customerSnapshot.phone}"`,
        `"${o.customerSnapshot.address.replace(/"/g, '""')}"`,
        `"${o.customerSnapshot.city}"`,
        `"${o.customerSnapshot.state}"`,
        `"${o.customerSnapshot.postalCode}"`,
        o.totalEur,
        o.paymentMethod,
        o.paymentStatus,
        o.internalStatus,
        o.dropeaStatus,
        `"${o.externalDropeaId || ''}"`,
      ].join(','),
    );
    const blob = new Blob([[header, ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pedidos_es_todo_en_uno_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeOrder = useMemo(
    () => (selectedOrder ? orders.find((o) => o.id === selectedOrder.id) || selectedOrder : null),
    [orders, selectedOrder],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-[#0B1B3A]">
            Pedidos y Contingencia Dropea (España)
          </h2>
          <p className="text-sm text-slate-500">
            Todos los pedidos contra reembolso se guardan primero en Firestore y nunca se aprueban
            automáticamente en Dropea.
          </p>
        </div>
        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B1B3A] cursor-pointer self-start"
        >
          <Download className="w-4 h-4" />
          Exportar pedidos CSV
        </button>
      </div>

      {contingencyCount > 0 && (
        <div className="p-4 rounded-xl bg-orange-50 border border-orange-200 text-orange-900 text-sm flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-[#FF6B00] shrink-0 mt-0.5" />
          <div>
            <strong>Alerta de sincronización:</strong> Hay {contingencyCount} pedido(s) pendientes de
            envío o que requieren atención manual en Dropea. Selecciona cualquiera para copiar los
            datos de envío o registrar el ID externo manualmente.
          </div>
        </div>
      )}

      {actionMsg && (
        <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-[#0B1B3A]">
          {actionMsg}
        </div>
      )}
      {copiedMsg && (
        <div className="p-3 rounded-lg bg-green-50 border border-green-200 text-xs text-green-800 flex items-center gap-1.5">
          <Check className="w-4 h-4" />
          {copiedMsg}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar #pedido, cliente, correo o ID Dropea..."
            className="h-10 px-3.5 rounded-lg border border-slate-200 text-sm"
          />
          <select
            aria-label="Filtrar estado interno"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-10 px-3 rounded-lg border border-slate-200 text-sm bg-white"
          >
            <option value="all">Todos los estados internos</option>
            {Object.entries(INTERNAL_ORDER_STATUS_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrar estado Dropea"
            value={dropeaFilter}
            onChange={(e) => setDropeaFilter(e.target.value)}
            className="h-10 px-3 rounded-lg border border-slate-200 text-sm bg-white"
          >
            <option value="all">Todos los estados Dropea</option>
            {Object.entries(DROPEA_STATUS_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>

        {filtered.length === 0 ? (
          <p className="text-sm text-slate-500 py-8 text-center">
            No hay pedidos registrados con esos filtros.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 pr-4">Pedido</th>
                  <th className="py-2.5 pr-4">Cliente</th>
                  <th className="py-2.5 pr-4">Total EUR</th>
                  <th className="py-2.5 pr-4">Pago</th>
                  <th className="py-2.5 pr-4">Estado Interno</th>
                  <th className="py-2.5 pr-4">Dropea</th>
                  <th className="py-2.5 text-right">Gestión</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((o) => (
                  <tr
                    key={o.id}
                    className={`hover:bg-slate-50/80 ${
                      activeOrder?.id === o.id ? 'bg-blue-50/50' : ''
                    }`}
                  >
                    <td className="py-3 pr-4 font-mono font-bold text-[#0B1B3A]">
                      {o.orderNumber}
                    </td>
                    <td className="py-3 pr-4">
                      <p className="font-semibold text-[#0B1B3A]">{o.customerSnapshot.fullName}</p>
                      <p className="text-xs text-slate-500">
                        {o.customerSnapshot.city}, {o.customerSnapshot.state}
                      </p>
                    </td>
                    <td className="py-3 pr-4 font-mono tabular-nums font-bold">
                      {formatEurDirect(o.totalEur)}
                    </td>
                    <td className="py-3 pr-4 text-xs">
                      <span className="font-semibold block">Contra reembolso</span>
                      <span className="text-slate-500">
                        {PAYMENT_STATUS_LABELS[o.paymentStatus] || o.paymentStatus}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-xs font-semibold">
                      {INTERNAL_ORDER_STATUS_LABELS[o.internalStatus]}
                    </td>
                    <td className="py-3 pr-4 text-xs">
                      <span
                        className={`font-semibold ${
                          ['error', 'requires_manual', 'inconclusive'].includes(o.dropeaStatus)
                            ? 'text-rose-600'
                            : 'text-[#0B1B3A]'
                        }`}
                      >
                        {DROPEA_STATUS_LABELS[o.dropeaStatus]}
                      </span>
                      {o.externalDropeaId && (
                        <span className="block font-mono text-[11px] text-slate-500">
                          ID: {o.externalDropeaId}
                        </span>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedOrder(o)}
                        className="px-3 py-1.5 rounded-lg bg-[#0B1B3A] text-white text-xs font-semibold hover:bg-[#132954] cursor-pointer"
                      >
                        Ver detalles
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {activeOrder && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-lg font-extrabold text-[#0B1B3A]">
                Detalle del Pedido #{activeOrder.orderNumber}
              </h3>
              <p className="text-xs text-slate-500">
                ID interno: {activeOrder.id} · Moneda visualizada: {activeOrder.displayCurrency || 'EUR'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href={`https://wa.me/${activeOrder.customerSnapshot.phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                  `Hola ${activeOrder.customerSnapshot.fullName}, te contactamos de Todo En Uno Market respecto a tu pedido #${activeOrder.orderNumber}.`,
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <MessageCircle className="w-4 h-4" />
                WhatsApp cliente
              </a>
              <a
                href={`tel:${activeOrder.customerSnapshot.phone}`}
                className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-[#0B1B3A] inline-flex items-center gap-1.5 hover:bg-slate-50"
              >
                <Phone className="w-4 h-4" />
                Llamar
              </a>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm space-y-1">
                <p className="font-bold text-[#0B1B3A]">{activeOrder.customerSnapshot.fullName}</p>
                <p className="text-slate-600">{activeOrder.customerSnapshot.email}</p>
                <p className="text-slate-600">Tel: {activeOrder.customerSnapshot.phone}</p>
                <p className="text-slate-700 pt-1">
                  {activeOrder.customerSnapshot.address}, {activeOrder.customerSnapshot.city},{' '}
                  {activeOrder.customerSnapshot.state}, CP {activeOrder.customerSnapshot.postalCode}
                  , {activeOrder.customerSnapshot.country}
                </p>
                {activeOrder.customerSnapshot.deliveryReference && (
                  <p className="text-xs text-slate-500">
                    Indicaciones: {activeOrder.customerSnapshot.deliveryReference}
                  </p>
                )}
              </div>

              <div className="p-4 rounded-xl border border-slate-200 space-y-2 text-sm">
                <h4 className="font-bold text-[#0B1B3A]">Productos del pedido</h4>
                {activeOrder.items.map((it, idx) => (
                  <div key={idx} className="flex justify-between gap-2 text-xs sm:text-sm">
                    <span>
                      {it.quantity}x {it.name} {it.variant ? `(${it.variant})` : ''} · SKU {it.sku}
                    </span>
                    <span className="font-mono font-semibold">
                      {formatEurDirect(it.lineTotalEur)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Estado interno
                  </label>
                  <select
                    disabled={working}
                    value={activeOrder.internalStatus}
                    onChange={(e) =>
                      void handleUpdateStatuses(activeOrder, {
                        internalStatus: e.target.value as InternalOrderStatus,
                        note: `Estado interno cambiado a ${e.target.value}`,
                      })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 text-xs font-semibold bg-white"
                  >
                    {Object.entries(INTERNAL_ORDER_STATUS_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Estado del pago
                  </label>
                  <select
                    disabled={working}
                    value={activeOrder.paymentStatus}
                    onChange={(e) =>
                      void handleUpdateStatuses(activeOrder, {
                        paymentStatus: e.target.value as PaymentStatus,
                        note: `Estado de pago actualizado a ${e.target.value}`,
                      })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 text-xs font-semibold bg-white"
                  >
                    {Object.entries(PAYMENT_STATUS_LABELS)
                      .filter(([k]) => k !== 'paypal_captured_pending_webhook')
                      .map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <div className="p-4 rounded-xl border border-slate-200 space-y-3">
                <h4 className="text-sm font-bold text-[#0B1B3A]">
                  Sincronización Dropea España (Sin auto-aprobación)
                </h4>
                <div className="text-xs text-slate-600 space-y-1">
                  <p>
                    Estado actual:{' '}
                    <strong>{DROPEA_STATUS_LABELS[activeOrder.dropeaStatus]}</strong>
                    {activeOrder.externalDropeaId &&
                      ` · ID Dropea: ${activeOrder.externalDropeaId}`}
                  </p>
                  {(activeOrder.dropeaRawStatus || activeOrder.dropeaSubStatus) && (
                    <p className="font-mono text-[11px] text-slate-500">
                      Estado oficial Dropea: {activeOrder.dropeaRawStatus || 'N/A'}
                      {activeOrder.dropeaSubStatus ? ` / ${activeOrder.dropeaSubStatus}` : ''}
                    </p>
                  )}
                  {activeOrder.trackingNumber && (
                    <p className="text-xs text-[#0B1B3A]">
                      Seguimiento: <span className="font-mono">{activeOrder.trackingNumber}</span>{' '}
                      {activeOrder.trackingUrl && (
                        <a
                          href={activeOrder.trackingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#0077FF] hover:underline ml-1"
                        >
                          Rastrear envío
                        </a>
                      )}
                    </p>
                  )}
                  {activeOrder.lastErrorMessage && (
                    <p className="text-rose-700 bg-rose-50 border border-rose-200 rounded px-2.5 py-1.5">
                      Último aviso: {activeOrder.lastErrorMessage}
                    </p>
                  )}
                  {activeOrder.manualNotes && (
                    <p className="text-slate-600 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5">
                      Nota manual: {activeOrder.manualNotes}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={working || Boolean(activeOrder.externalDropeaId)}
                    onClick={() => void handleSendToDropea(activeOrder)}
                    className="px-3.5 py-2 rounded-lg bg-[#0B1B3A] hover:bg-[#132954] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Enviar a cola PENDING Dropea
                  </button>

                  {!activeOrder.externalDropeaId && (
                    <button
                      type="button"
                      disabled={working}
                      onClick={() => void handleCheckDuplicateInDropea(activeOrder)}
                      className="px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <SearchCheck className="w-3.5 h-3.5" />
                      Verificar en Dropea antes de reenviar
                    </button>
                  )}

                  {activeOrder.externalDropeaId && (
                    <button
                      type="button"
                      disabled={working}
                      onClick={() => void handleSyncDropeaStatus(activeOrder)}
                      className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-[#0B1B3A] hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Consultar estado en Dropea
                    </button>
                  )}

                  <a
                    href="https://v2.app.dropea.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-[#0077FF] hover:bg-blue-50 inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Abrir panel Dropea
                  </a>
                </div>

                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <p className="text-xs font-bold text-slate-700">
                    Contingencia manual rápida (1 clic para copiar):
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          'Datos del cliente',
                          `${activeOrder.customerSnapshot.fullName}\nTel: ${activeOrder.customerSnapshot.phone}\nEmail: ${activeOrder.customerSnapshot.email}`,
                        )
                      }
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      Copiar cliente
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          'Dirección completa',
                          `${activeOrder.customerSnapshot.address}, ${activeOrder.customerSnapshot.city}, ${activeOrder.customerSnapshot.state}, CP ${activeOrder.customerSnapshot.postalCode}, ${activeOrder.customerSnapshot.country}${
                            activeOrder.customerSnapshot.deliveryReference
                              ? ` (Ref: ${activeOrder.customerSnapshot.deliveryReference})`
                              : ''
                          }`,
                        )
                      }
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      Copiar dirección
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          'Productos y variantes',
                          activeOrder.items
                            .map(
                              (i) =>
                                `${i.quantity}x ${i.name}${i.variant ? ` [${i.variant}]` : ''} (SKU: ${i.sku}${i.dropeaId ? `, DropeaID: ${i.dropeaId}` : ''}${i.dropeaVariantId ? `, VariantID: ${i.dropeaVariantId}` : ''})`,
                            )
                            .join('\n'),
                        )
                      }
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      Copiar productos
                    </button>
                  </div>

                  <div className="space-y-2 pt-2">
                    <div className="flex gap-2">
                      <input
                        value={manualDropeaId}
                        onChange={(e) => setManualDropeaId(e.target.value)}
                        placeholder="ID externo de pedido creado manualmente en Dropea"
                        className="flex-1 h-9 px-3 rounded-lg border border-slate-200 text-xs font-mono"
                      />
                      <button
                        type="button"
                        disabled={working}
                        onClick={() => void handleRegisterManualDropeaId(activeOrder)}
                        className="px-3.5 h-9 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold cursor-pointer"
                      >
                        Registrar ID
                      </button>
                    </div>
                    <input
                      value={manualNotesInput}
                      onChange={(e) => setManualNotesInput(e.target.value)}
                      placeholder="Notas opcionales de contingencia manual..."
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 text-xs"
                    />
                  </div>
                </div>
              </div>

              {activeOrder.history && activeOrder.history.length > 0 && (
                <div className="p-4 rounded-xl border border-slate-200 space-y-2">
                  <h4 className="text-xs font-bold text-[#0B1B3A]">Historial de movimientos</h4>
                  <div className="space-y-2 max-h-44 overflow-y-auto text-xs">
                    {activeOrder.history.map((h, i) => (
                      <div key={i} className="border-b border-slate-100 pb-1.5 last:border-none">
                        <span className="font-mono text-slate-400 mr-2">
                          {new Date(h.timestamp).toLocaleString('es-ES')}
                        </span>
                        <span className="font-semibold text-[#0B1B3A] mr-1">{h.actor}:</span>
                        <span className="text-slate-600">{h.note}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
