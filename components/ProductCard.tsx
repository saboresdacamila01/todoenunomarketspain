'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Heart, Package, ShoppingBag } from 'lucide-react';
import { useStore } from '@/components/providers/StoreProvider';
import type { ProductRecord } from '@/lib/types';

export function ProductCard({
  product,
  previewBaseHref,
}: {
  product: ProductRecord;
  previewBaseHref?: string;
}) {
  const { addToCart, formatMoney, isWishlisted, toggleWishlist } = useStore();
  const [imgError, setImgError] = useState(false);

  const primaryImage = product.images?.[0];
  const hasRealPromo =
    typeof product.promoPriceEur === 'number' &&
    product.promoPriceEur > 0 &&
    product.promoPriceEur < product.priceEur;
  const activePrice = hasRealPromo ? product.promoPriceEur! : product.priceEur;
  const discountPct = hasRealPromo
    ? Math.round(((product.priceEur - product.promoPriceEur!) / product.priceEur) * 100)
    : 0;

  const productHref = previewBaseHref
    ? `${previewBaseHref}${product.slug}`
    : `/producto/${product.slug}`;

  const liked = isWishlisted(product.id);

  const handleAdd = () => {
    addToCart({
      productId: product.id,
      slug: product.slug,
      name: product.name,
      sku: product.variants?.[0]?.sku || product.sku,
      dropeaId: product.dropeaId,
      dropeaVariantId: product.variants?.[0]?.dropeaVariantId ?? null,
      variant: product.variants?.[0]?.name,
      unitPriceEur: activePrice,
      quantity: 1,
      imageUrl: primaryImage,
    });
  };

  return (
    <article className="group bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
      <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
        <Link href={productHref} className="block w-full h-full">
          {primaryImage && !imgError ? (
            <Image
              src={primaryImage}
              alt={product.name}
              fill
              sizes="(max-width: 768px) 50vw, 25vw"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="object-cover transition-transform duration-300 group-hover:scale-105"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 p-4">
              <Package className="w-10 h-10 mb-2 stroke-[1.5]" />
              <span className="text-xs text-center line-clamp-2">{product.name}</span>
            </div>
          )}
        </Link>

        {hasRealPromo && (
          <span className="absolute top-2.5 left-2.5 bg-[#FF6B00] text-white text-xs font-bold px-2.5 py-1 rounded-md shadow-sm">
            -{discountPct}%
          </span>
        )}

        <button
          type="button"
          onClick={() => toggleWishlist(product.id)}
          aria-label={liked ? 'Quitar de favoritos' : 'Añadir a favoritos'}
          className="absolute top-2.5 right-2.5 w-9 h-9 rounded-full bg-white/95 border border-slate-200 flex items-center justify-center text-slate-700 hover:text-rose-600 transition-colors cursor-pointer shadow-sm"
        >
          <Heart className={`w-4 h-4 ${liked ? 'fill-rose-500 text-rose-500' : ''}`} />
        </button>
      </div>

      <div className="p-3.5 sm:p-4 flex flex-col flex-1 justify-between gap-3">
        <div>
          <p className="text-xs text-slate-500 mb-1 truncate">
            {product.categoryName || 'Catálogo'}
            {typeof product.stock === 'number' && (
              <>
                {' · '}
                {product.stock > 0 ? 'Envío disponible' : 'Bajo verificación'}
              </>
            )}
          </p>
          <Link href={productHref} className="block">
            <h3 className="text-sm sm:text-base font-semibold text-[#0B1B3A] line-clamp-2 group-hover:text-[#0077FF] transition-colors">
              {product.name}
            </h3>
          </Link>
        </div>

        <div className="space-y-2.5 pt-1">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-base sm:text-lg font-extrabold text-[#0B1B3A] font-mono tabular-nums">
              {formatMoney(activePrice)}
            </span>
            {hasRealPromo && (
              <span className="text-xs text-slate-400 line-through font-mono tabular-nums">
                {formatMoney(product.priceEur)}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={handleAdd}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold transition-colors cursor-pointer shadow-sm"
          >
            <ShoppingBag className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">Añadir al carrito</span>
          </button>
        </div>
      </div>
    </article>
  );
}
