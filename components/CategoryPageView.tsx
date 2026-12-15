'use client';

import React, { useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, PackageCheck } from 'lucide-react';
import { StoreHeader } from '@/components/StoreHeader';
import { CartDrawer } from '@/components/CartDrawer';
import { StoreFooter } from '@/components/StoreFooter';
import { ProductCard } from '@/components/ProductCard';
import { CategoryVisual } from '@/components/CategoryVisual';
import { SupportCenterSection } from '@/components/SupportCenterSection';
import { useStore } from '@/components/providers/StoreProvider';
import { DEFAULT_CATEGORIES } from '@/lib/constants';

export function CategoryPageView({ slug }: { slug: string }) {
  const { categories, products, catalogLoading, isStaff } = useStore();
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('all');

  const activeCategories = useMemo(
    () =>
      (categories.length > 0 ? categories : DEFAULT_CATEGORIES.map((c) => ({ ...c })))
        .filter((c) => c.active)
        .sort((a, b) => a.order - b.order),
    [categories],
  );

  const category = useMemo(
    () =>
      activeCategories.find((c) => c.slug === slug || c.id === slug) ||
      DEFAULT_CATEGORIES.find((c) => c.slug === slug || c.id === slug) ||
      null,
    [activeCategories, slug],
  );

  const categoryProducts = useMemo(() => {
    if (!category) return [];
    const base =
      category.slug === 'ofertas-especiales'
        ? products.filter(
            (p) =>
              p.categoryId === category.id ||
              p.isOffer ||
              (typeof p.promoPriceEur === 'number' &&
                p.promoPriceEur > 0 &&
                p.promoPriceEur < p.priceEur),
          )
        : products.filter(
            (p) =>
              p.categoryId === category.id ||
              p.categoryName?.toLowerCase() === category.name.toLowerCase(),
          );

    if (selectedSubcategory === 'all') return base;
    return base.filter(
      (p) => p.subcategory?.toLowerCase() === selectedSubcategory.toLowerCase(),
    );
  }, [category, products, selectedSubcategory]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-[#0B1B3A]">
      <StoreHeader />
      <CartDrawer />

      <main className="flex-1">
        {!category ? (
          <div className="max-w-3xl mx-auto px-4 py-14 text-center space-y-4">
            <h1 className="text-2xl font-extrabold text-[#0B1B3A]">Categoría no encontrada</h1>
            <p className="text-sm text-slate-600">
              La categoría que buscas no está disponible o ha cambiado de nombre.
            </p>
            <Link
              href="/"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0B1B3A] text-white text-sm font-semibold"
            >
              <ArrowLeft className="w-4 h-4" />
              Volver a la tienda
            </Link>
          </div>
        ) : (
          <>
            {/* Cabecera visual de categoría */}
            <section className="bg-[#0B1B3A] text-white border-b border-slate-800">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7 sm:py-10">
                <nav className="flex items-center gap-2 text-xs text-slate-300 mb-4">
                  <Link href="/" className="hover:text-white">
                    Inicio
                  </Link>
                  <span>/</span>
                  <Link href="/#categorias" className="hover:text-white">
                    Categorías
                  </Link>
                  <span>/</span>
                  <span className="text-[#FACC15] font-semibold truncate">{category.name}</span>
                </nav>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                  <div className="md:col-span-8 space-y-3">
                    <span className="inline-block text-xs font-bold uppercase tracking-wider text-[#FF6B00]">
                      Departamento oficial · Todo En Uno Market España
                    </span>
                    <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight">
                      {category.name}
                    </h1>
                    {category.description && (
                      <p className="text-sm sm:text-base text-slate-200 max-w-2xl leading-relaxed">
                        {category.description}
                      </p>
                    )}
                    <p className="text-xs text-slate-300">
                      Precios en euros (€) · Envíos a toda España ·{' '}
                      <span className="font-extrabold uppercase tracking-wide text-[#4ADE80]">
                        PAGO CONTRA REEMBOLSO
                      </span>
                    </p>
                  </div>

                  <div className="md:col-span-4 flex justify-start md:justify-end">
                    <div className="relative w-32 h-32 sm:w-40 sm:h-40 rounded-2xl overflow-hidden border-2 border-white/20 shadow-lg bg-white">
                      {category.imageUrl ? (
                        <Image
                          src={category.imageUrl}
                          alt={category.name}
                          fill
                          sizes="160px"
                          referrerPolicy="no-referrer"
                          className="object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <CategoryVisual category={category} sizeClass="w-24 h-24" />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Subcategorías y listado de productos */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
              {category.subcategories && category.subcategories.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => setSelectedSubcategory('all')}
                    className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                      selectedSubcategory === 'all'
                        ? 'bg-[#0B1B3A] text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:border-[#0077FF]'
                    }`}
                  >
                    Todo en {category.name}
                  </button>
                  {category.subcategories.map((sub) => (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => setSelectedSubcategory(sub)}
                      className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                        selectedSubcategory === sub
                          ? 'bg-[#0077FF] text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:border-[#0077FF]'
                      }`}
                    >
                      {sub}
                    </button>
                  ))}
                </div>
              )}

              {catalogLoading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 animate-pulse"
                    >
                      <div className="aspect-[4/3] bg-slate-100 rounded-lg" />
                      <div className="h-4 bg-slate-100 rounded w-3/4" />
                      <div className="h-4 bg-slate-100 rounded w-1/3" />
                    </div>
                  ))}
                </div>
              ) : categoryProducts.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 text-center max-w-2xl mx-auto space-y-4">
                  <div className="w-12 h-12 rounded-full bg-blue-50 text-[#0077FF] flex items-center justify-center mx-auto">
                    <PackageCheck className="w-6 h-6" />
                  </div>
                  <h2 className="text-lg sm:text-xl font-bold text-[#0B1B3A]">
                    Próximamente artículos en {category.name}
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Aún no hay productos publicados en esta sección para España. No mostramos artículos
                    simulados: en cuanto se publiquen novedades verificadas aparecerán aquí con su
                    precio oficial en euros (€).
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                    <Link
                      href="/"
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0B1B3A] text-white text-sm font-semibold hover:bg-[#142c5c]"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      Explorar portada
                    </Link>
                    {isStaff && (
                      <Link
                        href="/admin?section=importar"
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold"
                      >
                        Añadir producto en /admin
                        <ArrowRight className="w-4 h-4" />
                      </Link>
                    )}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  {categoryProducts.map((product) => (
                    <ProductCard key={product.id} product={product} />
                  ))}
                </div>
              )}
            </section>

            {/* Navegación rápida a otras categorías */}
            <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-10">
              <h2 className="text-lg font-extrabold text-[#0B1B3A] mb-4">Otras categorías</h2>
              <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-9 gap-3 sm:gap-4">
                {activeCategories.map((cat) => (
                  <Link
                    key={cat.id}
                    href={`/categoria/${cat.slug}`}
                    className={`group flex flex-col items-center text-center gap-2 p-2 rounded-xl transition-colors ${
                      cat.slug === category.slug
                        ? 'bg-blue-50/80 ring-1 ring-[#0077FF]/40'
                        : 'hover:bg-white'
                    }`}
                  >
                    <CategoryVisual category={cat} sizeClass="w-16 h-16 sm:w-18 sm:h-18" />
                    <span className="text-[11px] sm:text-xs font-semibold text-[#0B1B3A] line-clamp-2 leading-tight">
                      {cat.name}
                    </span>
                  </Link>
                ))}
              </div>
            </section>

            <SupportCenterSection showFloatingButton />
          </>
        )}
      </main>

      <StoreFooter />
    </div>
  );
}
