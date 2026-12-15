'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  MapPin,
  RefreshCw,
  Search,
  Truck,
} from 'lucide-react';
import { DROPEA_STATUS_LABELS, INTERNAL_ORDER_STATUS_LABELS } from '@/lib/constants';
import { formatEurDirect } from '@/lib/currency';
import { recordSyncLog, updateOrderAdmin } from '@/lib/store-service';
import type { DropeaSyncStatus, OrderRecord } from '@/lib/types';

export function AdminShipmentsSection({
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
  const [phaseFilter, setPhaseFilter] = useState<
    'all' | 'preparing' | 'in_transit' | 'delivered' | 'pending_tracking'
  >('all');
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  const metrics = useMemo(() => {
    const activeShipments = orders.filter((o) =>
      ['shipped', 'delivered'].includes(o.internalStatus) ||
      ['preparing', 'shipped_to_customer', 'delivered'].includes(o.dropeaStatus) ||
      Boolean(o.trackingNumber),
    );
    const inTransit = orders.filter(
      (o) => o.internalStatus === 'shipped' || o.dropeaStatus === 'shipped_to_customer',
    ).length;
    const delivered = orders.filter(
      (o) => o.internalStatus === 'delivered' || o.dropeaStatus === 'delivered',
    ).length;
    const withTracking = orders.filter((o) => Boolean(o.trackingNumber)).length;
    return {
      totalTracked: activeShipments.length,
      inTransit,
      delivered,
      withTracking,
    };
  }, [orders]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      const matchQ =
        !q ||
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerSnapshot.fullName.toLowerCase().includes(q) ||
        o.customerSnapshot.state.toLowerCase().includes(q) ||
        o.customerSnapshot.city.toLowerCase().includes(q) ||
        (o.trackingNumber || '').toLowerCase().includes(q) ||
        (o.externalDropeaId || '').toLowerCase().includes(q);
      if (!matchQ) return false;

      if (phaseFilter === 'preparing') {
        return o.internalStatus === 'preparing' || o.dropeaStatus === 'preparing';
      }
      if (phaseFilter === 'in_transit') {
        return o.internalStatus === 'shipped' || o.dropeaStatus === 'shipped_to_customer';
      }
      if (phaseFilter === 'delivered') {
        return o.internalStatus === 'delivered' || o.dropeaStatus === 'delivered';
      }
      if (phaseFilter === 'pending_tracking') {
        return o.internalStatus !== 'cancelled' && !o.trackingNumber;
      }
      return true;
    });
  }, [orders, search, phaseFilter]);

  const handleSyncTracking = async (order: OrderRecord) => {
    if (!order.externalDropeaId) return;
    setSyncingId(order.id);
    setMsg('');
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
          note: `Seguimiento actualizado desde Dropea: ${data.rawStatus}${
            data.trackingNumber ? ` · Tracking ${data.trackingNumber}` : ''
          }`,
          actorEmail,
        });
        await recordSyncLog({
          orderId: order.id,
          orderNumber: order.orderNumber,
          action: 'sync_shipment_tracking',
          status: data.dropeaStatus || order.dropeaStatus,
          externalId: order.externalDropeaId,
          message: data.trackingNumber
            ? `Tracking: ${data.trackingNumber}`
            : `Estado: ${data.rawStatus}`,
          actorUid,
        });
        setMsg(
          `Envío #${order.orderNumber} actualizado (${data.rawStatus}${
            data.trackingNumber ? ` · ${data.trackingNumber}` : ''
          }).`,
        );
        await onReload();
      } else {
        setMsg(data.message || 'No se pudo consultar el seguimiento en Dropea.');
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Error al consultar envío.');
    } finally {
      setSyncingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-extrabold text-[#0B1B3A] flex items-center gap-2">
          <Truck className="w-6 h-6 text-green-600" />
          Envíos y Entregas en España
        </h2>
        <p className="text-sm text-slate-500">
          Seguimiento real por provincia española, códigos de rastreo y conciliación de entregas
          contra reembolso (COD) conectadas con Dropea España.
        </p>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-[#0B1B3A] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-500 font-semibold">Pedidos totales</p>
          <p className="text-2xl font-extrabold text-[#0B1B3A] font-mono">{orders.length}</p>
          <p className="text-xs text-slate-500">{metrics.withTracking} con número de seguimiento</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-500 font-semibold">En tránsito (España)</p>
          <p className="text-2xl font-extrabold text-[#0077FF] font-mono">{metrics.inTransit}</p>
          <p className="text-xs text-slate-500">Enviados al cliente</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-500 font-semibold">Entregados</p>
          <p className="text-2xl font-extrabold text-green-700 font-mono">{metrics.delivered}</p>
          <p className="text-xs text-slate-500">Entregas completadas</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-500 font-semibold">Con tracking activo</p>
          <p className="text-2xl font-extrabold text-[#0B1B3A] font-mono">
            {metrics.withTracking}
          </p>
          <p className="text-xs text-slate-500">Sincronizado vía API/Webhook</p>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3 justify-between">
          <div className="relative max-w-md w-full">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar pedido, tracking, provincia o cliente..."
              className="w-full h-10 pl-9 pr-3.5 rounded-lg border border-slate-200 text-sm"
            />
          </div>
          <select
            aria-label="Filtrar envíos por fase"
            value={phaseFilter}
            onChange={(e) =>
              setPhaseFilter(
                e.target.value as
                  | 'all'
                  | 'preparing'
                  | 'in_transit'
                  | 'delivered'
                  | 'pending_tracking',
              )
            }
            className="h-10 px-3 rounded-lg border border-slate-200 text-sm bg-white"
          >
            <option value="all">Todos los envíos ({orders.length})</option>
            <option value="preparing">En preparación</option>
            <option value="in_transit">En reparto / enviados</option>
            <option value="delivered">Entregados</option>
            <option value="pending_tracking">Sin número de seguimiento</option>
          </select>
        </div>

        {filtered.length === 0 ? (
          <p className="text-sm text-slate-500 py-8 text-center">
            No hay envíos registrados con esos filtros.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 pr-4">Pedido</th>
                  <th className="py-2.5 pr-4">Destino España</th>
                  <th className="py-2.5 pr-4">Importe COD</th>
                  <th className="py-2.5 pr-4">Estado entrega</th>
                  <th className="py-2.5 pr-4">Tracking / Dropea</th>
                  <th className="py-2.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-4">
                      <span className="font-mono font-bold text-[#0B1B3A] block">
                        {o.orderNumber}
                      </span>
                      <span className="text-xs text-slate-500">{o.customerSnapshot.fullName}</span>
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1 font-semibold text-[#0B1B3A]">
                        <MapPin className="w-3 h-3 text-[#FF6B00]" />
                        {o.customerSnapshot.city}, {o.customerSnapshot.state}
                      </span>
                      <span className="block text-[11px] text-slate-500">
                        CP {o.customerSnapshot.postalCode}
                      </span>
                    </td>
                    <td className="py-3 pr-4 font-mono font-bold text-[#0B1B3A]">
                      {formatEurDirect(o.totalEur)}
                    </td>
                    <td className="py-3 pr-4 text-xs">
                      <span className="font-semibold block text-[#0B1B3A]">
                        {INTERNAL_ORDER_STATUS_LABELS[o.internalStatus]}
                      </span>
                      <span className="text-slate-500">{DROPEA_STATUS_LABELS[o.dropeaStatus]}</span>
                    </td>
                    <td className="py-3 pr-4 text-xs">
                      {o.trackingNumber ? (
                        <div className="space-y-0.5">
                          <span className="font-mono font-semibold text-[#0B1B3A] block">
                            {o.trackingNumber}
                          </span>
                          {o.trackingUrl && (
                            <a
                              href={o.trackingUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[#0077FF] hover:underline"
                            >
                              Seguir envío <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">Sin código asignado</span>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      {o.externalDropeaId ? (
                        <button
                          type="button"
                          disabled={syncingId === o.id}
                          onClick={() => void handleSyncTracking(o)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B1B3A] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${syncingId === o.id ? 'animate-spin' : ''}`}
                          />
                          Actualizar tracking
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">Pendiente ID Dropea</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
