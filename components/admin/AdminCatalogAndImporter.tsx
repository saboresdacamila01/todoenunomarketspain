'use client';

import React, { useCallback, useMemo, useState } from 'react';
import Image from 'next/image';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Edit3,
  Eye,
  Filter,
  ImagePlus,
  Link2,
  Package,
  PackageSearch,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { PRODUCT_STATUS_LABELS } from '@/lib/constants';
import { formatEurDirect } from '@/lib/currency';
import {
  applyDropeaProductSyncToFirestore,
  deleteProductAdmin,
  fetchProductAdminMeta,
  recordAuditLog,
  saveProductAndMeta,
  slugifyText,
} from '@/lib/store-service';
import type {
  CategoryRecord,
  DropeaCategoryItem,
  ProductRecord,
  ProductStatus,
  ProductSyncMeta,
  ProductVariant,
} from '@/lib/types';

interface DropeaCatalogProduct {
  dropeaId: string;
  sku: string;
  name: string;
  description: string;
  dropeaCategoryId?: number | null;
  tags?: string[];
  supplierPriceEur: number | null;
  recommendedSalePriceEur: number | null;
  stock: number | null;
  images: string[];
  videos: string[];
  variants: Array<{
    id: string;
    dropeaVariantId: number | null;
    name: string;
    sku: string;
    priceEur?: number;
    supplierPriceEur?: number;
    recommendedSalePriceEur?: number;
    stock?: number;
    imageUrl?: string;
    options?: Record<string, string>;
    weight?: number;
    ean?: string;
  }>;
  warranty?: string;
  logisticsNote: string;
  logisticsDetails?: {
    outboundPriceEur?: number | null;
    refusedPriceEur?: number | null;
    extraUnitPriceEur?: number | null;
    extraUnitRefusedPriceEur?: number | null;
    manufacturerName?: string | null;
    manufacturerCountry?: string | null;
    manufacturerEmail?: string | null;
  };
  statusRaw?: string;
}

function isRenderableImageUrl(url: string): boolean {
  const clean = url.trim();
  return clean.startsWith('/') || clean.startsWith('https://');
}

export function AdminCatalogAndImporter({
  products,
  categories,
  dropeaStoreId,
  viewMode = 'all',
  getIdToken,
  actorUid,
  actorEmail,
  onReload,
  onOpenPreviewProduct,
  onSwitchMode,
}: {
  products: ProductRecord[];
  categories: CategoryRecord[];
  dropeaStoreId?: number | null;
  viewMode?: 'all' | 'productos' | 'importador';
  getIdToken: () => Promise<string | null>;
  actorUid: string;
  actorEmail: string;
  onReload: () => Promise<void>;
  onOpenPreviewProduct: (prod: ProductRecord) => void;
  onSwitchMode?: (mode: 'productos' | 'importador') => void;
}) {
  const [statusFilter, setStatusFilter] = useState<'all' | ProductStatus>('all');
  const [search, setSearch] = useState('');

  // Importer state
  const [dropeaUrl, setDropeaUrl] = useState('');
  const [resolving, setResolving] = useState(false);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [importerNote, setImporterNote] = useState('');
  const [dropeaSourceUrl, setDropeaSourceUrl] = useState('');
  const [dropeaLogisticsNote, setDropeaLogisticsNote] = useState('');
  const [dropeaCatalogOpen, setDropeaCatalogOpen] = useState(viewMode === 'importador');
  const [dropeaCatalogLoading, setDropeaCatalogLoading] = useState(false);
  const [dropeaCatalogSearch, setDropeaCatalogSearch] = useState('');
  const [dropeaCategories, setDropeaCategories] = useState<DropeaCategoryItem[]>([]);
  const [selectedDropeaCatId, setSelectedDropeaCatId] = useState<string>('');
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogTotalPages, setCatalogTotalPages] = useState(1);
  const [catalogTotalItems, setCatalogTotalItems] = useState(0);
  const [dropeaCatalogItems, setDropeaCatalogItems] = useState<DropeaCatalogProduct[]>([]);
  const [inspectedProduct, setInspectedProduct] = useState<DropeaCatalogProduct | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);

  // Sync state
  const [syncingProducts, setSyncingProducts] = useState(false);
  const [syncSummary, setSyncSummary] = useState('');

  // Editor state
  const [editing, setEditing] = useState<ProductRecord | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [supplierPrice, setSupplierPrice] = useState<string>('');
  const [recommendedPvpr, setRecommendedPvpr] = useState<string>('');
  const [availableDropeaPhotos, setAvailableDropeaPhotos] = useState<string[]>([]);
  const [currentSyncMeta, setCurrentSyncMeta] = useState<ProductSyncMeta | null>(null);
  const [imagesText, setImagesText] = useState('');
  const [videosText, setVideosText] = useState('');
  const [benefitsText, setBenefitsText] = useState('');
  const [variantsText, setVariantsText] = useState('');
  const [specsText, setSpecsText] = useState('');
  const [faqsText, setFaqsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const okStatus = statusFilter === 'all' || p.status === statusFilter;
      const okQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.dropeaId || '').toLowerCase().includes(q);
      return okStatus && okQuery;
    });
  }, [products, statusFilter, search]);

  const linkedDropeaProducts = useMemo(
    () => products.filter((p) => Boolean(p.dropeaId?.trim())),
    [products],
  );

  const selectedImages = useMemo(
    () =>
      imagesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
    [imagesText],
  );

  const discardedDropeaPhotos = useMemo(
    () => availableDropeaPhotos.filter((url) => !selectedImages.includes(url)),
    [availableDropeaPhotos, selectedImages],
  );

  const openEditor = useCallback(
    async (prod?: ProductRecord) => {
      setFeedback('');
      if (!prod) {
        const defaultCat = categories[0];
        const newId = `prod_${Date.now()}`;
        setIsNew(true);
        setEditing({
          id: newId,
          internalId: `INT-${Date.now().toString().slice(-6)}`,
          dropeaId: '',
          sku: '',
          name: '',
          slug: '',
          categoryId: defaultCat?.id || 'tecnologia-electronica',
          categoryName: defaultCat?.name || 'Tecnología y Electrónica',
          subcategory: '',
          description: '',
          priceEur: 29.95,
          promoPriceEur: null,
          images: [],
          videos: [],
          variants: [],
          benefits: [],
          specifications: [],
          faqs: [],
          stock: null,
          status: 'draft',
          featured: false,
          bestSeller: false,
          isNew: true,
          recommended: false,
          isOffer: false,
          shippingInfo: '',
          warranty: '',
          seoTitle: '',
          seoDescription: '',
          salesCount: 0,
        });
        setSupplierPrice('');
        setRecommendedPvpr('');
        setDropeaSourceUrl('');
        setDropeaLogisticsNote('');
        setAvailableDropeaPhotos([]);
        setCurrentSyncMeta(null);
        setImagesText('');
        setVideosText('');
        setBenefitsText('');
        setVariantsText('');
        setSpecsText('');
        setFaqsText('');
        return;
      }

      setIsNew(false);
      let targetProd = prod;
      const meta = await fetchProductAdminMeta(prod.id).catch(() => null);
      if (meta?.hasUnpublishedEdits && meta.draftPayload && !meta.draftPayload._syncMetaOnly) {
        targetProd = { ...prod, ...meta.draftPayload, id: prod.id } as ProductRecord;
      }

      setEditing(targetProd);
      const supVal = meta?.supplierPriceEur ?? meta?.supplierPriceMxn;
      setSupplierPrice(supVal !== null && supVal !== undefined ? String(supVal) : '');
      setRecommendedPvpr(
        meta?.recommendedSalePriceEur !== null && meta?.recommendedSalePriceEur !== undefined
          ? String(meta.recommendedSalePriceEur)
          : '',
      );
      setDropeaSourceUrl(meta?.dropeaSourceUrl || '');
      setDropeaLogisticsNote(meta?.dropeaLogisticsNote || '');
      setCurrentSyncMeta(meta?.syncMeta ?? meta?.draftPayload?.syncMeta ?? null);
      setAvailableDropeaPhotos(targetProd.images || []);
      setImagesText((targetProd.images || []).join('\n'));
      setVideosText((targetProd.videos || []).join('\n'));
      setBenefitsText((targetProd.benefits || []).join('\n'));
      setVariantsText(
        (targetProd.variants || [])
          .map(
            (v) =>
              `${v.name}|${v.sku || ''}|${v.priceEur ?? v.priceMxn ?? ''}|${v.dropeaVariantId ?? ''}`,
          )
          .join('\n'),
      );
      setSpecsText(
        (targetProd.specifications || []).map((s) => `${s.label}: ${s.value}`).join('\n'),
      );
      setFaqsText(
        (targetProd.faqs || []).map((f) => `${f.question} | ${f.answer}`).join('\n'),
      );
    },
    [categories],
  );

  const handleLoadDropeaCategories = useCallback(async () => {
    if (dropeaCategories.length > 0) return;
    try {
      const token = await getIdToken();
      if (!token) return;
      const res = await fetch('/api/dropea', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'list-categories' }),
      });
      const data = await res.json();
      if (data.ok && Array.isArray(data.categories)) {
        setDropeaCategories(data.categories as DropeaCategoryItem[]);
      }
    } catch {
      // non-blocking
    }
  }, [dropeaCategories.length, getIdToken]);

  const handleFetchDropeaCatalog = async (pageOverride?: number) => {
    const targetPage = pageOverride ?? catalogPage;
    setDropeaCatalogLoading(true);
    setDropeaCatalogOpen(true);
    setImporterNote('');
    void handleLoadDropeaCategories();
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
          action: 'list-products',
          search: dropeaCatalogSearch.trim(),
          category: selectedDropeaCatId,
          page: targetPage,
          limit: 12,
        }),
      });
      const data = await res.json();
      if (data.ok && Array.isArray(data.products)) {
        setDropeaCatalogItems(data.products as DropeaCatalogProduct[]);
        setCatalogPage(data.pagination?.page || targetPage);
        setCatalogTotalPages(data.pagination?.totalPages || 1);
        setCatalogTotalItems(data.pagination?.total || data.products.length);
        if (data.products.length === 0) {
          setImporterNote('No se encontraron productos en Dropea España para esa búsqueda.');
        }
      } else {
        setDropeaCatalogItems([]);
        setImporterNote(
          data.message ||
            'No se pudo consultar el catálogo de Dropea España (verifica API Key o estado de la cuenta).',
        );
      }
    } catch (err) {
      setImporterNote(err instanceof Error ? err.message : 'Error al consultar catálogo Dropea.');
    } finally {
      setDropeaCatalogLoading(false);
    }
  };

  const handleInspectDropeaProduct = async (dp: DropeaCatalogProduct) => {
    setInspectedProduct(dp);
    setInspectLoading(true);
    try {
      const token = await getIdToken();
      if (!token) return;
      const res = await fetch('/api/dropea', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'get-product-detail',
          dropeaId: dp.dropeaId,
        }),
      });
      const data = await res.json();
      if (data.ok && data.product) {
        setInspectedProduct(data.product as DropeaCatalogProduct);
      }
    } finally {
      setInspectLoading(false);
    }
  };

  const importDropeaProductAsDraft = async (
    dp: DropeaCatalogProduct,
    sourceUrlInput?: string,
  ) => {
    setImportingId(dp.dropeaId);
    setImporterNote('');
    try {
      // Fetch full official detail first (includes warranty_policy and complete variants)
      let fullProduct = dp;
      const token = await getIdToken();
      if (token && dp.dropeaId) {
        const detailRes = await fetch('/api/dropea', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action: 'get-product-detail', dropeaId: dp.dropeaId }),
        }).then((r) => (r.ok ? r.json() : null));
        if (detailRes?.ok && detailRes.product) {
          fullProduct = detailRes.product as DropeaCatalogProduct;
        }
      }

      const defaultCat = categories[0];
      const existingByDropea = products.find((p) => p.dropeaId === fullProduct.dropeaId);
      const productId = existingByDropea?.id || `prod_${Date.now()}`;
      const isNewImport = !existingByDropea;

      // Never invent retail price: use PVPR if provided, else supplier cost as draft floor, else 1 EUR
      const initialDraftPrice =
        fullProduct.recommendedSalePriceEur && fullProduct.recommendedSalePriceEur > 0
          ? fullProduct.recommendedSalePriceEur
          : fullProduct.supplierPriceEur && fullProduct.supplierPriceEur > 0
            ? fullProduct.supplierPriceEur
            : 1;

      const mappedVariants: ProductVariant[] = (fullProduct.variants || []).map((v) => ({
        id: v.id,
        dropeaVariantId: v.dropeaVariantId,
        name: v.name,
        sku: v.sku || undefined,
        priceEur: v.recommendedSalePriceEur ?? v.priceEur ?? initialDraftPrice,
        supplierPriceEur: v.supplierPriceEur,
        recommendedSalePriceEur: v.recommendedSalePriceEur,
        stock: v.stock,
        imageUrl: v.imageUrl,
        options: v.options,
        weight: v.weight,
        ean: v.ean,
      }));

      const nowIso = new Date().toISOString();
      const syncMeta: ProductSyncMeta = {
        dropeaStoreId: dropeaStoreId ?? null,
        lastSyncAt: nowIso,
        lastSyncStatus: 'synced',
        lastSyncError: null,
        lastSupplierPriceEur: fullProduct.supplierPriceEur,
        lastStock: fullProduct.stock,
      };

      const draftProduct: Omit<ProductRecord, 'createdAt' | 'updatedAt'> = {
        id: productId,
        internalId: existingByDropea?.internalId || `INT-${Date.now().toString().slice(-6)}`,
        dropeaId: fullProduct.dropeaId,
        sku: fullProduct.sku || fullProduct.dropeaId || `SKU-${Date.now()}`,
        name: fullProduct.name || `Producto Dropea ${fullProduct.dropeaId}`,
        slug: existingByDropea?.slug || slugifyText(fullProduct.name || fullProduct.sku || productId),
        categoryId: existingByDropea?.categoryId || defaultCat?.id || 'tecnologia-electronica',
        categoryName:
          existingByDropea?.categoryName || defaultCat?.name || 'Tecnología y Electrónica',
        subcategory: existingByDropea?.subcategory || '',
        description: fullProduct.description || '',
        priceEur: existingByDropea?.priceEur ?? initialDraftPrice,
        promoPriceEur: existingByDropea?.promoPriceEur ?? null,
        images: fullProduct.images || [],
        videos: fullProduct.videos || [],
        variants: mappedVariants,
        benefits: existingByDropea?.benefits || [],
        specifications: existingByDropea?.specifications || [],
        faqs: existingByDropea?.faqs || [],
        stock: fullProduct.stock ?? null,
        // STRICT RULE: Always save imported products as draft — never auto-publish
        status: 'draft',
        featured: existingByDropea?.featured ?? false,
        bestSeller: existingByDropea?.bestSeller ?? false,
        isNew: true,
        recommended: existingByDropea?.recommended ?? false,
        isOffer: existingByDropea?.isOffer ?? false,
        shippingInfo: existingByDropea?.shippingInfo || '',
        warranty: fullProduct.warranty || existingByDropea?.warranty || '',
        seoTitle: existingByDropea?.seoTitle || '',
        seoDescription: existingByDropea?.seoDescription || '',
        salesCount: existingByDropea?.salesCount ?? 0,
      };

      const srcUrl =
        sourceUrlInput || `https://v2.app.dropea.com/products/${fullProduct.dropeaId}`;

      await saveProductAndMeta({
        product: draftProduct,
        meta: {
          productId,
          supplierPriceEur: fullProduct.supplierPriceEur,
          recommendedSalePriceEur: fullProduct.recommendedSalePriceEur,
          dropeaSourceUrl: srcUrl,
          dropeaLogisticsNote: fullProduct.logisticsNote,
          hasUnpublishedEdits: true,
          syncMeta,
        },
        isNew: isNewImport,
        publishLive: false,
      });

      await recordAuditLog({
        actorUid,
        actorEmail,
        action: 'Importar producto desde Dropea como borrador',
        targetCollection: 'products',
        targetId: productId,
        details: `Dropea ID: ${fullProduct.dropeaId} · SKU: ${draftProduct.sku} · Guardado en borrador`,
      });

      setInspectedProduct(null);
      await onReload();
      await openEditor(draftProduct);
      setAvailableDropeaPhotos(fullProduct.images || []);
      setImporterNote(
        `Producto "${draftProduct.name}" importado desde Dropea y guardado en Firestore como BORRADOR. Elige categoría, ordena fotografías, fija tu PVP en EUR (€) y publica manualmente cuando esté listo.`,
      );
      setFeedback(
        'Producto guardado en Firestore como borrador. No será visible en la tienda hasta que pulses Publicar.',
      );
    } catch (err) {
      setImporterNote(
        err instanceof Error ? err.message : 'Error al guardar el producto importado en Firestore.',
      );
    } finally {
      setImportingId(null);
    }
  };

  const handleResolveDropeaLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dropeaUrl.trim()) return;
    setResolving(true);
    setImporterNote('');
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
          action: 'resolve-product',
          urlOrId: dropeaUrl.trim(),
        }),
      });
      const data = await res.json();

      if (data.ok && data.product) {
        await importDropeaProductAsDraft(data.product as DropeaCatalogProduct, dropeaUrl.trim());
      } else {
        await openEditor();
        setDropeaSourceUrl(dropeaUrl.trim());
        setEditing((prev) =>
          prev
            ? {
                ...prev,
                dropeaId: data.extractedId || '',
                sku: data.extractedId || '',
              }
            : prev,
        );
        setImporterNote(
          data.message ||
            'No se pudo resolver desde la API de Dropea. Puedes completar los datos manualmente sin inventar información.',
        );
      }
    } catch (err) {
      setImporterNote(err instanceof Error ? err.message : 'Error al consultar Dropea.');
    } finally {
      setResolving(false);
    }
  };

  const handleSyncLinkedProducts = async (targetProducts?: ProductRecord[]) => {
    const list = (targetProducts ?? linkedDropeaProducts).filter((p) => Boolean(p.dropeaId?.trim()));
    if (list.length === 0) {
      setSyncSummary('No hay productos enlazados con dropea_product_id para sincronizar.');
      return;
    }

    setSyncingProducts(true);
    setSyncSummary('');
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sesión expirada.');
      const dropeaIds = list.map((p) => String(p.dropeaId).trim());
      const res = await fetch('/api/dropea', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'sync-products',
          dropeaIds,
        }),
      });
      const data = await res.json();
      const syncedAt = String(data.syncedAt || new Date().toISOString());

      if (!data.ok) {
        for (const p of list) {
          await applyDropeaProductSyncToFirestore({
            product: p,
            remoteStock: p.stock ?? null,
            remoteSupplierPriceEur: null,
            remoteRecommendedSalePriceEur: null,
            remoteVariants: [],
            dropeaStoreId: dropeaStoreId ?? null,
            syncedAt,
            syncError: String(data.message || 'Error al sincronizar con Dropea'),
          }).catch(() => {});
        }
        setSyncSummary(
          `No se pudo sincronizar con Dropea: ${String(data.message || 'Sin autorización API')}.`,
        );
        return;
      }

      const remoteMap = new Map<string, DropeaCatalogProduct>();
      for (const rp of (data.products || []) as DropeaCatalogProduct[]) {
        remoteMap.set(String(rp.dropeaId), rp);
      }

      let updatedCount = 0;
      let unchangedCount = 0;
      let errorCount = 0;

      for (const p of list) {
        const dId = String(p.dropeaId).trim();
        const remote = remoteMap.get(dId);
        if (!remote) {
          errorCount += 1;
          await applyDropeaProductSyncToFirestore({
            product: p,
            remoteStock: p.stock ?? null,
            remoteSupplierPriceEur: null,
            remoteRecommendedSalePriceEur: null,
            remoteVariants: [],
            dropeaStoreId: dropeaStoreId ?? null,
            syncedAt,
            syncError: `Producto Dropea #${dId} no devuelto en la consulta de catálogo.`,
          }).catch(() => {});
          continue;
        }

        const remoteVariants: ProductVariant[] = (remote.variants || []).map((rv) => ({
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

        const applied = await applyDropeaProductSyncToFirestore({
          product: p,
          remoteStock: remote.stock,
          remoteSupplierPriceEur: remote.supplierPriceEur,
          remoteRecommendedSalePriceEur: remote.recommendedSalePriceEur,
          remoteVariants,
          remoteLogisticsNote: remote.logisticsNote,
          dropeaStoreId: dropeaStoreId ?? null,
          syncedAt,
        });

        if (applied.changesDetected) updatedCount += 1;
        else unchangedCount += 1;
      }

      await recordAuditLog({
        actorUid,
        actorEmail,
        action: 'Sincronizar stock y coste desde Dropea',
        targetCollection: 'products',
        targetId: list.length === 1 ? list[0].id : 'batch',
        details: `${updatedCount} con cambios aplicados (sin alterar PVP), ${unchangedCount} sin cambios, ${errorCount} incidencias.`,
      });

      setSyncSummary(
        `Sincronización (${new Date(syncedAt).toLocaleString('es-ES')}): ${updatedCount} actualizado(s) en stock/coste (PVP intacto), ${unchangedCount} sin cambios, ${errorCount} no encontrados.`,
      );
      await onReload();
      if (editing && list.some((p) => p.id === editing.id)) {
        const refreshed = products.find((p) => p.id === editing.id);
        if (refreshed) await openEditor(refreshed);
      }
    } catch (err) {
      setSyncSummary(
        err instanceof Error ? err.message : 'Error al sincronizar productos con Dropea.',
      );
    } finally {
      setSyncingProducts(false);
    }
  };

  // Visual gallery reorder helpers
  const updateSelectedImages = (nextImages: string[]) => {
    setImagesText(nextImages.join('\n'));
  };

  const handleMoveImage = (idx: number, direction: -1 | 1) => {
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= selectedImages.length) return;
    const copy = [...selectedImages];
    const [moved] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, moved);
    updateSelectedImages(copy);
  };

  const handleRemoveImage = (idx: number) => {
    const removed = selectedImages[idx];
    if (removed && !availableDropeaPhotos.includes(removed)) {
      setAvailableDropeaPhotos((prev) => [...prev, removed]);
    }
    const copy = [...selectedImages];
    copy.splice(idx, 1);
    updateSelectedImages(copy);
  };

  const handleRestoreImage = (url: string) => {
    if (selectedImages.includes(url)) return;
    updateSelectedImages([...selectedImages, url]);
  };

  const buildParsedProduct = (): ProductRecord | null => {
    if (!editing) return null;
    const cat = categories.find((c) => c.id === editing.categoryId);
    const images = imagesText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const videos = videosText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const benefits = benefitsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const existingVars = editing.variants || [];
    const variants = variantsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, i) => {
        const [name, sku, priceStr, variantIdStr] = line.split('|').map((s) => s.trim());
        const parsedVarId =
          variantIdStr && /^\d+$/.test(variantIdStr) ? Number(variantIdStr) : null;
        const prevMatch = existingVars.find(
          (ev) =>
            (parsedVarId !== null && ev.dropeaVariantId === parsedVarId) ||
            (sku && ev.sku === sku),
        );
        return {
          ...(prevMatch || {}),
          id: parsedVarId !== null ? `var_${parsedVarId}` : `var_${i + 1}`,
          dropeaVariantId: parsedVarId,
          name: name || `Opción ${i + 1}`,
          sku: sku || undefined,
          priceEur: priceStr ? Number(priceStr) : prevMatch?.priceEur,
        };
      });
    const specifications = specsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const idx = line.indexOf(':');
        if (idx === -1) return { label: 'Detalle', value: line };
        return {
          label: line.slice(0, idx).trim(),
          value: line.slice(idx + 1).trim(),
        };
      });
    const faqs = faqsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [q, a] = line.split('|').map((s) => s.trim());
        return { question: q || '', answer: a || '' };
      })
      .filter((f) => f.question);

    return {
      ...editing,
      categoryName: cat?.name || editing.categoryName || '',
      slug: slugifyText(editing.slug || editing.name),
      images,
      videos,
      benefits,
      variants,
      specifications,
      faqs,
    };
  };

  const handleSave = async (publishLive: boolean) => {
    const built = buildParsedProduct();
    if (!built) return;
    if (!built.name.trim() || !built.sku.trim() || !built.categoryId || !(built.priceEur > 0)) {
      setFeedback('Completa nombre, SKU, categoría de destino y precio en EUR (€).');
      return;
    }

    setSaving(true);
    setFeedback('');
    try {
      const supNum = supplierPrice.trim() ? Number(supplierPrice) : null;
      const pvprNum = recommendedPvpr.trim() ? Number(recommendedPvpr) : null;
      const savedId = await saveProductAndMeta({
        product: built,
        meta: {
          productId: built.id,
          supplierPriceEur: supNum,
          recommendedSalePriceEur: pvprNum,
          dropeaSourceUrl,
          dropeaLogisticsNote,
          hasUnpublishedEdits: !publishLive,
          syncMeta: currentSyncMeta
            ? {
                ...currentSyncMeta,
                dropeaStoreId: dropeaStoreId ?? currentSyncMeta.dropeaStoreId ?? null,
              }
            : null,
        },
        isNew,
        publishLive,
      });

      await recordAuditLog({
        actorUid,
        actorEmail,
        action: publishLive ? 'Publicar producto' : 'Guardar borrador de producto',
        targetCollection: 'products',
        targetId: savedId,
        details: `${built.name} (SKU: ${built.sku})`,
      });

      setFeedback(
        publishLive
          ? 'Producto publicado manualmente en Todo En Uno Market.'
          : 'Borrador guardado en Firestore (no visible al público hasta pulsar Publicar).',
      );
      setIsNew(false);
      await onReload();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Error al guardar el producto.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    await deleteProductAdmin(id);
    await recordAuditLog({
      actorUid,
      actorEmail,
      action: 'Eliminar producto',
      targetCollection: 'products',
      targetId: id,
      details: name,
    });
    await onReload();
  };

  const parsedSup = supplierPrice.trim() ? Number(supplierPrice) : null;
  const sellRef =
    editing?.promoPriceEur && editing.promoPriceEur > 0
      ? editing.promoPriceEur
      : editing?.priceEur || 0;
  const estimatedMargin = parsedSup !== null ? sellRef - parsedSup : null;
  const estimatedMarginPct =
    parsedSup !== null && sellRef > 0 ? ((sellRef - parsedSup) / sellRef) * 100 : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-[#0B1B3A]">
            {viewMode === 'importador'
              ? 'Importar productos desde Dropea España'
              : 'Gestión de Productos (España · EUR)'}
          </h2>
          <p className="text-sm text-slate-500">
            {viewMode === 'importador'
              ? 'Consulta el catálogo oficial de Dropea España, importa a Firestore como borrador y ajusta categoría, fotos y PVP en EUR.'
              : 'Administra tu catálogo propio e importado en Todo En Uno Market, edita borradores y publica manualmente.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 self-start">
          {viewMode === 'productos' && onSwitchMode && (
            <button
              type="button"
              onClick={() => onSwitchMode('importador')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0B1B3A] hover:bg-[#132954] text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <PackageSearch className="w-4 h-4 text-[#FF6B00]" />
              Importar desde Dropea
            </button>
          )}
          <button
            type="button"
            disabled={syncingProducts || linkedDropeaProducts.length === 0}
            onClick={() => void handleSyncLinkedProducts()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#0B1B3A] text-xs sm:text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 text-[#0077FF] ${syncingProducts ? 'animate-spin' : ''}`} />
            Sincronizar stock y coste ({linkedDropeaProducts.length})
          </button>
          <button
            type="button"
            onClick={() => void openEditor()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs sm:text-sm font-bold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nuevo producto manual
          </button>
        </div>
      </div>

      {syncSummary && (
        <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-[#0B1B3A] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#0077FF] shrink-0" />
          <span>{syncSummary}</span>
        </div>
      )}

      {/* Importar productos desde Dropea */}
      {(viewMode === 'all' || viewMode === 'importador') && (
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[#0B1B3A] flex items-center gap-2">
              <Link2 className="w-4 h-4 text-[#0077FF]" />
              Importar productos desde Dropea
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Flujo en 4 pasos: 1) Consultar catálogo Dropea ES → 2) Importar a Firestore en
              borrador → 3) Editar y fijar PVP EUR → 4) Publicar manualmente.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleFetchDropeaCatalog(1)}
            disabled={dropeaCatalogLoading}
            className="px-4 py-2 rounded-lg bg-[#0B1B3A] hover:bg-[#132954] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <PackageSearch className="w-4 h-4 text-[#FF6B00]" />
            {dropeaCatalogLoading ? 'Cargando catálogo ES...' : 'Explorar catálogo Dropea ES'}
          </button>
        </div>

        <form onSubmit={handleResolveDropeaLink} className="flex flex-col sm:flex-row gap-2.5">
          <input
            value={dropeaUrl}
            onChange={(e) => setDropeaUrl(e.target.value)}
            placeholder="Pega enlace de Dropea (ej. https://v2.app.dropea.com/products/12345), ID numérico o SKU"
            className="flex-1 h-11 px-3.5 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-[#0077FF]"
          />
          <button
            type="submit"
            disabled={resolving}
            className="h-11 px-5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {resolving ? 'Importando...' : 'Importar a Todo En Uno Market'}
          </button>
        </form>

        {importerNote && (
          <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-[#FF6B00] shrink-0 mt-0.5" />
            <span>{importerNote}</span>
          </p>
        )}

        {dropeaCatalogOpen && (
          <div className="pt-4 border-t border-slate-100 space-y-4">
            <div className="flex flex-col md:flex-row gap-2.5 items-stretch md:items-center justify-between">
              <div className="flex flex-wrap gap-2 flex-1">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={dropeaCatalogSearch}
                    onChange={(e) => setDropeaCatalogSearch(e.target.value)}
                    placeholder="Buscar por nombre o palabra clave / SKU..."
                    className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-xs"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5 text-slate-400" />
                  <select
                    aria-label="Filtrar por categoría de Dropea"
                    value={selectedDropeaCatId}
                    onChange={(e) => setSelectedDropeaCatId(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs bg-white max-w-[220px]"
                  >
                    <option value="">Todas las categorías Dropea</option>
                    {dropeaCategories.map((dc) => (
                      <option key={dc.categoryId} value={String(dc.categoryId)}>
                        {dc.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => void handleFetchDropeaCatalog(1)}
                  disabled={dropeaCatalogLoading}
                  className="px-3.5 h-9 rounded-lg bg-[#0B1B3A] text-white text-xs font-semibold cursor-pointer"
                >
                  Buscar
                </button>
              </div>
              <button
                type="button"
                onClick={() => setDropeaCatalogOpen(false)}
                className="text-xs text-slate-500 hover:text-[#0B1B3A] cursor-pointer self-end md:self-auto"
              >
                Ocultar catálogo
              </button>
            </div>

            {dropeaCatalogItems.length > 0 && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {dropeaCatalogItems.map((dp) => {
                    const thumb = dp.images?.[0] || '';
                    const isAlreadyImported = products.some((p) => p.dropeaId === dp.dropeaId);
                    return (
                      <div
                        key={dp.dropeaId}
                        className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col justify-between gap-3 text-xs"
                      >
                        <div className="flex gap-3">
                          <div className="relative w-18 h-18 rounded-lg bg-white border border-slate-200 overflow-hidden shrink-0">
                            {thumb && isRenderableImageUrl(thumb) ? (
                              <Image
                                src={thumb}
                                alt={dp.name}
                                fill
                                sizes="72px"
                                referrerPolicy="no-referrer"
                                className="object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-slate-300">
                                <Package className="w-6 h-6" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="font-bold text-[#0B1B3A] line-clamp-2">{dp.name}</p>
                            <p className="font-mono text-[11px] text-slate-500 truncate">
                              ID: {dp.dropeaId} · SKU: {dp.sku || 'N/A'}
                            </p>
                            <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-slate-700">
                              <span>
                                Coste:{' '}
                                <strong>
                                  {dp.supplierPriceEur !== null
                                    ? formatEurDirect(dp.supplierPriceEur)
                                    : 'N/D'}
                                </strong>
                              </span>
                              {dp.recommendedSalePriceEur ? (
                                <span>PVPR: {formatEurDirect(dp.recommendedSalePriceEur)}</span>
                              ) : null}
                            </div>
                            <p className="text-[11px] text-slate-600">
                              Stock:{' '}
                              <strong>
                                {typeof dp.stock === 'number' ? `${dp.stock} uds` : 'N/D'}
                              </strong>{' '}
                              · Variantes: <strong>{dp.variants.length}</strong> · Fotos:{' '}
                              <strong>{dp.images.length}</strong>
                            </p>
                          </div>
                        </div>

                        {dp.logisticsNote && (
                          <p className="text-[11px] text-slate-500 line-clamp-1">
                            {dp.logisticsNote}
                          </p>
                        )}

                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void handleInspectDropeaProduct(dp)}
                            className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[#0B1B3A] font-semibold cursor-pointer"
                          >
                            Ver ficha
                          </button>
                          <button
                            type="button"
                            disabled={importingId === dp.dropeaId}
                            onClick={() => void importDropeaProductAsDraft(dp)}
                            className="flex-1 py-2 px-3 rounded-lg bg-green-600 hover:bg-green-700 text-white font-bold cursor-pointer disabled:opacity-60"
                          >
                            {importingId === dp.dropeaId
                              ? 'Importando...'
                              : isAlreadyImported
                                ? 'Reimportar borrador'
                                : 'Importar a Todo En Uno Market'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {catalogTotalPages > 1 && (
                  <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
                    <span>
                      Página {catalogPage} de {catalogTotalPages} ({catalogTotalItems} productos)
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={catalogPage <= 1 || dropeaCatalogLoading}
                        onClick={() => void handleFetchDropeaCatalog(catalogPage - 1)}
                        className="px-3 py-1.5 rounded border border-slate-200 bg-white disabled:opacity-50 cursor-pointer"
                      >
                        Anterior
                      </button>
                      <button
                        type="button"
                        disabled={catalogPage >= catalogTotalPages || dropeaCatalogLoading}
                        onClick={() => void handleFetchDropeaCatalog(catalogPage + 1)}
                        className="px-3 py-1.5 rounded border border-slate-200 bg-white disabled:opacity-50 cursor-pointer"
                      >
                        Siguiente
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
      )}

      {/* Modal / Panel Inspector detallado de producto Dropea antes de importar */}
      {inspectedProduct && (
        <div className="bg-white border-2 border-[#0077FF]/30 rounded-2xl p-6 space-y-5 shadow-md">
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <p className="text-xs font-bold text-[#0077FF]">
                Ficha técnica real desde Dropea España · ID #{inspectedProduct.dropeaId} · SKU{' '}
                {inspectedProduct.sku}
              </p>
              <h3 className="text-lg font-extrabold text-[#0B1B3A] mt-0.5">
                {inspectedProduct.name}
              </h3>
              {inspectLoading && (
                <p className="text-xs text-slate-500 mt-1">
                  Consultando detalle completo en GET /dropshipper/products/{inspectedProduct.dropeaId}...
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setInspectedProduct(null)}
              className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-[#0B1B3A] cursor-pointer"
              aria-label="Cerrar ficha técnica"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
            <div className="lg:col-span-5 space-y-3">
              <p className="font-bold text-[#0B1B3A]">
                Fotografías ({inspectedProduct.images.length})
              </p>
              {inspectedProduct.images.length > 0 ? (
                <div className="grid grid-cols-3 gap-2">
                  {inspectedProduct.images.map((img, i) => (
                    <div
                      key={`${img}_${i}`}
                      className="relative aspect-square rounded-lg border border-slate-200 bg-slate-50 overflow-hidden"
                    >
                      {isRenderableImageUrl(img) ? (
                        <Image
                          src={img}
                          alt={`${inspectedProduct.name} ${i + 1}`}
                          fill
                          sizes="140px"
                          referrerPolicy="no-referrer"
                          className="object-cover"
                        />
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-slate-500">Sin fotografías devueltas por Dropea.</p>
              )}
            </div>

            <div className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-slate-500">Precio proveedor</p>
                  <p className="text-base font-extrabold font-mono text-[#0B1B3A]">
                    {inspectedProduct.supplierPriceEur !== null
                      ? formatEurDirect(inspectedProduct.supplierPriceEur)
                      : 'N/D'}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-slate-500">PVPR sugerido</p>
                  <p className="text-base font-extrabold font-mono text-[#0B1B3A]">
                    {inspectedProduct.recommendedSalePriceEur !== null
                      ? formatEurDirect(inspectedProduct.recommendedSalePriceEur)
                      : 'N/D'}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-slate-500">Stock disponible</p>
                  <p className="text-base font-extrabold font-mono text-green-700">
                    {typeof inspectedProduct.stock === 'number'
                      ? `${inspectedProduct.stock} uds`
                      : 'N/D'}
                  </p>
                </div>
              </div>

              {inspectedProduct.logisticsNote && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <p className="font-bold text-[#0B1B3A]">Información logística y fabricante</p>
                  <p className="text-slate-700">{inspectedProduct.logisticsNote}</p>
                  {inspectedProduct.warranty && (
                    <p className="text-slate-600">Garantía: {inspectedProduct.warranty}</p>
                  )}
                </div>
              )}

              <div>
                <p className="font-bold text-[#0B1B3A] mb-1">Descripción en Dropea</p>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 max-h-36 overflow-y-auto whitespace-pre-line text-slate-700">
                  {inspectedProduct.description || 'Sin descripción.'}
                </div>
              </div>

              {inspectedProduct.variants.length > 0 && (
                <div>
                  <p className="font-bold text-[#0B1B3A] mb-1.5">
                    Variantes reales ({inspectedProduct.variants.length})
                  </p>
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                          <th className="py-2 px-3">Variant ID</th>
                          <th className="py-2 px-3">Variante</th>
                          <th className="py-2 px-3">SKU</th>
                          <th className="py-2 px-3">Coste</th>
                          <th className="py-2 px-3">Stock</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {inspectedProduct.variants.map((v) => (
                          <tr key={v.id}>
                            <td className="py-2 px-3 font-mono">{v.dropeaVariantId ?? 'N/D'}</td>
                            <td className="py-2 px-3 font-semibold">{v.name}</td>
                            <td className="py-2 px-3 font-mono">{v.sku || 'N/D'}</td>
                            <td className="py-2 px-3 font-mono">
                              {v.supplierPriceEur ? formatEurDirect(v.supplierPriceEur) : 'N/D'}
                            </td>
                            <td className="py-2 px-3 font-mono">
                              {typeof v.stock === 'number' ? v.stock : 'N/D'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setInspectedProduct(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 font-semibold text-slate-600 cursor-pointer"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  disabled={importingId === inspectedProduct.dropeaId}
                  onClick={() => void importDropeaProductAsDraft(inspectedProduct)}
                  className="px-5 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  {importingId === inspectedProduct.dropeaId
                    ? 'Importando a Firestore...'
                    : 'Importar a Todo En Uno Market (Borrador)'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Editor Visual de Producto */}
      {editing && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-lg font-extrabold text-[#0B1B3A]">
                {isNew ? 'Editor de nuevo producto' : `Editando: ${editing.name}`}
              </h3>
              <p className="text-xs text-slate-500">
                ID interno: <code>{editing.internalId}</code>
                {editing.dropeaId ? (
                  <>
                    {' '}
                    · Dropea Product ID: <code>{editing.dropeaId}</code>
                  </>
                ) : null}
                {currentSyncMeta?.dropeaStoreId ? (
                  <>
                    {' '}
                    · Store ID: <code>#{currentSyncMeta.dropeaStoreId}</code>
                  </>
                ) : null}
                {' · '}Los borradores nunca se auto-publican en la tienda pública.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {editing.dropeaId && !isNew && (
                <button
                  type="button"
                  disabled={syncingProducts}
                  onClick={() => void handleSyncLinkedProducts([editing])}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-[#0B1B3A] hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[#0077FF] ${syncingProducts ? 'animate-spin' : ''}`} />
                  Sincronizar stock/coste Dropea
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const built = buildParsedProduct();
                  if (built) onOpenPreviewProduct(built);
                }}
                className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-[#0B1B3A] hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-4 h-4 text-[#0077FF]" />
                Previsualizar como cliente
              </button>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cerrar editor
              </button>
            </div>
          </div>

          {currentSyncMeta && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Última sincronización Dropea:</strong>{' '}
                {currentSyncMeta.lastSyncAt
                  ? new Date(currentSyncMeta.lastSyncAt).toLocaleString('es-ES')
                  : 'Pendiente'}
                {' · '}Estado:{' '}
                <strong
                  className={
                    currentSyncMeta.lastSyncStatus === 'error'
                      ? 'text-rose-700'
                      : 'text-green-700'
                  }
                >
                  {currentSyncMeta.lastSyncStatus || 'synced'}
                </strong>
              </span>
              {currentSyncMeta.lastSyncError && (
                <span className="text-rose-600">{currentSyncMeta.lastSyncError}</span>
              )}
            </div>
          )}

          {feedback && (
            <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-[#0B1B3A] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
              {feedback}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Título comercial (ES) *
              </label>
              <input
                required
                value={editing.name}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    name: e.target.value,
                    slug: isNew ? slugifyText(e.target.value) : editing.slug,
                  })
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Slug SEO (/producto/...)
              </label>
              <input
                value={editing.slug}
                onChange={(e) => setEditing({ ...editing, slug: slugifyText(e.target.value) })}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Categoría de destino *
              </label>
              <select
                value={editing.categoryId}
                onChange={(e) => setEditing({ ...editing, categoryId: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm bg-white"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Subcategoría
              </label>
              <input
                value={editing.subcategory || ''}
                onChange={(e) => setEditing({ ...editing, subcategory: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Estado de publicación
              </label>
              <select
                value={editing.status}
                onChange={(e) =>
                  setEditing({ ...editing, status: e.target.value as ProductStatus })
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm bg-white"
              >
                {Object.entries(PRODUCT_STATUS_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">SKU *</label>
              <input
                required
                value={editing.sku}
                onChange={(e) => setEditing({ ...editing, sku: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                dropea_product_id
              </label>
              <input
                value={editing.dropeaId || ''}
                onChange={(e) => setEditing({ ...editing, dropeaId: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Stock confirmado (dejar vacío si no confirmado)
              </label>
              <input
                type="number"
                value={editing.stock ?? ''}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    stock: e.target.value === '' ? null : Number(e.target.value),
                  })
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Coste proveedor Dropea (EUR €, privado)
              </label>
              <input
                type="number"
                step="0.01"
                value={supplierPrice}
                onChange={(e) => setSupplierPrice(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                PVPR sugerido Dropea (EUR €, referencia)
              </label>
              <input
                type="number"
                step="0.01"
                value={recommendedPvpr}
                onChange={(e) => setRecommendedPvpr(e.target.value)}
                placeholder="Opcional"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Precio de venta final (EUR €) *
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={editing.priceEur}
                onChange={(e) => setEditing({ ...editing, priceEur: Number(e.target.value) })}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Precio promocional real (EUR €, opcional)
              </label>
              <input
                type="number"
                step="0.01"
                value={editing.promoPriceEur ?? ''}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    promoPriceEur: e.target.value === '' ? null : Number(e.target.value),
                  })
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm font-mono"
              />
            </div>
          </div>

          {estimatedMargin !== null && (
            <div className="text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center gap-3">
              <span>
                Margen bruto estimado (privado):{' '}
                <span
                  className={`font-mono ${
                    estimatedMargin > 0 ? 'text-green-700' : 'text-rose-600'
                  }`}
                >
                  {formatEurDirect(estimatedMargin)}
                  {estimatedMarginPct !== null ? ` (${estimatedMarginPct.toFixed(1)}%)` : ''}
                </span>
              </span>
              {recommendedPvpr.trim() ? (
                <span className="text-slate-500">
                  · PVPR orientativo Dropea: {formatEurDirect(Number(recommendedPvpr))}
                </span>
              ) : null}
              {dropeaLogisticsNote ? (
                <span className="text-slate-500">· {dropeaLogisticsNote}</span>
              ) : null}
            </div>
          )}

          {/* Selector y Orden Visual de Galería de Fotografías */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#0B1B3A] flex items-center gap-1.5">
                <ImagePlus className="w-4 h-4 text-[#0077FF]" />
                Selección y orden de la galería ({selectedImages.length} fotografías)
              </p>
              <span className="text-[11px] text-slate-500">
                La primera imagen será la portada principal del producto
              </span>
            </div>

            {selectedImages.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
                {selectedImages.map((imgUrl, idx) => (
                  <div
                    key={`${imgUrl}_${idx}`}
                    className="bg-white border border-slate-200 rounded-xl p-2 space-y-2"
                  >
                    <div className="relative aspect-square rounded-lg bg-slate-100 overflow-hidden">
                      {isRenderableImageUrl(imgUrl) ? (
                        <Image
                          src={imgUrl}
                          alt={`Foto ${idx + 1}`}
                          fill
                          sizes="140px"
                          referrerPolicy="no-referrer"
                          className="object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-400">
                          <Package className="w-5 h-5" />
                        </div>
                      )}
                      <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-[#0B1B3A]/85 text-white text-[10px] font-bold">
                        #{idx + 1}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveImage(idx, -1)}
                        title="Mover antes"
                        className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      >
                        <ArrowLeft className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === selectedImages.length - 1}
                        onClick={() => handleMoveImage(idx, 1)}
                        title="Mover después"
                        className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      >
                        <ArrowRight className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveImage(idx)}
                        title="Quitar foto"
                        className="p-1 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                No hay fotografías seleccionadas todavía. Pega URLs abajo o restaura alguna descartada.
              </p>
            )}

            {discardedDropeaPhotos.length > 0 && (
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <p className="text-[11px] font-semibold text-slate-600">
                  Fotografías descartadas (clic para volver a incluir):
                </p>
                <div className="flex flex-wrap gap-2">
                  {discardedDropeaPhotos.map((url, idx) => (
                    <button
                      key={`${url}_${idx}`}
                      type="button"
                      onClick={() => handleRestoreImage(url)}
                      className="relative w-14 h-14 rounded-lg border border-dashed border-slate-300 bg-white overflow-hidden opacity-70 hover:opacity-100 cursor-pointer"
                      title="Restaurar fotografía"
                    >
                      {isRenderableImageUrl(url) ? (
                        <Image
                          src={url}
                          alt="Descartada"
                          fill
                          sizes="56px"
                          referrerPolicy="no-referrer"
                          className="object-cover"
                        />
                      ) : null}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Visibilidad en secciones de Portada */}
          <div className="flex flex-wrap gap-5 text-sm">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(editing.featured)}
                onChange={(e) => setEditing({ ...editing, featured: e.target.checked })}
              />
              Destacado
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(editing.isOffer)}
                onChange={(e) => setEditing({ ...editing, isOffer: e.target.checked })}
              />
              Oferta especial
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(editing.bestSeller)}
                onChange={(e) => setEditing({ ...editing, bestSeller: e.target.checked })}
              />
              Más vendido
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(editing.isNew)}
                onChange={(e) => setEditing({ ...editing, isNew: e.target.checked })}
              />
              Novedad
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(editing.recommended)}
                onChange={(e) => setEditing({ ...editing, recommended: e.target.checked })}
              />
              Selección recomendada
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Descripción comercial (español de España)
              </label>
              <textarea
                rows={4}
                value={editing.description || ''}
                onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                className="w-full p-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                URLs de imágenes seleccionadas (una por línea)
              </label>
              <textarea
                rows={3}
                value={imagesText}
                onChange={(e) => setImagesText(e.target.value)}
                placeholder="https://... o /api/dropea/media/..."
                className="w-full p-3 rounded-lg border border-slate-200 text-xs font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                URLs de vídeos (uno por línea)
              </label>
              <textarea
                rows={3}
                value={videosText}
                onChange={(e) => setVideosText(e.target.value)}
                placeholder="https://..."
                className="w-full p-3 rounded-lg border border-slate-200 text-xs font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Beneficios clave (uno por línea)
              </label>
              <textarea
                rows={3}
                value={benefitsText}
                onChange={(e) => setBenefitsText(e.target.value)}
                className="w-full p-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Variantes (Nombre | SKU | PrecioEUR | DropeaVariantId por línea)
              </label>
              <textarea
                rows={3}
                value={variantsText}
                onChange={(e) => setVariantsText(e.target.value)}
                placeholder="Negro Mate | SKU-NEG | 34.95 | 1024"
                className="w-full p-3 rounded-lg border border-slate-200 text-xs font-mono"
              />
            </div>

            {(editing.variants || []).length > 0 && (
              <div className="md:col-span-2 overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <th className="py-2 px-3">dropea_variant_id</th>
                      <th className="py-2 px-3">Variante</th>
                      <th className="py-2 px-3">SKU</th>
                      <th className="py-2 px-3">Coste proveedor</th>
                      <th className="py-2 px-3">Stock</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(editing.variants || []).map((v) => (
                      <tr key={v.id}>
                        <td className="py-2 px-3 font-mono">{v.dropeaVariantId ?? 'N/D'}</td>
                        <td className="py-2 px-3 font-semibold">{v.name}</td>
                        <td className="py-2 px-3 font-mono">{v.sku || 'N/D'}</td>
                        <td className="py-2 px-3 font-mono">
                          {v.supplierPriceEur ? formatEurDirect(v.supplierPriceEur) : 'N/D'}
                        </td>
                        <td className="py-2 px-3 font-mono">
                          {typeof v.stock === 'number' ? v.stock : 'N/D'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Especificaciones (Etiqueta: Valor por línea)
              </label>
              <textarea
                rows={3}
                value={specsText}
                onChange={(e) => setSpecsText(e.target.value)}
                placeholder="Material: Aluminio anodizado"
                className="w-full p-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Preguntas frecuentes (Pregunta | Respuesta por línea)
              </label>
              <textarea
                rows={3}
                value={faqsText}
                onChange={(e) => setFaqsText(e.target.value)}
                placeholder="¿Incluye cargador? | Sí, incluye cable USB-C."
                className="w-full p-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Información de envío en España
              </label>
              <input
                value={editing.shippingInfo || ''}
                onChange={(e) => setEditing({ ...editing, shippingInfo: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Garantía</label>
              <input
                value={editing.warranty || ''}
                onChange={(e) => setEditing({ ...editing, warranty: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Título SEO</label>
              <input
                value={editing.seoTitle || ''}
                onChange={(e) => setEditing({ ...editing, seoTitle: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Meta descripción SEO
              </label>
              <input
                value={editing.seoDescription || ''}
                onChange={(e) => setEditing({ ...editing, seoDescription: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(false)}
              className="px-5 py-2.5 rounded-lg bg-[#0B1B3A] hover:bg-[#132954] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              Guardar como borrador
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(true)}
              className="px-5 py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              Publicar manualmente en tienda
            </button>
          </div>
        </div>
      )}

      {/* Filtros y tabla de catálogo */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3 justify-between">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, SKU o ID Dropea..."
            className="h-10 px-3.5 rounded-lg border border-slate-200 text-sm max-w-sm w-full"
          />
          <select
            aria-label="Filtrar productos por estado"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | ProductStatus)}
            className="h-10 px-3 rounded-lg border border-slate-200 text-sm bg-white"
          >
            <option value="all">Todos los estados ({products.length})</option>
            {Object.entries(PRODUCT_STATUS_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>

        {filteredProducts.length === 0 ? (
          <p className="text-sm text-slate-500 py-8 text-center">
            No hay productos que coincidan con el filtro actual.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 pr-4">Producto</th>
                  <th className="py-2.5 pr-4">SKU / Dropea ID</th>
                  <th className="py-2.5 pr-4">Categoría</th>
                  <th className="py-2.5 pr-4">Stock</th>
                  <th className="py-2.5 pr-4">Precio EUR</th>
                  <th className="py-2.5 pr-4">Estado</th>
                  <th className="py-2.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-4 font-semibold text-[#0B1B3A] max-w-xs truncate">
                      {p.name}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-slate-600">
                      {p.sku}
                      {p.dropeaId ? ` · D:${p.dropeaId}` : ''}
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-600">{p.categoryName}</td>
                    <td className="py-3 pr-4 font-mono text-xs text-slate-600">
                      {typeof p.stock === 'number' ? p.stock : 'N/D'}
                    </td>
                    <td className="py-3 pr-4 font-mono tabular-nums font-semibold">
                      {formatEurDirect(p.promoPriceEur || p.priceEur)}
                    </td>
                    <td className="py-3 pr-4 text-xs font-semibold">
                      {PRODUCT_STATUS_LABELS[p.status]}
                    </td>
                    <td className="py-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenPreviewProduct(p)}
                        title="Previsualizar como cliente"
                        className="p-1.5 rounded text-[#0077FF] hover:bg-blue-50 cursor-pointer"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void openEditor(p)}
                        title="Editar"
                        className="p-1.5 rounded text-[#0B1B3A] hover:bg-slate-100 cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(p.id, p.name)}
                        title="Eliminar"
                        className="p-1.5 rounded text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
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
