'use client';

import React, { useMemo } from 'react';
import { BarChart3, MapPin, Package, ShoppingBag, TrendingUp } from 'lucide-react';
import { INTERNAL_ORDER_STATUS_LABELS } from '@/lib/constants';
import { formatEurDirect } from '@/lib/currency';
import type { CustomerRecord, OrderRecord, PaymentRecord, ProductRecord } from '@/lib/types';

export function AdminAnalyticsSection({
  orders,
  products,
  customers,
  payments,
}: {
  orders: OrderRecord[];
  products: ProductRecord[];
  customers: CustomerRecord[];
  payments: PaymentRecord[];
}) {
  const analytics = useMemo(() => {
    const validOrders = orders.filter((o) => o.internalStatus !== 'cancelled');
    const grossRevenueEur = validOrders.reduce((acc, o) => acc + Number(o.totalEur || 0), 0);
    const avgOrderValueEur = validOrders.length > 0 ? grossRevenueEur / validOrders.length : 0;

    const collectedEur = payments
      .filter((p) => p.status === 'paid_verified')
      .reduce((acc, p) => acc + Number(p.amountEur || 0), 0);

    const statusBreakdown: Record<string, number> = {};
    const provinceMap: Record<string, { orders: number; totalEur: number }> = {};

    for (const o of orders) {
      statusBreakdown[o.internalStatus] = (statusBreakdown[o.internalStatus] || 0) + 1;
      if (o.internalStatus !== 'cancelled') {
        const prov = o.customerSnapshot.state?.trim() || 'Sin especificar';
        if (!provinceMap[prov]) provinceMap[prov] = { orders: 0, totalEur: 0 };
        provinceMap[prov].orders += 1;
        provinceMap[prov].totalEur += Number(o.totalEur || 0);
      }
    }

    const topProvinces = Object.entries(provinceMap)
      .sort((a, b) => b[1].totalEur - a[1].totalEur)
      .slice(0, 8);

    const productSales = [...products]
      .filter((p) => (p.salesCount || 0) > 0)
      .sort((a, b) => (b.salesCount || 0) - (a.salesCount || 0))
      .slice(0, 8);

    return {
      grossRevenueEur,
      avgOrderValueEur,
      collectedEur,
      validOrdersCount: validOrders.length,
      cancelledCount: orders.length - validOrders.length,
      statusBreakdown,
      topProvinces,
      productSales,
    };
  }, [orders, products, payments]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-extrabold text-[#0B1B3A] flex items-center gap-2">
          <BarChart3 className="w-6 h-6 text-[#0077FF]" />
          Estadísticas Reales de Tienda (España · EUR)
        </h2>
        <p className="text-sm text-slate-500">
          Indicadores calculados íntegramente a partir de los pedidos, cobros, clientes y productos
          almacenados en Firestore.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-500 font-semibold flex items-center justify-between">
            <span>Facturación bruta (válidos)</span>
            <TrendingUp className="w-4 h-4 text-green-600" />
          </p>
          <p className="text-2xl font-extrabold text-[#0B1B3A] font-mono tabular-nums">
            {formatEurDirect(analytics.grossRevenueEur)}
          </p>
          <p className="text-xs text-slate-500">
            {analytics.validOrdersCount} pedidos activos · {analytics.cancelledCount} cancelados
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-500 font-semibold flex items-center justify-between">
            <span>Ticket medio (AOV)</span>
            <ShoppingBag className="w-4 h-4 text-[#0077FF]" />
          </p>
          <p className="text-2xl font-extrabold text-[#0B1B3A] font-mono tabular-nums">
            {formatEurDirect(analytics.avgOrderValueEur)}
          </p>
          <p className="text-xs text-slate-500">Base monetaria oficial en EUR (€)</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-500 font-semibold">Cobros COD verificados</p>
          <p className="text-2xl font-extrabold text-green-700 font-mono tabular-nums">
            {formatEurDirect(analytics.collectedEur)}
          </p>
          <p className="text-xs text-slate-500">Pagos confirmados al repartidor</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-500 font-semibold">Clientes recurrentes / base</p>
          <p className="text-2xl font-extrabold text-[#0B1B3A] font-mono tabular-nums">
            {customers.length}
          </p>
          <p className="text-xs text-slate-500">
            {customers.filter((c) => (c.ordersCount || 0) > 1).length} con más de 1 pedido
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
            <MapPin className="w-4 h-4 text-[#FF6B00]" />
            Provincias de España con mayor volumen
          </h3>
          {analytics.topProvinces.length === 0 ? (
            <p className="text-xs text-slate-500">
              Aún no hay pedidos reales registrados para mostrar distribución por provincia.
            </p>
          ) : (
            <div className="space-y-2.5 text-xs">
              {analytics.topProvinces.map(([province, stats]) => {
                const sharePct =
                  analytics.grossRevenueEur > 0
                    ? Math.round((stats.totalEur / analytics.grossRevenueEur) * 100)
                    : 0;
                return (
                  <div key={province} className="space-y-1">
                    <div className="flex justify-between font-semibold text-[#0B1B3A]">
                      <span>
                        {province} ({stats.orders} ped.)
                      </span>
                      <span className="font-mono">
                        {formatEurDirect(stats.totalEur)} ({sharePct}%)
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-[#0077FF] rounded-full"
                        style={{ width: `${Math.max(4, sharePct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
            <Package className="w-4 h-4 text-[#0077FF]" />
            Distribución de estados y top productos
          </h3>

          <div className="grid grid-cols-2 gap-2 text-xs">
            {Object.entries(INTERNAL_ORDER_STATUS_LABELS).map(([k, label]) => (
              <div
                key={k}
                className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between"
              >
                <span className="text-slate-600">{label}</span>
                <strong className="font-mono text-[#0B1B3A]">
                  {analytics.statusBreakdown[k] || 0}
                </strong>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <p className="text-xs font-bold text-slate-600">Top productos vendidos</p>
            {analytics.productSales.length === 0 ? (
              <p className="text-xs text-slate-500">Sin ventas contabilizadas todavía.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {analytics.productSales.map((p) => (
                  <div key={p.id} className="py-2 flex justify-between gap-2">
                    <span className="font-semibold text-[#0B1B3A] truncate">{p.name}</span>
                    <span className="font-mono text-slate-600 shrink-0">
                      {p.salesCount || 0} uds · {formatEurDirect(p.priceEur)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
