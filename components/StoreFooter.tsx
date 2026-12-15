'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Mail, MessageCircle, Shield, ShoppingCart, X } from 'lucide-react';
import { useStore } from '@/components/providers/StoreProvider';
import { DEFAULT_CATEGORIES, SUPPORT_EMAIL_DEFAULT } from '@/lib/constants';
import type { StoreSettings } from '@/lib/types';

export function StoreFooter({ settingsOverride }: { settingsOverride?: StoreSettings }) {
  const { settings: liveSettings, categories } = useStore();
  const settings = settingsOverride || liveSettings;
  const [policyModal, setPolicyModal] = useState<{ title: string; body: string } | null>(null);

  const displayCategories =
    categories.length > 0
      ? categories.filter((c) => c.active).sort((a, b) => a.order - b.order)
      : DEFAULT_CATEGORIES;

  const contactEmail = (settings.contactEmail || SUPPORT_EMAIL_DEFAULT).trim();
  const whatsappUrl = (settings.whatsappUrl || '').trim();
  const whatsappActive = Boolean(settings.whatsappEnabled && whatsappUrl);

  return (
    <footer className="bg-[#0B1B3A] text-slate-200 border-t border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
        <div className="space-y-3">
          <div className="flex items-center gap-2.5">
            <span className="relative w-9 h-9 rounded-xl bg-gradient-to-br from-[#102E63] to-[#0077FF] text-white flex items-center justify-center border border-white/15 shrink-0">
              <ShoppingCart className="w-4 h-4 text-white" />
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#FF6B00] border border-[#0B1B3A]" />
              <span className="absolute bottom-1 left-1 w-1.5 h-1.5 rounded-full bg-[#FACC15]" />
            </span>
            <div>
              <span className="text-base sm:text-lg font-extrabold text-white block leading-tight">
                {settings.storeName}
              </span>
              <span className="text-[11px] font-semibold text-[#FACC15] block">
                España · EUR (€)
              </span>
            </div>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">{settings.slogan}</p>
          <p className="text-xs text-slate-400 leading-relaxed">
            Mercado principal: España · Envíos nacionales ·{' '}
            <span className="inline-block font-extrabold uppercase tracking-wide text-[#4ADE80]">
              PAGO CONTRA REEMBOLSO
            </span>
            .
          </p>
        </div>

        <div>
          <h3 className="text-sm font-bold text-white mb-3">Categorías y Tienda</h3>
          <ul className="space-y-1.5 text-sm text-slate-300">
            <li>
              <Link href="/" className="hover:text-white transition-colors">
                Inicio
              </Link>
            </li>
            {displayCategories.slice(0, 6).map((cat) => (
              <li key={cat.id}>
                <Link href={`/categoria/${cat.slug}`} className="hover:text-white transition-colors">
                  {cat.name}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/mi-cuenta" className="hover:text-white transition-colors">
                Mi cuenta y Mis pedidos
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-bold text-white mb-3">Información Legal y Envíos</h3>
          <ul className="space-y-2 text-sm text-slate-300">
            <li>
              <button
                type="button"
                onClick={() =>
                  setPolicyModal({
                    title: 'Información de Envío en España',
                    body: settings.shippingInfo || '',
                  })
                }
                className="hover:text-white transition-colors cursor-pointer text-left"
              >
                Gastos y plazos de envío
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() =>
                  setPolicyModal({
                    title: 'Política de Devoluciones y Desistimiento',
                    body: settings.returnPolicy || '',
                  })
                }
                className="hover:text-white transition-colors cursor-pointer text-left"
              >
                Política de devoluciones
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() =>
                  setPolicyModal({
                    title: 'Aviso Legal',
                    body: settings.legalNotice || '',
                  })
                }
                className="hover:text-white transition-colors cursor-pointer text-left"
              >
                Aviso legal
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() =>
                  setPolicyModal({
                    title: 'Política de Privacidad (RGPD)',
                    body: settings.privacyPolicy || '',
                  })
                }
                className="hover:text-white transition-colors cursor-pointer text-left"
              >
                Política de privacidad
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() =>
                  setPolicyModal({
                    title: 'Política de Cookies',
                    body: settings.cookiesPolicy || '',
                  })
                }
                className="hover:text-white transition-colors cursor-pointer text-left"
              >
                Política de cookies
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() =>
                  setPolicyModal({
                    title: 'Condiciones Generales de Contratación',
                    body: settings.termsAndConditions || '',
                  })
                }
                className="hover:text-white transition-colors cursor-pointer text-left"
              >
                Condiciones de compra
              </button>
            </li>
          </ul>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-bold text-white mb-3">Atención al Cliente</h3>
          <a
            href={`mailto:${contactEmail}`}
            className="flex items-center gap-2 text-sm text-slate-300 hover:text-white break-all"
          >
            <Mail className="w-4 h-4 text-[#0077FF] shrink-0" />
            <span>{contactEmail}</span>
          </a>
          {whatsappActive && (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 text-sm text-green-300 hover:text-green-200 font-semibold"
            >
              <MessageCircle className="w-4 h-4 text-green-400 shrink-0" />
              <span>Atención por WhatsApp</span>
            </a>
          )}
          <div className="pt-1">
            <Link
              href="/contacto"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FACC15] hover:underline"
            >
              Ir al centro de ayuda
            </Link>
          </div>
          <div className="pt-2">
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors"
            >
              <Shield className="w-3.5 h-3.5" />
              <span>Acceso administrativo</span>
            </Link>
          </div>
        </div>
      </div>

      <div className="border-t border-slate-800/80 py-4 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-400 text-center sm:text-left">
          <p>
            © {new Date().getFullYear()} {settings.storeName} España. Todos los derechos reservados.
          </p>
          <p>Compra Inteligente, Todo en un Solo Lugar.</p>
        </div>
      </div>

      {policyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className="bg-white text-[#0B1B3A] rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-lg font-bold">{policyModal.title}</h4>
              <button
                type="button"
                onClick={() => setPolicyModal(null)}
                aria-label="Cerrar"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
              {policyModal.body}
            </p>
          </div>
        </div>
      )}
    </footer>
  );
}
