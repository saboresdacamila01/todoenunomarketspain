'use client';

import React, { useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Check,
  ChevronLeft,
  Copy,
  Maximize2,
  Package,
  PlayCircle,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Truck,
  X,
} from 'lucide-react';
import { useStore } from '@/components/providers/StoreProvider';
import { ProductCard } from './ProductCard';
import type { ProductRecord } from '@/lib/types';

export function ProductDetailView({
  product,
  isPreview = false,
}: {
  product: ProductRecord;
  isPreview?: boolean;
}) {
  const router = useRouter();
  const { addToCart, formatMoney, products } = useStore();

  const images = useMemo(
    () => (product.images && product.images.length > 0 ? product.images : []),
    [product.images],
  );
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [selectedVariant, setSelectedVariant] = useState<string>(
    product.variants?.[0]?.name || '',
  );
  const [quantity, setQuantity] = useState(1);
  const [copiedLink, setCopiedLink] = useState(false);

  const hasPromo =
    typeof product.promoPriceEur === 'number' &&
    product.promoPriceEur > 0 &&
    product.promoPriceEur < product.priceEur;
  const activeVariantObj = product.variants?.find((v) => v.name === selectedVariant);
  const basePrice =
    activeVariantObj?.priceEur && activeVariantObj.priceEur > 0
      ? activeVariantObj.priceEur
      : hasPromo
        ? product.promoPriceEur!
        : product.priceEur;

  const relatedProducts = useMemo(
    () =>
      products
        .filter((p) => p.id !== product.id && p.categoryId === product.categoryId)
        .slice(0, 4),
    [products, product.id, product.categoryId],
  );

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/producto/${product.slug}`
      : `https://todoenunomarket.vercel.app/producto/${product.slug}`;

  const handleAddToCart = () => {
    addToCart(
      {
        productId: product.id,
        slug: product.slug,
        name: product.name,
        sku: activeVariantObj?.sku || product.sku,
        dropeaId: product.dropeaId,
        dropeaVariantId:
          activeVariantObj?.dropeaVariantId ?? product.variants?.[0]?.dropeaVariantId ?? null,
        variant: selectedVariant || undefined,
        unitPriceEur: basePrice,
        quantity,
        imageUrl: images[0],
      },
      true,
    );
  };

  const handleBuyNow = () => {
    addToCart(
      {
        productId: product.id,
        slug: product.slug,
        name: product.name,
        sku: activeVariantObj?.sku || product.sku,
        dropeaId: product.dropeaId,
        dropeaVariantId:
          activeVariantObj?.dropeaVariantId ?? product.variants?.[0]?.dropeaVariantId ?? null,
        variant: selectedVariant || undefined,
        unitPriceEur: basePrice,
        quantity,
        imageUrl: images[0],
      },
      false,
    );
    if (!isPreview) {
      router.push('/checkout');
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // ignore
    }
  };

  const productSchema = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.seoTitle || product.name,
    description: product.seoDescription || product.description || product.name,
    sku: product.sku,
    image: images,
    offers: {
      '@type': 'Offer',
      priceCurrency: 'EUR',
      price: String(basePrice),
      availability:
        product.stock === 0
          ? 'https://schema.org/OutOfStock'
          : 'https://schema.org/InStock',
    },
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(productSchema) }}
      />

      <div className="mb-5 sm:mb-6 flex items-center gap-2 text-xs sm:text-sm text-slate-500 overflow-x-auto whitespace-nowrap">
        <Link
          href="/"
          className="inline-flex items-center gap-1 hover:text-[#0077FF] font-medium shrink-0"
        >
          <ChevronLeft className="w-4 h-4" />
          Inicio
        </Link>
        <span>/</span>
        <span className="shrink-0">{product.categoryName || 'Catálogo'}</span>
        <span>/</span>
        <span className="text-[#0B1B3A] font-medium truncate">{product.name}</span>
      </div>

      {/* Módulo principal: Galería + Compra */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12">
        {/* Galería */}
        <div className="lg:col-span-7 space-y-4">
          <div className="relative aspect-[4/3] rounded-2xl bg-white border border-slate-200 overflow-hidden group">
            {images[activeImageIdx] ? (
              <>
                <Image
                  src={images[activeImageIdx]}
                  alt={product.name}
                  fill
                  priority
                  sizes="(max-width: 1024px) 100vw, 58vw"
                  referrerPolicy="no-referrer"
                  className="object-contain p-4"
                />
                <button
                  type="button"
                  onClick={() => setZoomOpen(true)}
                  aria-label="Ampliar imagen"
                  className="absolute bottom-3 right-3 px-3 py-1.5 rounded-lg bg-white/95 border border-slate-200 text-xs font-semibold text-[#0B1B3A] inline-flex items-center gap-1.5 shadow-sm hover:bg-slate-50 cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  Ampliar
                </button>
              </>
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-slate-400">
                <Package className="w-16 h-16 mb-2 stroke-[1.5]" />
                <span className="text-sm">Sin fotografía disponible</span>
              </div>
            )}
          </div>

          {images.length > 1 && (
            <div className="flex items-center gap-3 overflow-x-auto pb-1">
              {images.map((imgUrl, idx) => (
                <button
                  key={`${imgUrl}_${idx}`}
                  type="button"
                  onClick={() => setActiveImageIdx(idx)}
                  className={`relative w-18 h-18 sm:w-20 sm:h-20 rounded-xl overflow-hidden border bg-white shrink-0 cursor-pointer transition-all ${
                    activeImageIdx === idx
                      ? 'border-[#0077FF] ring-2 ring-[#0077FF]/30'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <Image
                    src={imgUrl}
                    alt={`${product.name} vista ${idx + 1}`}
                    fill
                    sizes="80px"
                    referrerPolicy="no-referrer"
                    className="object-cover"
                  />
                </button>
              ))}
            </div>
          )}

          {product.videos && product.videos.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-[#0B1B3A] flex items-center gap-2">
                <PlayCircle className="w-4 h-4 text-[#0077FF]" />
                Vídeo del producto
              </h3>
              {product.videos.map((vUrl, idx) => (
                <div key={idx} className="rounded-lg overflow-hidden bg-slate-900">
                  <video controls className="w-full max-h-80" src={vUrl} />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Módulo de compra */}
        <div className="lg:col-span-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-8 space-y-5 lg:sticky lg:top-24">
            <div className="space-y-2">
              <p className="text-xs text-slate-500 font-medium">
                {product.categoryName || 'Todo En Uno Market'} · Ref. {product.sku}
              </p>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0B1B3A] leading-tight">
                {product.name}
              </h1>
            </div>

            <div className="flex items-baseline gap-3 flex-wrap">
              <span className="text-3xl font-extrabold text-[#0B1B3A] font-mono tabular-nums">
                {formatMoney(basePrice)}
              </span>
              {hasPromo && (
                <span className="text-base text-slate-400 line-through font-mono tabular-nums">
                  {formatMoney(product.priceEur)}
                </span>
              )}
              {hasPromo && (
                <span className="text-xs font-bold text-[#FF6B00]">Oferta especial</span>
              )}
            </div>

            <p className="text-xs text-slate-600">
              Disponibilidad:{' '}
              <strong className="text-[#0B1B3A]">
                {typeof product.stock === 'number'
                  ? product.stock > 0
                    ? `${product.stock} unidades disponibles`
                    : 'Consultar disponibilidad'
                  : 'Disponible bajo confirmación de existencias'}
              </strong>
            </p>

            {/* Variantes */}
            {product.variants && product.variants.length > 0 && (
              <div className="space-y-2">
                <label className="block text-xs font-bold text-[#0B1B3A]">
                  Elige una opción
                </label>
                <div className="flex flex-wrap gap-2">
                  {product.variants.map((v) => {
                    const active = selectedVariant === v.name;
                    return (
                      <button
                        key={v.id || v.name}
                        type="button"
                        onClick={() => setSelectedVariant(v.name)}
                        className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0B1B3A] text-white border-[#0B1B3A]'
                            : 'bg-white text-[#0B1B3A] border-slate-200 hover:border-slate-400'
                        }`}
                      >
                        {v.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Cantidad */}
            <div className="flex items-center gap-4">
              <label htmlFor="qty-select" className="text-xs font-bold text-[#0B1B3A]">
                Cantidad:
              </label>
              <select
                id="qty-select"
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="border border-slate-200 rounded-lg px-3 py-2 text-sm font-semibold text-[#0B1B3A] bg-slate-50"
              >
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>

            {/* Botones verdes de conversión */}
            <div className="space-y-3 pt-1">
              <button
                type="button"
                onClick={handleBuyNow}
                className="w-full py-3.5 px-6 rounded-lg bg-green-600 hover:bg-green-700 text-white text-base font-bold transition-colors cursor-pointer shadow-sm"
              >
                Comprar ahora · PAGO CONTRA REEMBOLSO
              </button>
              <button
                type="button"
                onClick={handleAddToCart}
                className="w-full py-3 px-6 rounded-lg bg-green-700/95 hover:bg-green-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <ShoppingBag className="w-4 h-4" />
                Añadir al carrito
              </button>
            </div>

            {/* Beneficios clave */}
            {product.benefits && product.benefits.length > 0 && (
              <ul className="space-y-2 border-t border-slate-100 pt-4">
                {product.benefits.map((b, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-slate-700">
                    <Check className="w-4 h-4 text-green-600 shrink-0 mt-0.5" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            )}

            {/* Envío y garantía en España */}
            <div className="border-t border-slate-100 pt-4 space-y-2.5 text-xs text-slate-600">
              <div className="flex items-start gap-2">
                <Truck className="w-4 h-4 text-[#0077FF] shrink-0 mt-0.5" />
                <span>
                  {product.shippingInfo ? (
                    product.shippingInfo
                  ) : (
                    <>
                      Envíos a toda España. Pide ahora y paga cuando recibas tu pedido con{' '}
                      <strong className="font-extrabold uppercase tracking-wide text-green-700 bg-green-50 px-1.5 py-0.5 rounded">
                        PAGO CONTRA REEMBOLSO
                      </strong>
                      .
                    </>
                  )}
                </span>
              </div>
              {product.warranty && (
                <div className="flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-green-600 shrink-0 mt-0.5" />
                  <span>Garantía: {product.warranty}</span>
                </div>
              )}
            </div>

            {/* Compartir producto */}
            <div className="border-t border-slate-100 pt-4 space-y-2">
              <p className="text-xs font-bold text-[#0B1B3A] flex items-center gap-1.5">
                <Share2 className="w-3.5 h-3.5" />
                Compartir producto
              </p>
              <div className="flex flex-wrap gap-2">
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `Mira ${product.name} en Todo En Uno Market: ${shareUrl}`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  WhatsApp
                </a>
                <a
                  href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Facebook
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-[#0077FF] hover:bg-blue-50 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  {copiedLink ? 'Enlace copiado' : 'Copiar enlace'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Descripción, Especificaciones y Preguntas frecuentes */}
      <div className="mt-10 sm:mt-12 grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8">
        <div className="lg:col-span-7 space-y-6 sm:space-y-8">
          {product.description && (
            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-8">
              <h2 className="text-xl font-bold text-[#0B1B3A] mb-4">Descripción del producto</h2>
              <div className="text-sm sm:text-base text-slate-700 leading-relaxed whitespace-pre-line">
                {product.description}
              </div>
            </section>
          )}

          {product.faqs && product.faqs.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-8">
              <h2 className="text-xl font-bold text-[#0B1B3A] mb-4">Preguntas frecuentes</h2>
              <div className="space-y-4">
                {product.faqs.map((faq, i) => (
                  <div key={i} className="border-b border-slate-100 pb-4 last:border-none last:pb-0">
                    <h3 className="text-sm font-bold text-[#0B1B3A] mb-1">{faq.question}</h3>
                    <p className="text-sm text-slate-600">{faq.answer}</p>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="lg:col-span-5">
          {product.specifications && product.specifications.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-8">
              <h2 className="text-xl font-bold text-[#0B1B3A] mb-4">Especificaciones</h2>
              <dl className="divide-y divide-slate-100 text-sm">
                {product.specifications.map((spec, idx) => (
                  <div key={idx} className="py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500 font-medium">{spec.label}</dt>
                    <dd className="text-[#0B1B3A] font-semibold text-right">{spec.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </div>
      </div>

      {/* Productos relacionados */}
      {relatedProducts.length > 0 && (
        <section className="mt-12">
          <h2 className="text-2xl font-extrabold text-[#0B1B3A] mb-6">Productos relacionados</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {relatedProducts.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}

      {/* Modal de Zoom */}
      {zoomOpen && images[activeImageIdx] && (
        <div
          onClick={() => setZoomOpen(false)}
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setZoomOpen(false)}
            aria-label="Cerrar vista ampliada"
            className="absolute top-4 right-4 p-2 rounded-full bg-white text-[#0B1B3A] cursor-pointer"
          >
            <X className="w-6 h-6" />
          </button>
          <div className="relative w-full max-w-4xl aspect-[4/3]">
            <Image
              src={images[activeImageIdx]}
              alt={product.name}
              fill
              sizes="100vw"
              referrerPolicy="no-referrer"
              className="object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
