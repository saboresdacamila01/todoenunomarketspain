'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Globe,
  Heart,
  Menu,
  Search,
  ShieldCheck,
  ShoppingCart,
  User,
  X,
} from 'lucide-react';
import { useStore } from '@/components/providers/StoreProvider';
import { CURRENCY_META } from '@/lib/constants';
import type { StoreSettings, SupportedCurrency } from '@/lib/types';

export function StoreHeader({
  settingsOverride,
  onSelectSection,
}: {
  settingsOverride?: StoreSettings;
  onSelectSection?: (section: string) => void;
}) {
  const router = useRouter();
  const {
    settings: liveSettings,
    currency,
    setCurrency,
    user,
    isStaff,
    cartCount,
    setCartOpen,
    wishlist,
    searchQuery,
    setSearchQuery,
  } = useStore();

  const settings = settingsOverride || liveSettings;
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (onSelectSection) {
      onSelectSection('catalogo');
    } else {
      router.push(`/?buscar=${encodeURIComponent(searchQuery)}#catalogo`);
    }
    setMobileSearchOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 bg-white border-b border-slate-200 shadow-xs">
      {/* 1. Barra superior comercial compacta para España */}
      {settings.topAnnouncement && (
        <div className="bg-[#0B1B3A] text-white text-[11px] sm:text-xs py-1.5 px-3 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center">
          <span className="text-[#FACC15] font-bold">España · EUR (€):</span>
          {(() => {
            const cleaned = settings.topAnnouncement
              .replace(/\s*disponible\s+seg[uú]n\s+confirmaci[oó]n\s+log[ií]stica/gi, '')
              .trim();
            const parts = cleaned.split(/(pago contra reembolso)/i);
            return (
              <span className="inline-flex flex-wrap items-center justify-center gap-1.5">
                {parts.map((part, idx) =>
                  /^pago contra reembolso$/i.test(part) ? (
                    <span
                      key={idx}
                      className="inline-block bg-green-600 text-white font-extrabold uppercase tracking-wide px-2 py-0.5 rounded shadow-xs"
                    >
                      PAGO CONTRA REEMBOLSO
                    </span>
                  ) : part ? (
                    <span key={idx}>{part}</span>
                  ) : null,
                )}
              </span>
            );
          })()}
        </div>
      )}

      {/* 2. Header principal Mobile-First */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
        {/* Izquierda: Menú móvil + Logotipo oficial con carrito */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? 'Cerrar menú' : 'Abrir menú'}
            className="lg:hidden p-1.5 sm:p-2 -ml-1 rounded-lg text-[#0B1B3A] hover:bg-slate-100 cursor-pointer shrink-0"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          <Link
            href="/"
            className="flex items-center gap-2 sm:gap-2.5 shrink-0 whitespace-nowrap group"
          >
            {/* Emblema oficial inspirado en el logotipo de Todo En Uno Market */}
            <span className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-[#0B1B3A] via-[#102E63] to-[#0077FF] text-white flex items-center justify-center shadow-sm border border-[#0077FF]/30 shrink-0">
              <ShoppingCart className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
              <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-[#FF6B00] border-2 border-white" />
              <span className="absolute bottom-1 left-1 w-1.5 h-1.5 rounded-full bg-[#FACC15]" />
            </span>
            <span className="flex flex-col leading-none">
              <span className="text-sm sm:text-lg font-extrabold tracking-tight text-[#0B1B3A]">
                Todo En Uno <span className="text-[#0077FF]">Market</span>
              </span>
              <span className="hidden sm:block text-[10px] font-semibold text-[#FF6B00] tracking-wide mt-0.5">
                Compra Inteligente
              </span>
            </span>
          </Link>
        </div>

        {/* Centro: Navegación escritorio */}
        <nav className="hidden lg:flex items-center gap-5 text-sm font-semibold text-slate-700">
          <Link href="/" className="hover:text-[#0077FF] transition-colors whitespace-nowrap shrink-0">
            Inicio
          </Link>
          <Link
            href="/#categorias"
            className="hover:text-[#0077FF] transition-colors whitespace-nowrap shrink-0"
          >
            Categorías
          </Link>
          <Link
            href="/categoria/ofertas-especiales"
            className="hover:text-[#FF6B00] text-[#FF6B00] transition-colors whitespace-nowrap shrink-0"
          >
            Ofertas
          </Link>
          <Link
            href="/#novedades"
            className="hover:text-[#0077FF] transition-colors whitespace-nowrap shrink-0"
          >
            Novedades
          </Link>
          <Link
            href="/contacto"
            className="hover:text-[#0077FF] transition-colors whitespace-nowrap shrink-0"
          >
            Ayuda
          </Link>
        </nav>

        {/* Buscador escritorio */}
        <form
          onSubmit={handleSearchSubmit}
          className="hidden md:flex items-center flex-1 max-w-xs lg:max-w-sm relative"
        >
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar productos..."
            aria-label="Buscar productos"
            className="w-full h-9 pl-3.5 pr-9 rounded-lg border border-slate-200 bg-slate-50 text-sm text-[#0B1B3A] placeholder:text-slate-400 focus:outline-none focus:border-[#0077FF] focus:bg-white transition-colors"
          />
          <button
            type="submit"
            aria-label="Buscar"
            className="absolute right-2 text-slate-500 hover:text-[#0077FF] cursor-pointer p-1"
          >
            <Search className="w-4 h-4" />
          </button>
        </form>

        {/* Derecha: Divisa, Buscar móvil, Admin, Cuenta, Favoritos, Carrito */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-1 border border-slate-200 rounded-lg px-2 h-9 bg-slate-50">
            <Globe className="w-3.5 h-3.5 text-[#0077FF]" />
            <select
              aria-label="Selector de moneda"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as SupportedCurrency)}
              className="bg-transparent text-xs font-semibold text-[#0B1B3A] focus:outline-none cursor-pointer"
            >
              {(Object.keys(CURRENCY_META) as SupportedCurrency[]).map((code) => (
                <option key={code} value={code}>
                  {CURRENCY_META[code].countryLabel}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setMobileSearchOpen((v) => !v)}
            aria-label="Buscar"
            className="md:hidden p-2 rounded-lg text-[#0B1B3A] hover:bg-slate-100 cursor-pointer"
          >
            <Search className="w-5 h-5" />
          </button>

          {isStaff && (
            <Link
              href="/admin"
              title="Panel administrativo"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 h-9 rounded-lg bg-[#0B1B3A] text-white text-xs font-semibold hover:bg-[#142c5c] transition-colors whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#FF6B00]" />
              <span>Admin</span>
            </Link>
          )}

          <Link
            href="/mi-cuenta"
            aria-label="Mi cuenta"
            className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 h-9 rounded-lg text-sm font-medium text-[#0B1B3A] hover:bg-slate-100 transition-colors whitespace-nowrap"
          >
            <User className="w-4 h-4 text-slate-700" />
            <span className="hidden xl:inline">{user ? 'Mi cuenta' : 'Entrar'}</span>
          </Link>

          <Link
            href="/mi-cuenta?tab=favoritos"
            aria-label="Favoritos"
            className="relative p-2 rounded-lg text-[#0B1B3A] hover:bg-slate-100 transition-colors"
          >
            <Heart className="w-4 h-4 sm:w-5 sm:h-5" />
            {wishlist.length > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF6B00] text-white text-[10px] font-bold flex items-center justify-center font-mono">
                {wishlist.length}
              </span>
            )}
          </Link>

          <button
            type="button"
            onClick={() => setCartOpen(true)}
            aria-label="Abrir carrito"
            className="relative inline-flex items-center gap-1.5 px-2.5 sm:px-3 h-9 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-xs"
          >
            <ShoppingCart className="w-4 h-4" />
            <span className="hidden sm:inline">Carrito</span>
            <span className="min-w-[20px] h-5 px-1 rounded-full bg-white text-green-700 text-xs font-bold flex items-center justify-center font-mono">
              {cartCount}
            </span>
          </button>
        </div>
      </div>

      {/* Buscador móvil */}
      {mobileSearchOpen && (
        <div className="md:hidden px-3 pb-3 border-t border-slate-100 bg-white">
          <form onSubmit={handleSearchSubmit} className="flex gap-2 pt-2">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="¿Qué estás buscando hoy?"
              className="flex-1 h-10 px-3 rounded-lg border border-slate-200 text-sm text-[#0B1B3A] focus:outline-none focus:border-[#0077FF]"
            />
            <button
              type="submit"
              className="px-4 h-10 rounded-lg bg-[#0B1B3A] text-white text-sm font-semibold cursor-pointer"
            >
              Buscar
            </button>
          </form>
        </div>
      )}

      {/* Menú desplegable móvil */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-3 shadow-md">
          <nav className="flex flex-col gap-1.5 text-sm font-semibold text-[#0B1B3A]">
            <Link
              href="/"
              onClick={() => setMobileMenuOpen(false)}
              className="py-2.5 px-3 rounded-lg hover:bg-slate-50"
            >
              Inicio
            </Link>
            <Link
              href="/#categorias"
              onClick={() => setMobileMenuOpen(false)}
              className="py-2.5 px-3 rounded-lg hover:bg-slate-50"
            >
              Categorías
            </Link>
            <Link
              href="/categoria/ofertas-especiales"
              onClick={() => setMobileMenuOpen(false)}
              className="py-2.5 px-3 rounded-lg hover:bg-slate-50 text-[#FF6B00]"
            >
              Ofertas especiales
            </Link>
            <Link
              href="/#novedades"
              onClick={() => setMobileMenuOpen(false)}
              className="py-2.5 px-3 rounded-lg hover:bg-slate-50"
            >
              Novedades
            </Link>
            <Link
              href="/contacto"
              onClick={() => setMobileMenuOpen(false)}
              className="py-2.5 px-3 rounded-lg hover:bg-slate-50"
            >
              Atención al cliente
            </Link>
            <Link
              href="/mi-cuenta"
              onClick={() => setMobileMenuOpen(false)}
              className="py-2.5 px-3 rounded-lg hover:bg-slate-50"
            >
              Mi cuenta y Mis pedidos
            </Link>
            {isStaff && (
              <Link
                href="/admin"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 px-3 rounded-lg bg-[#0B1B3A] text-white font-semibold"
              >
                Panel administrativo
              </Link>
            )}
          </nav>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500">Divisa de visualización:</span>
            <select
              aria-label="Selector de moneda móvil"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as SupportedCurrency)}
              className="border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#0B1B3A]"
            >
              {(Object.keys(CURRENCY_META) as SupportedCurrency[]).map((code) => (
                <option key={code} value={code}>
                  {CURRENCY_META[code].countryLabel}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
    </header>
  );
}
