'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Package,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import { formatEurDirect } from '@/lib/currency';
import { seedOfficialCategoriesAndSettings } from '@/lib/store-service';
import type {
  CustomerRecord,
  OrderRecord,
  PaymentRecord,
  ProductRecord,
} from '@/lib/types';

function toDateObj(ts: unknown): Date | null {
  if (!ts) return null;
  if (ts instanceof Date) return ts;
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'toDate' in ts &&
    typeof (ts as { toDate: () => Date }).toDate === 'function'
  ) {
    return (ts as { toDate: () => Date }).toDate();
  }
  if (typeof ts === 'string' || typeof ts === 'number') {
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function AdminDashboard({
  orders,
  products,
  customers,
  payments,
  hasFirestoreCategories,
  onReloadAll,
}: {
  orders: OrderRecord[];
  products: ProductRecord[];
  customers: CustomerRecord[];
  payments: PaymentRecord[];
  hasFirestoreCategories: boolean;
  onReloadAll: () => Promise<void>;
}) {
  const [dateRange, setDateRange] = useState<'all' | 'today' | '7d' | 'month'>('all');
  const [seeding, setSeeding] = useState(false);
  const [seedMsg, setSeedMsg] = useState('');

  const filteredOrders = useMemo(() => {
    const now = new Date();
    return orders.filter((o) => {
      if (dateRange === 'all') return true;
      const d = toDateObj(o.createdAt);
      if (!d) return true;
      if (dateRange === 'today') {
        return d.toDateString() === now.toDateString();
      }
      if (dateRange === '7d') {
        return now.getTime() - d.getTime() <= 7 * 24 * 60 * 60 * 1000;
      }
      if (dateRange === 'month') {
        return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
      }
      return true;
    });
  }, [orders, dateRange]);

  const metrics = useMemo(() => {
    const now = new Date();
    const totalSalesEur = filteredOrders
      .filter((o) => o.internalStatus !== 'cancelled')
      .reduce((acc, o) => acc + Number(o.totalEur || 0), 0);

    const todayOrders = orders.filter((o) => {
      const d = toDateObj(o.createdAt);
      return d && d.toDateString() === now.toDateString();
    }).length;

    const monthOrders = orders.filter((o) => {
      const d = toDateObj(o.createdAt);
      return d && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }).length;

    const pendingOrders = filteredOrders.filter(
      (o) => o.internalStatus === 'new' || o.internalStatus === 'pending_confirmation',
    ).length;

    const dropeaErrorOrders = filteredOrders.filter(
      (o) =>
        o.dropeaStatus === 'error' ||
        o.dropeaStatus === 'inconclusive' ||
        o.dropeaStatus === 'requires_manual',
    ).length;

    const confirmedPayments = payments.filter((p) => p.status === 'paid_verified').length;
    const pendingPayments = payments.filter((p) => p.status === 'pending').length;

    const publishedProducts = products.filter((p) => p.status === 'published').length;
    const draftProducts = products.filter((p) => p.status === 'draft').length;

    const topProducts = [...products]
      .filter((p) => (p.salesCount || 0) > 0)
      .sort((a, b) => (b.salesCount || 0) - (a.salesCount || 0))
      .slice(0, 5);

    return {
      totalSalesEur,
      todayOrders,
      monthOrders,
      pendingOrders,
      dropeaErrorOrders,
      confirmedPayments,
      pendingPayments,
      publishedProducts,
      draftProducts,
      topProducts,
    };
  }, [filteredOrders, orders, payments, products]);

  const handleSeedCategories = async () => {
    setSeeding(true);
    setSeedMsg('');
    try {
      const count = await seedOfficialCategoriesAndSettings();
      setSeedMsg(
        `Se han guardado las ${count} categorías oficiales de España y la configuración base en Firestore.`,
      );
      await onReloadAll();
    } catch (err) {
      setSeedMsg(err instanceof Error ? err.message : 'Error al inicializar categorías.');
    } finally {
      setSeeding(false);
    }
  };

  const handleExportSummaryCsv = () => {
    const header = [
      'NumeroPedido',
      'Cliente',
      'Email',
      'Telefono',
      'ProvinciaES',
      'TotalEUR',
      'MetodoPago',
      'EstadoPago',
      'EstadoInterno',
      'EstadoDropea',
    ].join(',');
    const rows = filteredOrders.map((o) =>
      [
        `"${o.orderNumber}"`,
        `"${o.customerSnapshot.fullName.replace(/"/g, '""')}"`,
        `"${o.customerSnapshot.email}"`,
        `"${o.customerSnapshot.phone}"`,
        `"${o.customerSnapshot.state}"`,
        o.totalEur,
        o.paymentMethod,
        o.paymentStatus,
        o.internalStatus,
        o.dropeaStatus,
      ].join(','),
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `resumen_pedidos_es_${dateRange}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-[#0B1B3A]">Resumen operativo (España)</h2>
          <p className="text-sm text-slate-500">
            Métricas reales en euros (€) directamente desde Cloud Firestore, sin datos ficticios.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar métricas por fecha"
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as 'all' | 'today' | '7d' | 'month')}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#0B1B3A]"
          >
            <option value="all">Todo el historial</option>
            <option value="today">Hoy</option>
            <option value="7d">Últimos 7 días</option>
            <option value="month">Este mes</option>
          </select>

          <button
            type="button"
            onClick={handleExportSummaryCsv}
            className="h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B1B3A] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar CSV
          </button>

          <button
            type="button"
            onClick={() => void onReloadAll()}
            className="h-9 px-3.5 rounded-lg bg-[#0B1B3A] hover:bg-[#132954] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Actualizar
          </button>
        </div>
      </div>

      {!hasFirestoreCategories && (
        <div className="bg-blue-50 border border-blue-200 rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[#0B1B3A] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#0077FF]" />
              Inicialización de categorías de España recomendada
            </h3>
            <p className="text-xs text-slate-600">
              Guarda las 9 categorías oficiales de Todo En Uno Market y la configuración base en EUR
              (€) dentro de Firestore para empezar a publicar productos.
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={handleSeedCategories}
            className="px-4 py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            {seeding ? 'Inicializando...' : 'Inicializar categorías en Firestore'}
          </button>
        </div>
      )}

      {seedMsg && (
        <div className="p-3.5 rounded-xl bg-green-50 border border-green-200 text-green-800 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {seedMsg}
        </div>
      )}

      {/* KPIs reales */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>Ventas totales (EUR)</span>
            <TrendingUp className="w-4 h-4 text-green-600" />
          </div>
          <p className="text-2xl font-extrabold text-[#0B1B3A] font-mono tabular-nums">
            {formatEurDirect(metrics.totalSalesEur)}
          </p>
          <p className="text-xs text-slate-500">
            Hoy: {metrics.todayOrders} pedidos · Mes: {metrics.monthOrders} pedidos
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>Pedidos pendientes</span>
            <Clock className="w-4 h-4 text-[#FF6B00]" />
          </div>
          <p className="text-2xl font-extrabold text-[#0B1B3A] font-mono tabular-nums">
            {metrics.pendingOrders}
          </p>
          <p className="text-xs text-slate-500">
            Incidencias / manual Dropea:{' '}
            <strong className={metrics.dropeaErrorOrders > 0 ? 'text-rose-600' : ''}>
              {metrics.dropeaErrorOrders}
            </strong>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>Cobros (Cobrados / Pend.)</span>
            <ShoppingBag className="w-4 h-4 text-[#0077FF]" />
          </div>
          <p className="text-2xl font-extrabold text-[#0B1B3A] font-mono tabular-nums">
            {metrics.confirmedPayments} / {metrics.pendingPayments}
          </p>
          <p className="text-xs text-slate-500">
            Total operaciones contra reembolso: {payments.length}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>Catálogo y Clientes</span>
            <Users className="w-4 h-4 text-[#0B1B3A]" />
          </div>
          <p className="text-2xl font-extrabold text-[#0B1B3A] font-mono tabular-nums">
            {metrics.publishedProducts} pub. · {customers.length} cl.
          </p>
          <p className="text-xs text-slate-500">
            Borradores en edición: {metrics.draftProducts}
          </p>
        </div>
      </div>

      {metrics.dropeaErrorOrders > 0 && (
        <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 flex items-center gap-3 text-sm text-orange-900">
          <AlertTriangle className="w-5 h-5 text-[#FF6B00] shrink-0" />
          <span>
            Tienes <strong>{metrics.dropeaErrorOrders}</strong> pedido(s) que requieren revisión o
            gestión manual en Dropea. Revísalos en la sección <strong>Pedidos</strong> o{' '}
            <strong>Incidencias</strong>.
          </span>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <h3 className="text-base font-bold text-[#0B1B3A] mb-3 flex items-center gap-2">
          <Package className="w-4 h-4 text-[#0077FF]" />
          Productos más vendidos
        </h3>
        {metrics.topProducts.length === 0 ? (
          <p className="text-sm text-slate-500">
            Todavía no hay ventas contabilizadas en productos publicados.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 text-sm">
            {metrics.topProducts.map((p) => (
              <div key={p.id} className="py-2.5 flex items-center justify-between gap-4">
                <span className="font-semibold text-[#0B1B3A]">{p.name}</span>
                <span className="font-mono tabular-nums text-slate-600">
                  {p.salesCount || 0} ventas · {formatEurDirect(p.priceEur)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
