'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, PackageSearch } from 'lucide-react';
import { StoreHeader } from '@/components/StoreHeader';
import { CartDrawer } from '@/components/CartDrawer';
import { StoreFooter } from '@/components/StoreFooter';
import { ProductDetailView } from '@/components/ProductDetailView';
import { fetchPublishedProductBySlug } from '@/lib/store-service';
import type { ProductRecord } from '@/lib/types';

export default function ProductSlugPage() {
  const params = useParams<{ slug: string }>();
  const slug = params?.slug || '';
  const [product, setProduct] = useState<ProductRecord | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const found = await fetchPublishedProductBySlug(slug);
        if (active) setProduct(found);
      } catch {
        if (active) setProduct(null);
      } finally {
        if (active) setLoading(false);
      }
    }
    if (slug) void load();
    return () => {
      active = false;
    };
  }, [slug]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <StoreHeader />
      <CartDrawer />

      <main className="flex-1">
        {loading ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
            <div className="h-96 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          </div>
        ) : product ? (
          <ProductDetailView product={product} />
        ) : (
          <div className="max-w-lg mx-auto px-4 py-20 text-center">
            <PackageSearch className="w-12 h-12 text-slate-400 mx-auto mb-3" />
            <h1 className="text-2xl font-bold text-[#0B1B3A] mb-2">Producto no disponible</h1>
            <p className="text-sm text-slate-600 mb-6">
              Es posible que este artículo haya sido pausado o que la dirección no corresponda a un
              producto publicado.
            </p>
            <Link
              href="/"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0B1B3A] text-white text-sm font-semibold hover:bg-[#132954]"
            >
              <ArrowLeft className="w-4 h-4" />
              Volver a la tienda
            </Link>
          </div>
        )}
      </main>

      <StoreFooter />
    </div>
  );
}
