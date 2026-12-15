'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Monitor, Smartphone, Tablet } from 'lucide-react';
import { StorefrontHome } from '@/components/StorefrontHome';
import { ProductDetailView } from '@/components/ProductDetailView';
import { ProductCard } from '@/components/ProductCard';
import { CategoryVisual } from '@/components/CategoryVisual';
import {
  fetchProductAdminMeta,
  fetchStoreSettingsDraft,
  publishStoreSettings,
  saveProductAndMeta,
} from '@/lib/store-service';
import type { CategoryRecord, ProductRecord, StoreSettings } from '@/lib/types';

export function AdminLivePreview({
  publishedSettings,
  categories,
  allProducts,
  initialProduct,
  onPublishedAll,
}: {
  publishedSettings: StoreSettings;
  categories: CategoryRecord[];
  allProducts: ProductRecord[];
  initialProduct?: ProductRecord | null;
  onPublishedAll: () => Promise<void>;
}) {
  const [mode, setMode] = useState<'editing' | 'published'>('editing');
  const [view, setView] = useState<'homepage' | 'categorias' | 'producto' | 'promociones'>(
    initialProduct ? 'producto' : 'homepage',
  );
  const [device, setDevice] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');

  const [draftSettings, setDraftSettings] = useState<StoreSettings | null>(null);
  const [hasSettingsEdits, setHasSettingsEdits] = useState(false);
  const [draftProductsMap, setDraftProductsMap] = useState<Record<string, ProductRecord>>({});
  const [selectedProdId, setSelectedProdId] = useState<string>(
    initialProduct?.id || allProducts[0]?.id || '',
  );
  const [publishing, setPublishing] = useState(false);
  const [pubMsg, setPubMsg] = useState('');

  useEffect(() => {
    fetchStoreSettingsDraft()
      .then((res) => {
        setDraftSettings(res.draft);
        setHasSettingsEdits(res.hasUnpublishedEdits);
      })
      .catch(() => {});

    // Load unpublished product drafts strictly for authorized admin preview
    Promise.all(
      allProducts.slice(0, 30).map(async (p) => {
        const meta = await fetchProductAdminMeta(p.id).catch(() => null);
        if (meta?.hasUnpublishedEdits && meta.draftPayload && !meta.draftPayload._syncMetaOnly) {
          return [p.id, { ...p, ...meta.draftPayload, id: p.id } as ProductRecord] as const;
        }
        return null;
      }),
    ).then((entries) => {
      const map: Record<string, ProductRecord> = {};
      entries.forEach((e) => {
        if (e) map[e[0]] = e[1];
      });
      setDraftProductsMap(map);
    });
  }, [allProducts]);

  const effectiveSettings =
    mode === 'editing' && draftSettings ? draftSettings : publishedSettings;

  const effectiveProducts = useMemo(() => {
    if (mode === 'published') {
      return allProducts.filter((p) => p.status === 'published');
    }
    return allProducts.map((p) => draftProductsMap[p.id] || p);
  }, [mode, allProducts, draftProductsMap]);

  const selectedProduct = useMemo(() => {
    if (initialProduct && mode === 'editing') return initialProduct;
    return (
      effectiveProducts.find((p) => p.id === selectedProdId) ||
      effectiveProducts[0] ||
      null
    );
  }, [initialProduct, mode, effectiveProducts, selectedProdId]);

  const handlePublishDrafts = async () => {
    setPublishing(true);
    setPubMsg('');
    try {
      if (hasSettingsEdits && draftSettings) {
        await publishStoreSettings(draftSettings);
      }
      for (const [pid, draftProd] of Object.entries(draftProductsMap)) {
        const meta = await fetchProductAdminMeta(pid).catch(() => null);
        await saveProductAndMeta({
          product: draftProd,
          meta: {
            productId: pid,
            supplierPriceEur: meta?.supplierPriceEur ?? meta?.supplierPriceMxn ?? null,
            dropeaSourceUrl: meta?.dropeaSourceUrl,
            dropeaLogisticsNote: meta?.dropeaLogisticsNote,
            hasUnpublishedEdits: false,
          },
          isNew: false,
          publishLive: true,
        });
      }
      setPubMsg('Todos los cambios pendientes han sido publicados en la tienda.');
      await onPublishedAll();
    } finally {
      setPublishing(false);
    }
  };

  const frameWidthClass =
    device === 'mobile'
      ? 'max-w-[390px] mx-auto border-x-8 border-y-[16px] border-[#0B1B3A] rounded-[2rem]'
      : device === 'tablet'
        ? 'max-w-[768px] mx-auto border-8 border-[#0B1B3A] rounded-2xl'
        : 'w-full border border-slate-200 rounded-2xl';

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setMode('editing')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer ${
                mode === 'editing' ? 'bg-white text-[#0B1B3A] shadow-xs' : 'text-slate-600'
              }`}
            >
              B. Versión en edición
            </button>
            <button
              type="button"
              onClick={() => setMode('published')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer ${
                mode === 'published' ? 'bg-white text-[#0B1B3A] shadow-xs' : 'text-slate-600'
              }`}
            >
              A. Versión publicada
            </button>
          </div>

          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            {(
              [
                ['homepage', 'Homepage'],
                ['categorias', 'Categorías'],
                ['producto', 'Producto'],
                ['promociones', 'Promociones'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setView(k)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  view === k ? 'bg-[#0B1B3A] text-white' : 'text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {view === 'producto' && effectiveProducts.length > 0 && (
            <select
              aria-label="Seleccionar producto a previsualizar"
              value={selectedProduct?.id || ''}
              onChange={(e) => setSelectedProdId(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs bg-white max-w-[220px]"
            >
              {effectiveProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.status})
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 p-1 bg-slate-50">
            <button
              type="button"
              title="Escritorio"
              onClick={() => setDevice('desktop')}
              className={`p-1.5 rounded cursor-pointer ${
                device === 'desktop' ? 'bg-white text-[#0077FF] shadow-xs' : 'text-slate-500'
              }`}
            >
              <Monitor className="w-4 h-4" />
            </button>
            <button
              type="button"
              title="Tablet"
              onClick={() => setDevice('tablet')}
              className={`p-1.5 rounded cursor-pointer ${
                device === 'tablet' ? 'bg-white text-[#0077FF] shadow-xs' : 'text-slate-500'
              }`}
            >
              <Tablet className="w-4 h-4" />
            </button>
            <button
              type="button"
              title="Móvil"
              onClick={() => setDevice('mobile')}
              className={`p-1.5 rounded cursor-pointer ${
                device === 'mobile' ? 'bg-white text-[#0077FF] shadow-xs' : 'text-slate-500'
              }`}
            >
              <Smartphone className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            disabled={publishing}
            onClick={() => void handlePublishDrafts()}
            className="px-4 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            {publishing ? 'Publicando...' : 'Publicar cambios'}
          </button>
        </div>
      </div>

      {pubMsg && (
        <div className="p-3 rounded-xl bg-green-50 border border-green-200 text-xs text-green-800">
          {pubMsg}
        </div>
      )}

      {/* Marco de previsualización */}
      <div className={`bg-slate-50 overflow-hidden shadow-lg transition-all ${frameWidthClass}`}>
        <div className="max-h-[75vh] overflow-y-auto">
          {view === 'homepage' && (
            <StorefrontHome
              settingsOverride={effectiveSettings}
              categoriesOverride={categories}
              productsOverride={effectiveProducts}
              previewBaseHref="/producto/"
            />
          )}

          {view === 'categorias' && (
            <div className="p-6 sm:p-10 space-y-6 bg-white">
              <h2 className="text-2xl font-extrabold text-[#0B1B3A]">
                Vista de categorías ({mode === 'editing' ? 'En edición' : 'Publicada'})
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-6">
                {categories.map((c) => (
                  <div key={c.id} className="flex flex-col items-center text-center gap-2">
                    <CategoryVisual category={c} />
                    <span className="text-sm font-bold text-[#0B1B3A]">{c.name}</span>
                    <span className="text-xs text-slate-500">
                      {c.active ? 'Activa' : 'Inactiva'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {view === 'producto' && (
            <div className="bg-slate-50">
              {selectedProduct ? (
                <ProductDetailView product={selectedProduct} isPreview />
              ) : (
                <p className="p-12 text-center text-sm text-slate-500">
                  No hay productos en el catálogo para previsualizar todavía.
                </p>
              )}
            </div>
          )}

          {view === 'promociones' && (
            <div className="p-6 sm:p-10 space-y-6 bg-slate-50">
              <h2 className="text-2xl font-extrabold text-[#0B1B3A]">Vista de ofertas</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {effectiveProducts
                  .filter((p) => {
                    const baseEur = p.priceEur ?? p.priceMxn ?? 0;
                    const promoEur = p.promoPriceEur ?? p.promoPriceMxn;
                    return (
                      p.isOffer ||
                      (typeof promoEur === 'number' && promoEur > 0 && promoEur < baseEur)
                    );
                  })
                  .map((p) => (
                    <ProductCard key={p.id} product={p} />
                  ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
