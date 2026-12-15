'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Package,
  RefreshCw,
  Search,
  Warehouse,
} from 'lucide-react';
import { PRODUCT_STATUS_LABELS } from '@/lib/constants';
import { formatEurDirect } from '@/lib/currency';
import { applyDropeaProductSyncToFirestore, recordAuditLog } from '@/lib/store-service';
import type { ProductRecord, ProductVariant } from '@/lib/types';

export function AdminInventorySection({
  products,
  dropeaStoreId,
  getIdToken,
  actorUid,
  actorEmail,
  onReload,
  onNavigateTab,
}: {
  products: ProductRecord[];
  dropeaStoreId?: number | null;
  getIdToken: () => Promise<string | null>;
  actorUid: string;
  actorEmail: string;
  onReload: () => Promise<void>;
  onNavigateTab: (tab: 'productos' | 'importador') => void;
}) {
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out' | 'unconfirmed'>('all');
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');

  const summary = useMemo(() => {
    let totalUnits = 0;
    let outOfStock = 0;
    let lowStock = 0;
    let unconfirmed = 0;

    for (const p of products) {
      if (typeof p.stock === 'number') {
        totalUnits += Math.max(0, p.stock);
        if (p.stock <= 0) outOfStock += 1;
        else if (p.stock <= 5) lowStock += 1;
      } else {
        unconfirmed += 1;
      }
    }

    return {
      totalProducts: products.length,
      totalUnits,
      outOfStock,
      lowStock,
      unconfirmed,
    };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.dropeaId || '').toLowerCase().includes(q);
      if (!matchQuery) return false;

      if (stockFilter === 'out') return typeof p.stock === 'number' && p.stock <= 0;
      if (stockFilter === 'low') return typeof p.stock === 'number' && p.stock > 0 && p.stock <= 5;
      if (stockFilter === 'unconfirmed') return typeof p.stock !== 'number';
      return true;
    });
  }, [products, search, stockFilter]);

  const dropeaLinked = useMemo(
    () => products.filter((p) => Boolean(p.dropeaId?.trim())),
    [products],
  );

  const handleSyncInventory = async () => {
    if (dropeaLinked.length === 0) {
      setSyncMessage('No hay productos vinculados a Dropea para consultar stock en vivo.');
      return;
    }
    setSyncing(true);
    setSyncMessage('');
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
          action: 'sync-products',
          dropeaIds: dropeaLinked.map((p) => String(p.dropeaId).trim()),
        }),
      });
      const data = await res.json();
      const syncedAt = String(data.syncedAt || new Date().toISOString());
      if (!data.ok) {
        setSyncMessage(data.message || 'No se pudo sincronizar inventario desde Dropea.');
        return;
      }

      const remoteMap = new Map<
        string,
        {
          dropeaId: string;
          stock: number | null;
          supplierPriceEur: number | null;
          recommendedSalePriceEur: number | null;
          logisticsNote?: string;
          variants: Array<{
            id: string;
            dropeaVariantId: number | null;
            name: string;
            sku: string;
            stock?: number;
            supplierPriceEur?: number;
            recommendedSalePriceEur?: number;
            imageUrl?: string;
            options?: Record<string, string>;
            weight?: number;
            ean?: string;
          }>;
        }
      >();
      for (const rp of data.products || []) {
        remoteMap.set(String(rp.dropeaId), rp);
      }

      let changed = 0;
      for (const p of dropeaLinked) {
        const remote = remoteMap.get(String(p.dropeaId).trim());
        if (!remote) continue;
        const mappedVars: ProductVariant[] = (remote.variants || []).map((rv) => ({
          id: rv.id,
          dropeaVariantId: rv.dropeaVariantId,
          name: rv.name,
          sku: rv.sku,
          stock: rv.stock,
          supplierPriceEur: rv.supplierPriceEur,
          recommendedSalePriceEur: rv.recommendedSalePriceEur,
          imageUrl: rv.imageUrl,
          options: rv.options,
          weight: rv.weight,
          ean: rv.ean,
        }));
        const resSync = await applyDropeaProductSyncToFirestore({
          product: p,
          remoteStock: remote.stock,
          remoteSupplierPriceEur: remote.supplierPriceEur,
          remoteRecommendedSalePriceEur: remote.recommendedSalePriceEur,
          remoteVariants: mappedVars,
          remoteLogisticsNote: remote.logisticsNote,
          dropeaStoreId: dropeaStoreId ?? null,
          syncedAt,
        });
        if (resSync.changesDetected) changed += 1;
      }

      await recordAuditLog({
        actorUid,
        actorEmail,
        action: 'Sincronizar inventario con Dropea',
        targetCollection: 'products',
        targetId: 'inventory',
        details: `${dropeaLinked.length} producto(s) comprobados, ${changed} actualizado(s) sin modificar PVP.`,
      });

      setSyncMessage(
        `Inventario actualizado (${new Date(syncedAt).toLocaleString('es-ES')}): ${changed} producto(s) con cambios de stock o coste (PVP conservado).`,
      );
      await onReload();
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'Error al sincronizar inventario.');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-[#0B1B3A] flex items-center gap-2">
            <Warehouse className="w-6 h-6 text-[#0077FF]" />
            Control de Inventario (España)
          </h2>
          <p className="text-sm text-slate-500">
            Existencias reales por producto y variante almacenadas en Firestore y sincronizables con
            Dropea sin sobrescribir tus precios de venta.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 self-start">
          <button
            type="button"
            disabled={syncing || dropeaLinked.length === 0}
            onClick={() => void handleSyncInventory()}
            className="px-4 py-2.5 rounded-lg bg-[#0B1B3A] hover:bg-[#132954] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
            Sincronizar stock Dropea ({dropeaLinked.length})
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('productos')}
            className="px-4 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B1B3A] cursor-pointer"
          >
            Editar catálogo
          </button>
        </div>
      </div>

      {syncMessage && (
        <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-[#0B1B3A] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#0077FF] shrink-0" />
          <span>{syncMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-500 font-semibold">Referencias en catálogo</p>
          <p className="text-2xl font-extrabold text-[#0B1B3A] font-mono">
            {summary.totalProducts}
          </p>
          <p className="text-xs text-slate-500">{summary.totalUnits} uds totales confirmadas</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-500 font-semibold">Stock bajo (1–5 uds)</p>
          <p className="text-2xl font-extrabold text-[#FF6B00] font-mono">{summary.lowStock}</p>
          <p className="text-xs text-slate-500">Vigilar reposición</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-500 font-semibold">Sin existencias (0 uds)</p>
          <p className="text-2xl font-extrabold text-rose-600 font-mono">{summary.outOfStock}</p>
          <p className="text-xs text-slate-500">Productos agotados</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs text-slate-500 font-semibold">Sin stock confirmado</p>
          <p className="text-2xl font-extrabold text-slate-700 font-mono">
            {summary.unconfirmed}
          </p>
          <p className="text-xs text-slate-500">Pendientes de validar</p>
        </div>
      </div>

      {(summary.outOfStock > 0 || summary.lowStock > 0) && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-[#FF6B00] shrink-0 mt-0.5" />
          <span>
            Hay <strong>{summary.outOfStock}</strong> producto(s) agotado(s) y{' '}
            <strong>{summary.lowStock}</strong> con stock bajo. Sincroniza con Dropea o ajusta su
            estado antes de lanzar campañas.
          </span>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3 justify-between">
          <div className="relative max-w-sm w-full">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar producto, SKU o ID Dropea..."
              className="w-full h-10 pl-9 pr-3.5 rounded-lg border border-slate-200 text-sm"
            />
          </div>
          <select
            aria-label="Filtrar inventario por stock"
            value={stockFilter}
            onChange={(e) =>
              setStockFilter(e.target.value as 'all' | 'low' | 'out' | 'unconfirmed')
            }
            className="h-10 px-3 rounded-lg border border-slate-200 text-sm bg-white"
          >
            <option value="all">Todo el inventario ({products.length})</option>
            <option value="low">Stock bajo (1–5 uds)</option>
            <option value="out">Agotados (0 uds)</option>
            <option value="unconfirmed">Stock sin confirmar</option>
          </select>
        </div>

        {filteredProducts.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <Package className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm text-slate-500">
              No hay productos que coincidan con los filtros seleccionados.
            </p>
            {products.length === 0 && (
              <button
                type="button"
                onClick={() => onNavigateTab('importador')}
                className="text-xs font-bold text-[#0077FF] hover:underline cursor-pointer"
              >
                Importar productos desde Dropea España →
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 pr-4">Producto</th>
                  <th className="py-2.5 pr-4">SKU / Dropea ID</th>
                  <th className="py-2.5 pr-4">Estado</th>
                  <th className="py-2.5 pr-4">PVP EUR</th>
                  <th className="py-2.5 pr-4">Stock principal</th>
                  <th className="py-2.5">Desglose variantes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.map((p) => {
                  const stockVal = p.stock;
                  const stockBadgeClass =
                    typeof stockVal !== 'number'
                      ? 'bg-slate-100 text-slate-600'
                      : stockVal <= 0
                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                        : stockVal <= 5
                          ? 'bg-amber-50 text-amber-800 border border-amber-200'
                          : 'bg-green-50 text-green-700 border border-green-200';
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4 font-semibold text-[#0B1B3A] max-w-xs truncate">
                        {p.name}
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs text-slate-600">
                        {p.sku}
                        {p.dropeaId ? ` · D:${p.dropeaId}` : ''}
                      </td>
                      <td className="py-3 pr-4 text-xs">{PRODUCT_STATUS_LABELS[p.status]}</td>
                      <td className="py-3 pr-4 font-mono font-semibold">
                        {formatEurDirect(p.promoPriceEur || p.priceEur)}
                      </td>
                      <td className="py-3 pr-4">
                        <span
                          className={`inline-flex px-2.5 py-1 rounded-lg font-mono text-xs font-bold ${stockBadgeClass}`}
                        >
                          {typeof stockVal === 'number' ? `${stockVal} uds` : 'N/D'}
                        </span>
                      </td>
                      <td className="py-3 text-xs text-slate-600">
                        {(p.variants || []).length === 0 ? (
                          <span className="text-slate-400">Producto simple</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {(p.variants || []).slice(0, 4).map((v) => (
                              <span
                                key={v.id}
                                className="px-2 py-0.5 rounded bg-slate-100 font-mono text-[11px]"
                              >
                                {v.name}: {typeof v.stock === 'number' ? `${v.stock}` : 'N/D'}
                              </span>
                            ))}
                            {(p.variants || []).length > 4 && (
                              <span className="text-[11px] text-slate-500">
                                +{(p.variants || []).length - 4} más
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
