'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Headphones,
  PackageCheck,
  ShieldCheck,
  Tag,
  Truck,
} from 'lucide-react';
import { useStore } from '@/components/providers/StoreProvider';
import { StoreHeader } from './StoreHeader';
import { CartDrawer } from './CartDrawer';
import { StoreFooter } from './StoreFooter';
import { CategoryVisual } from './CategoryVisual';
import { ProductCard } from './ProductCard';
import { SupportCenterSection } from './SupportCenterSection';
import { subscribeNewsletter } from '@/lib/store-service';
import type { CategoryRecord, ProductRecord, StoreSettings } from '@/lib/types';

export function StorefrontHome({
  settingsOverride,
  categoriesOverride,
  productsOverride,
  previewBaseHref,
}: {
  settingsOverride?: StoreSettings;
  categoriesOverride?: CategoryRecord[];
  productsOverride?: ProductRecord[];
  previewBaseHref?: string;
}) {
  const {
    settings: liveSettings,
    categories: liveCategories,
    products: liveProducts,
    catalogLoading,
    searchQuery,
    setSearchQuery,
    isStaff,
  } = useStore();

  const settings = settingsOverride || liveSettings;
  const categories = categoriesOverride || liveCategories;
  const products = productsOverride || liveProducts;

  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterState, setNewsletterState] = useState<'idle' | 'loading' | 'success' | 'error'>(
    'idle',
  );
  const [newsletterMsg, setNewsletterMsg] = useState('');

  useEffect(() => {
    if (previewBaseHref) return;
    const params = new URLSearchParams(window.location.search);
    const q = params.get('buscar');
    if (q) {
      setSearchQuery(q);
    }
  }, [previewBaseHref, setSearchQuery]);

  const homepageCategories = useMemo(
    () => categories.filter((c) => c.active && c.showOnHomepage).sort((a, b) => a.order - b.order),
    [categories],
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const matchesCat =
        selectedCategory === 'all' ||
        p.categoryId === selectedCategory ||
        p.categoryName?.toLowerCase() === selectedCategory.toLowerCase();
      const matchesQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.categoryName?.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.description?.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [products, selectedCategory, searchQuery]);

  const featuredProducts = useMemo(
    () => products.filter((p) => p.featured).slice(0, 8),
    [products],
  );
  const offerProducts = useMemo(
    () =>
      products
        .filter(
          (p) =>
            p.isOffer ||
            (typeof p.promoPriceEur === 'number' &&
              p.promoPriceEur > 0 &&
              p.promoPriceEur < p.priceEur),
        )
        .slice(0, 8),
    [products],
  );
  const bestSellers = useMemo(
    () =>
      [...products]
        .filter((p) => p.bestSeller || (p.salesCount || 0) > 0)
        .sort((a, b) => (b.salesCount || 0) - (a.salesCount || 0))
        .slice(0, 8),
    [products],
  );
  const newArrivals = useMemo(
    () => products.filter((p) => p.isNew).slice(0, 8),
    [products],
  );
  const recommendedProducts = useMemo(
    () => products.filter((p) => p.recommended).slice(0, 8),
    [products],
  );

  const handleNewsletterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newsletterEmail.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmed)) {
      setNewsletterState('error');
      setNewsletterMsg('Introduce un correo electrónico válido.');
      return;
    }
    setNewsletterState('loading');
    try {
      await subscribeNewsletter(trimmed);
      setNewsletterState('success');
      setNewsletterMsg('¡Apuntado! Te avisaremos en cuanto lancemos novedades y ofertas en España.');
      setNewsletterEmail('');
    } catch {
      setNewsletterState('error');
      setNewsletterMsg('No pudimos guardar tu correo en este momento. Inténtalo más tarde.');
    }
  };

  const desktopBannerSrc =
    settings.bannerUrl || '/assets/aistudio/d21b0099-a0d9-4615-ad8f-0ad1525929c6_39a20b0b.png';
  const mobileBannerSrc =
    settings.mobileBannerUrl ||
    '/assets/aistudio/d21b0099-a0d9-4615-ad8f-0ad1525929c6_39a20b0b.png';

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-[#0B1B3A] overflow-x-hidden">
      <StoreHeader settingsOverride={settings} />
      <CartDrawer />

      <main className="flex-1">
        {/* 1. Banner Principal Oficial (16:9 completo, sin recortes ni deformaciones) */}
        <section className="bg-[#0B1B3A] text-white border-b border-slate-800">
          <h1 className="sr-only">
            {settings.storeName} — {settings.slogan}
          </h1>
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6 lg:py-8 space-y-4">
            {/* Móvil */}
            <div className="md:hidden space-y-3">
              <a
                href="#categorias"
                aria-label="Descubre nuestras categorías en Todo En Uno Market"
                className="block relative w-full aspect-video rounded-xl overflow-hidden border border-white/15 shadow-xl bg-[#0B1B3A]"
              >
                <Image
                  src={mobileBannerSrc}
                  alt={`${settings.storeName} — ${settings.slogan}`}
                  fill
                  priority
                  sizes="100vw"
                  referrerPolicy="no-referrer"
                  className="object-contain object-center"
                />
              </a>

              <div className="grid grid-cols-2 gap-2.5">
                <a
                  href="#catalogo"
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs sm:text-sm font-bold transition-colors shadow-sm"
                >
                  <span>Explorar catálogo</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </a>
                <a
                  href="#categorias"
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-lg border border-white/25 hover:bg-white/10 text-white text-xs sm:text-sm font-semibold transition-colors"
                >
                  <span>Ver categorías</span>
                </a>
              </div>
            </div>

            {/* Tableta y Escritorio */}
            <a
              href="#categorias"
              aria-label="Descubre nuestras categorías en Todo En Uno Market"
              className="hidden md:block relative w-full aspect-video max-h-[540px] rounded-2xl overflow-hidden border border-white/15 shadow-2xl bg-[#0B1B3A] group"
            >
              <Image
                src={desktopBannerSrc}
                alt={`${settings.storeName} — ${settings.slogan}`}
                fill
                priority
                sizes="(max-width: 1280px) 100vw, 1280px"
                referrerPolicy="no-referrer"
                className="object-contain object-center transition-transform duration-300 group-hover:scale-[1.01]"
              />
            </a>
          </div>
        </section>

        {/* 2. Categorías oficiales (todas con fotografía única y enlace a /categoria/[slug]) */}
        <section id="categorias" className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6 sm:mb-8">
            <div>
              <h2 className="text-xl sm:text-3xl font-extrabold text-[#0B1B3A]">
                Explora por categoría
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                Nueve departamentos organizados para comprar con comodidad en España.
              </p>
            </div>
            {selectedCategory !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className="text-xs sm:text-sm font-semibold text-[#0077FF] hover:underline self-start sm:self-auto cursor-pointer"
              >
                Mostrar todo el catálogo
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-3 sm:gap-4">
            {homepageCategories.map((cat) => {
              const isSelected = selectedCategory === cat.id;
              if (previewBaseHref) {
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(isSelected ? 'all' : cat.id);
                      document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="group flex flex-col items-center text-center gap-2 cursor-pointer focus:outline-none"
                  >
                    <div
                      className={`rounded-full p-1 transition-all ${
                        isSelected
                          ? 'ring-2 ring-[#0077FF] ring-offset-2'
                          : 'group-hover:ring-2 group-hover:ring-slate-300 group-hover:ring-offset-2'
                      }`}
                    >
                      <CategoryVisual category={cat} sizeClass="w-18 h-18 sm:w-22 sm:h-22" />
                    </div>
                    <span
                      className={`text-[11px] sm:text-xs font-semibold leading-tight line-clamp-2 ${
                        isSelected ? 'text-[#0077FF]' : 'text-[#0B1B3A]'
                      }`}
                    >
                      {cat.name}
                    </span>
                  </button>
                );
              }

              return (
                <Link
                  key={cat.id}
                  href={`/categoria/${cat.slug}`}
                  className="group flex flex-col items-center text-center gap-2 focus:outline-none"
                >
                  <div className="rounded-full p-1 transition-all group-hover:ring-2 group-hover:ring-[#0077FF] group-hover:ring-offset-2">
                    <CategoryVisual category={cat} sizeClass="w-18 h-18 sm:w-22 sm:h-22" />
                  </div>
                  <span className="text-[11px] sm:text-xs font-semibold leading-tight line-clamp-2 text-[#0B1B3A] group-hover:text-[#0077FF] transition-colors">
                    {cat.name}
                  </span>
                </Link>
              );
            })}
          </div>
        </section>

        {/* 3. Catálogo / Estado de carga / Estado vacío elegante sin bloques blancos rotos */}
        <section id="catalogo" className="max-w-7xl mx-auto px-4 sm:px-6 pb-8 sm:pb-12">
          {catalogLoading ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 space-y-3 animate-pulse"
                >
                  <div className="aspect-[4/3] bg-slate-100 rounded-lg" />
                  <div className="h-3.5 bg-slate-100 rounded w-3/4" />
                  <div className="h-3.5 bg-slate-100 rounded w-1/2" />
                  <div className="h-9 bg-slate-100 rounded-lg w-full" />
                </div>
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 shadow-xs">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                <div className="lg:col-span-8 space-y-3 text-center lg:text-left">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-blue-50 text-[#0077FF] text-xs font-bold">
                    <PackageCheck className="w-4 h-4" />
                    <span>Catálogo oficial en preparación para España</span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-[#0B1B3A]">
                    Seleccionando los primeros productos reales en EUR (€)
                  </h2>
                  <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-2xl">
                    En Todo En Uno Market nunca publicamos artículos simulados ni precios
                    inventados. En cuanto nuestro equipo confirme el stock y publique las primeras
                    referencias para España, aparecerán aquí listas para pedir con pago contra
                    reembolso.
                  </p>
                </div>
                <div className="lg:col-span-4 flex flex-col sm:flex-row lg:flex-col gap-3 justify-center">
                  {isStaff ? (
                    <Link
                      href="/admin?section=importar"
                      className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold transition-colors"
                    >
                      Publicar primer producto en /admin
                      <ArrowRight className="w-4 h-4" />
                    </Link>
                  ) : (
                    <a
                      href="#suscripcion"
                      className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold transition-colors"
                    >
                      Avisarme del lanzamiento
                      <ArrowRight className="w-4 h-4" />
                    </a>
                  )}
                  <Link
                    href="/contacto"
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg border border-slate-200 hover:border-[#0077FF] text-[#0B1B3A] text-sm font-semibold transition-colors"
                  >
                    Atención al cliente
                  </Link>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Barra compacta de filtrado rápido por categoría */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    selectedCategory === 'all'
                      ? 'bg-[#0B1B3A] text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:border-[#0077FF]'
                  }`}
                >
                  Todos ({products.length})
                </button>
                {homepageCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                      selectedCategory === cat.id
                        ? 'bg-[#0077FF] text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:border-[#0077FF]'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>

              {(selectedCategory !== 'all' || searchQuery.trim() !== '') && (
                <div>
                  <div className="flex items-center justify-between gap-4 mb-5">
                    <h2 className="text-xl sm:text-2xl font-extrabold text-[#0B1B3A]">
                      Resultados ({filteredProducts.length})
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCategory('all');
                        setSearchQuery('');
                      }}
                      className="text-xs sm:text-sm font-semibold text-[#0077FF] hover:underline cursor-pointer"
                    >
                      Limpiar filtros
                    </button>
                  </div>

                  {filteredProducts.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
                      <p className="text-sm text-slate-600">
                        No encontramos artículos publicados que coincidan con tu búsqueda.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                      {filteredProducts.map((p) => (
                        <ProductCard key={p.id} product={p} previewBaseHref={previewBaseHref} />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {/* 4. Secciones comerciales condicionales (sin huecos vacíos) */}
        {featuredProducts.length > 0 && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-10">
            <h2 className="text-xl sm:text-2xl font-extrabold text-[#0B1B3A] mb-5">
              Productos destacados
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {featuredProducts.map((p) => (
                <ProductCard key={p.id} product={p} previewBaseHref={previewBaseHref} />
              ))}
            </div>
          </section>
        )}

        {offerProducts.length > 0 && (
          <section id="ofertas" className="bg-white border-y border-slate-200 py-10">
            <div className="max-w-7xl mx-auto px-4 sm:px-6">
              <div className="flex items-baseline justify-between gap-4 mb-5">
                <div>
                  <span className="text-xs font-bold text-[#FF6B00] uppercase tracking-wider">
                    Descuentos activos
                  </span>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-[#0B1B3A]">
                    Ofertas especiales
                  </h2>
                </div>
                {!previewBaseHref && (
                  <Link
                    href="/categoria/ofertas-especiales"
                    className="text-xs sm:text-sm font-semibold text-[#0077FF] hover:underline"
                  >
                    Ver todas
                  </Link>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {offerProducts.map((p) => (
                  <ProductCard key={p.id} product={p} previewBaseHref={previewBaseHref} />
                ))}
              </div>
            </div>
          </section>
        )}

        {bestSellers.length > 0 && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
            <h2 className="text-xl sm:text-2xl font-extrabold text-[#0B1B3A] mb-5">
              Los más vendidos
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {bestSellers.map((p) => (
                <ProductCard key={p.id} product={p} previewBaseHref={previewBaseHref} />
              ))}
            </div>
          </section>
        )}

        {newArrivals.length > 0 && (
          <section id="novedades" className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
            <h2 className="text-xl sm:text-2xl font-extrabold text-[#0B1B3A] mb-5">Novedades</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {newArrivals.map((p) => (
                <ProductCard key={p.id} product={p} previewBaseHref={previewBaseHref} />
              ))}
            </div>
          </section>
        )}

        {(recommendedProducts.length > 0 ||
          (products.length > 0 &&
            featuredProducts.length === 0 &&
            offerProducts.length === 0 &&
            newArrivals.length === 0)) && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-10">
            <h2 className="text-xl sm:text-2xl font-extrabold text-[#0B1B3A] mb-5">
              Selección recomendada
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {(recommendedProducts.length > 0 ? recommendedProducts : products.slice(0, 8)).map(
                (p) => (
                  <ProductCard key={p.id} product={p} previewBaseHref={previewBaseHref} />
                ),
              )}
            </div>
          </section>
        )}

        {/* 5. Ventajas comerciales en España */}
        <section className="bg-slate-100/70 border-t border-slate-200 py-10 sm:py-12">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="max-w-2xl mb-6 sm:mb-8">
              <h2 className="text-xl sm:text-3xl font-extrabold text-[#0B1B3A]">
                ¿Por qué comprar en {settings.storeName}?
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Compra inteligente pensada para clientes en España, sin complicaciones ni costes
                ocultos.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
              <div className="p-5 rounded-xl bg-white border border-slate-200 space-y-2 shadow-2xs">
                <Truck className="w-6 h-6 text-[#0077FF]" />
                <h3 className="text-base font-bold text-[#0B1B3A]">Envíos a toda España</h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Entregas gestionadas en territorio español con seguimiento desde Mi cuenta.
                </p>
              </div>
              <div className="p-5 rounded-xl bg-white border border-slate-200 space-y-2 shadow-2xs">
                <ShieldCheck className="w-6 h-6 text-green-600" />
                <h3 className="text-base font-extrabold uppercase tracking-wide text-green-700">
                  PAGO CONTRA REEMBOLSO
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Pide ahora y paga cuando recibas tu pedido en el domicilio indicado.
                </p>
              </div>
              <div className="p-5 rounded-xl bg-white border border-slate-200 space-y-2 shadow-2xs">
                <Tag className="w-6 h-6 text-[#FF6B00]" />
                <h3 className="text-base font-bold text-[#0B1B3A]">Precios claros en EUR (€)</h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Todos los importes en euros (€), con equivalente informativo en USD, GBP o MZN.
                </p>
              </div>
              <div className="p-5 rounded-xl bg-white border border-slate-200 space-y-2 shadow-2xs">
                <Headphones className="w-6 h-6 text-[#0B1B3A]" />
                <h3 className="text-base font-bold text-[#0B1B3A]">Atención directa</h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Soporte real por correo electrónico y canal directo de WhatsApp para ayudarte.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 6. Centro de Atención al Cliente */}
        <SupportCenterSection settingsOverride={settings} showFloatingButton={!previewBaseHref} />

        {/* 7. Preguntas frecuentes */}
        {settings.faqs && settings.faqs.length > 0 && (
          <section id="preguntas" className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-12">
            <h2 className="text-xl sm:text-3xl font-extrabold text-[#0B1B3A] mb-6 text-center">
              Preguntas frecuentes
            </h2>
            <div className="space-y-3">
              {settings.faqs.map((faq, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div
                    key={faq.question}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                      className="w-full px-4 sm:px-5 py-4 flex items-center justify-between gap-4 text-left font-semibold text-sm sm:text-base text-[#0B1B3A] hover:bg-slate-50 cursor-pointer"
                    >
                      <span>{faq.question}</span>
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 shrink-0 text-slate-500" />
                      ) : (
                        <ChevronDown className="w-4 h-4 shrink-0 text-slate-500" />
                      )}
                    </button>
                    {isOpen && (
                      <div className="px-4 sm:px-5 pb-4 text-sm text-slate-600 leading-relaxed border-t border-slate-100 pt-3">
                        {faq.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* 8. Suscripción a novedades */}
        <section id="suscripcion" className="max-w-7xl mx-auto px-4 sm:px-6 pb-10 sm:pb-14">
          <div className="bg-[#0B1B3A] text-white rounded-2xl p-6 sm:p-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
            <div className="max-w-xl">
              <h2 className="text-xl sm:text-3xl font-extrabold mb-2">
                Recibe novedades y ofertas exclusivas
              </h2>
              <p className="text-sm sm:text-base text-slate-300">
                Déjanos tu correo electrónico y sé el primero en conocer los lanzamientos y
                promociones para España.
              </p>
            </div>

            <form onSubmit={handleNewsletterSubmit} className="w-full lg:w-auto flex-1 max-w-md">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="email"
                  required
                  value={newsletterEmail}
                  onChange={(e) => setNewsletterEmail(e.target.value)}
                  placeholder="tu@correo.es"
                  aria-label="Correo electrónico para novedades"
                  className="flex-1 h-11 px-4 rounded-lg bg-white text-[#0B1B3A] placeholder:text-slate-400 text-sm focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={newsletterState === 'loading'}
                  className="h-11 px-6 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  {newsletterState === 'loading' ? 'Guardando...' : 'Suscribirme'}
                </button>
              </div>
              {newsletterMsg && (
                <p
                  className={`mt-2 text-xs flex items-center gap-1.5 ${
                    newsletterState === 'success' ? 'text-green-300' : 'text-orange-300'
                  }`}
                >
                  {newsletterState === 'success' && <CheckCircle2 className="w-3.5 h-3.5" />}
                  {newsletterMsg}
                </p>
              )}
            </form>
          </div>
        </section>
      </main>

      <StoreFooter settingsOverride={settings} />
    </div>
  );
}
