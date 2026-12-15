'use client';

import React, { useState } from 'react';
import { CheckCircle2, CreditCard, Download, Plus, Tag, Trash2, Users } from 'lucide-react';
import { PAYMENT_STATUS_LABELS } from '@/lib/constants';
import { formatEurDirect } from '@/lib/currency';
import {
  deletePromotionAdmin,
  recordAuditLog,
  savePromotionAdmin,
  updateOrderAdmin,
  updatePaymentAdmin,
} from '@/lib/store-service';
import type {
  CustomerRecord,
  OrderRecord,
  PaymentRecord,
  PromotionRecord,
} from '@/lib/types';

export function AdminCustomersPaymentsPromos({
  customers,
  payments,
  orders,
  promotions,
  initialSubTab = 'clientes',
  actorUid,
  actorEmail,
  onReload,
}: {
  customers: CustomerRecord[];
  payments: PaymentRecord[];
  orders: OrderRecord[];
  promotions: PromotionRecord[];
  initialSubTab?: 'clientes' | 'pagos' | 'promociones';
  getIdToken?: () => Promise<string | null>;
  actorUid: string;
  actorEmail: string;
  onReload: () => Promise<void>;
}) {
  const [subTab, setSubTab] = useState<'clientes' | 'pagos' | 'promociones'>(initialSubTab);
  const [statusMsg, setStatusMsg] = useState('');

  const [promoTitle, setPromoTitle] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed_eur'>('percentage');
  const [discountValue, setDiscountValue] = useState('10');
  const [minOrderEur, setMinOrderEur] = useState('0');

  const handleConfirmCodPayment = async (payment: PaymentRecord) => {
    setStatusMsg('');
    await updatePaymentAdmin(payment.id, {
      status: 'paid_verified',
      webhookVerified: false,
    });
    const matchedOrder = orders.find((o) => o.id === payment.orderId);
    if (matchedOrder) {
      await updateOrderAdmin({
        orderId: matchedOrder.id,
        paymentStatus: 'paid_verified',
        history: matchedOrder.history || [],
        note: `Cobro contra reembolso confirmado por ${actorEmail}.`,
        actorEmail,
      });
    }
    await recordAuditLog({
      actorUid,
      actorEmail,
      action: 'Confirmar cobro contra reembolso',
      targetCollection: 'payments',
      targetId: payment.id,
      details: `Pedido ${payment.orderNumber} marcado como cobrado en EUR`,
    });
    setStatusMsg(`Cobro del pedido ${payment.orderNumber} confirmado correctamente.`);
    await onReload();
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoTitle.trim() || !promoCode.trim()) return;
    await savePromotionAdmin(
      {
        id: `promo_${Date.now()}`,
        title: promoTitle.trim(),
        code: promoCode.trim().toUpperCase(),
        discountType,
        discountValue: Number(discountValue),
        minOrderEur: Number(minOrderEur || 0),
        active: true,
      },
      true,
    );
    setPromoTitle('');
    setPromoCode('');
    await onReload();
  };

  const exportCustomersCsv = () => {
    const header = 'UID,Nombre,Email,Telefono,Pais,Provincia,Localidad,CP,Direccion,Pedidos,TotalEUR';
    const rows = customers.map((c) =>
      [
        `"${c.uid}"`,
        `"${c.fullName.replace(/"/g, '""')}"`,
        `"${c.email}"`,
        `"${c.phone || ''}"`,
        `"${c.country}"`,
        `"${c.state || ''}"`,
        `"${c.city || ''}"`,
        `"${c.postalCode || ''}"`,
        `"${(c.address || '').replace(/"/g, '""')}"`,
        c.ordersCount || 0,
        c.totalSpentEur || 0,
      ].join(','),
    );
    const blob = new Blob([[header, ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clientes_es_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setSubTab('pagos')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${
            subTab === 'pagos'
              ? 'bg-[#0B1B3A] text-white'
              : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          <CreditCard className="w-4 h-4" />
          Cobros contra reembolso ({payments.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('clientes')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${
            subTab === 'clientes'
              ? 'bg-[#0B1B3A] text-white'
              : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          <Users className="w-4 h-4" />
          Clientes ({customers.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('promociones')}
          className={`px-4 py-2 rounded-lg text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${
            subTab === 'promociones'
              ? 'bg-[#0B1B3A] text-white'
              : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          <Tag className="w-4 h-4" />
          Promociones y cupones ({promotions.length})
        </button>
      </div>

      {statusMsg && (
        <div className="p-3.5 rounded-xl bg-green-50 border border-green-200 text-xs text-green-800">
          {statusMsg}
        </div>
      )}

      {subTab === 'pagos' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          {payments.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              Todavía no hay transacciones registradas.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-4">Pedido</th>
                    <th className="py-2 pr-4">Método</th>
                    <th className="py-2 pr-4">Importe EUR</th>
                    <th className="py-2 pr-4">Estado</th>
                    <th className="py-2 text-right">Confirmación</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3 pr-4 font-mono font-bold text-[#0B1B3A]">
                        {p.orderNumber}
                      </td>
                      <td className="py-3 pr-4 text-xs font-semibold">Pago contra reembolso</td>
                      <td className="py-3 pr-4 font-mono tabular-nums font-bold">
                        {formatEurDirect(p.amountEur)}
                      </td>
                      <td className="py-3 pr-4 text-xs font-semibold">
                        {PAYMENT_STATUS_LABELS[p.status] || p.status}
                      </td>
                      <td className="py-3 text-right">
                        {p.status === 'pending' ? (
                          <button
                            type="button"
                            onClick={() => void handleConfirmCodPayment(p)}
                            className="px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Confirmar cobro recibido
                          </button>
                        ) : (
                          <span className="text-xs text-green-700 font-semibold">Confirmado</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'clientes' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="text-base font-bold text-[#0B1B3A]">Clientes en España</h3>
            <button
              type="button"
              onClick={exportCustomersCsv}
              className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-[#0B1B3A] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar CSV
            </button>
          </div>

          {customers.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              Todavía no hay clientes con pedidos registrados.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-4">Nombre</th>
                    <th className="py-2 pr-4">Contacto</th>
                    <th className="py-2 pr-4">Provincia / CP</th>
                    <th className="py-2 pr-4">Pedidos</th>
                    <th className="py-2 text-right">Total comprado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {customers.map((c) => (
                    <tr key={c.uid}>
                      <td className="py-3 pr-4 font-semibold text-[#0B1B3A]">{c.fullName}</td>
                      <td className="py-3 pr-4 text-xs text-slate-600">
                        {c.email}
                        {c.phone ? ` · ${c.phone}` : ''}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-600">
                        {c.city}, {c.state} ({c.postalCode})
                      </td>
                      <td className="py-3 pr-4 font-mono tabular-nums">{c.ordersCount || 0}</td>
                      <td className="py-3 text-right font-mono tabular-nums font-bold">
                        {formatEurDirect(c.totalSpentEur || 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'promociones' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreatePromo}
            className="bg-white border border-slate-200 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
          >
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nombre de campaña
              </label>
              <input
                required
                value={promoTitle}
                onChange={(e) => setPromoTitle(e.target.value)}
                placeholder="Ej. Bienvenida España"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Código</label>
              <input
                required
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                placeholder="ESPANA10"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm font-mono uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tipo / Valor
              </label>
              <div className="flex gap-1.5">
                <select
                  value={discountType}
                  onChange={(e) =>
                    setDiscountType(e.target.value as 'percentage' | 'fixed_eur')
                  }
                  className="h-10 px-2 rounded-lg border border-slate-200 text-xs bg-white"
                >
                  <option value="percentage">%</option>
                  <option value="fixed_eur">EUR</option>
                </select>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-200 text-sm font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mín. EUR (€)
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.01"
                  value={minOrderEur}
                  onChange={(e) => setMinOrderEur(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-200 text-sm font-mono"
                />
                <button
                  type="submit"
                  className="h-10 px-4 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Crear
                </button>
              </div>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            {promotions.length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-6">
                No hay códigos promocionales creados.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {promotions.map((pr) => (
                  <div key={pr.id} className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-bold text-[#0B1B3A]">
                        {pr.title}{' '}
                        <span className="font-mono text-xs text-[#FF6B00] ml-1.5">{pr.code}</span>
                      </p>
                      <p className="text-xs text-slate-500">
                        Descuento:{' '}
                        {pr.discountType === 'percentage'
                          ? `${pr.discountValue}%`
                          : formatEurDirect(pr.discountValue)}{' '}
                        · Compra mínima: {formatEurDirect(pr.minOrderEur || 0)} ·{' '}
                        {pr.active ? 'Activo' : 'Inactivo'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await savePromotionAdmin({ ...pr, active: !pr.active }, false);
                          await onReload();
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer"
                      >
                        {pr.active ? 'Pausar' : 'Activar'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deletePromotionAdmin(pr.id);
                          await onReload();
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
