'use client';

import React from 'react';
import { Clock, ExternalLink, Headphones, Mail, MessageCircle } from 'lucide-react';
import { SUPPORT_EMAIL_DEFAULT } from '@/lib/constants';
import { useStore } from '@/components/providers/StoreProvider';
import type { StoreSettings } from '@/lib/types';

export function SupportCenterSection({
  settingsOverride,
  compact = false,
  showFloatingButton = false,
}: {
  settingsOverride?: StoreSettings;
  compact?: boolean;
  showFloatingButton?: boolean;
}) {
  const { settings: liveSettings } = useStore();
  const settings = settingsOverride || liveSettings;

  const contactEmail = (settings.contactEmail || SUPPORT_EMAIL_DEFAULT).trim();
  const whatsappUrl = (settings.whatsappUrl || '').trim();
  const whatsappActive = Boolean(settings.whatsappEnabled && whatsappUrl);

  return (
    <>
      <section
        id="atencion-cliente"
        className={
          compact
            ? 'bg-white border border-slate-200 rounded-2xl p-5 sm:p-6'
            : 'bg-white border-y border-slate-200 py-10 sm:py-14'
        }
      >
        <div className={compact ? '' : 'max-w-7xl mx-auto px-4 sm:px-6'}>
          <div className="max-w-2xl mb-6 sm:mb-8">
            <p className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#0077FF] mb-1.5">
              <Headphones className="w-3.5 h-3.5" />
              Centro de Atención al Cliente
            </p>
            <h2 className="text-xl sm:text-3xl font-extrabold text-[#0B1B3A] tracking-tight">
              ¿NECESITAS AYUDA? ESTAMOS AQUÍ PARA TI
            </h2>
            <p className="text-sm sm:text-base text-slate-600 mt-1.5 leading-relaxed">
              Resolvemos tus dudas sobre productos, envíos en España, pagos contra reembolso o
              devoluciones de forma directa y transparente.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
            {/* Tarjeta de correo electrónico oficial */}
            <a
              href={`mailto:${contactEmail}?subject=${encodeURIComponent(
                'Consulta Todo En Uno Market España',
              )}`}
              className="group rounded-2xl border border-slate-200 bg-slate-50 hover:bg-white hover:border-[#0077FF] p-5 sm:p-6 transition-all shadow-xs hover:shadow-md flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="w-11 h-11 rounded-xl bg-[#0B1B3A] text-white flex items-center justify-center shrink-0 group-hover:bg-[#0077FF] transition-colors">
                    <Mail className="w-5 h-5" />
                  </div>
                  <span className="text-xs font-semibold text-[#0077FF] bg-blue-50 border border-blue-100 px-2.5 py-1 rounded-md">
                    Correo oficial
                  </span>
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-extrabold text-[#0B1B3A]">
                    Atención por correo electrónico
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                    Escríbenos para seguimiento de pedidos, consultas sobre productos o gestión de
                    garantías y devoluciones.
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200/80 flex items-center justify-between gap-3">
                <span className="text-sm font-bold text-[#0B1B3A] break-all">{contactEmail}</span>
                <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0B1B3A] group-hover:bg-[#0077FF] text-white text-xs font-bold shrink-0 transition-colors">
                  Enviar correo
                  <ExternalLink className="w-3.5 h-3.5" />
                </span>
              </div>
            </a>

            {/* Tarjeta moderna verde de WhatsApp */}
            {whatsappActive ? (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group rounded-2xl border border-green-600 bg-gradient-to-br from-green-600 to-green-700 text-white p-5 sm:p-6 transition-all shadow-sm hover:shadow-md flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="w-11 h-11 rounded-xl bg-white/15 border border-white/25 text-white flex items-center justify-center shrink-0">
                      <MessageCircle className="w-5 h-5" />
                    </div>
                    <span className="text-xs font-bold bg-white/15 border border-white/25 text-white px-2.5 py-1 rounded-md">
                      Canal activo
                    </span>
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-extrabold text-white">
                      Atención directa por WhatsApp
                    </h3>
                    <p className="text-xs sm:text-sm text-green-50 mt-1 leading-relaxed">
                      Habla directamente con nuestro equipo para consultar disponibilidad, envíos en
                      España o estado de tu compra.
                    </p>
                  </div>
                </div>

                <div className="pt-2 border-t border-white/20 flex items-center justify-between gap-3">
                  <span className="text-xs sm:text-sm font-semibold text-green-50">
                    Respuesta rápida en horario comercial
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-green-700 text-xs font-extrabold shrink-0 group-hover:bg-green-50 transition-colors">
                    Abrir WhatsApp
                    <ExternalLink className="w-3.5 h-3.5" />
                  </span>
                </div>
              </a>
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 sm:p-6 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="w-11 h-11 rounded-xl bg-green-600/15 text-green-700 flex items-center justify-center shrink-0">
                      <MessageCircle className="w-5 h-5" />
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-md">
                      <Clock className="w-3 h-3" />
                      En activación
                    </span>
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-extrabold text-[#0B1B3A]">
                      Canal oficial de WhatsApp
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                      Este botón se conectará al enlace oficial de WhatsApp en cuanto el equipo
                      administrativo complete su activación. Mientras tanto, te atendemos sin demora
                      en {contactEmail}.
                    </p>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200/80 flex items-center justify-between gap-3 text-xs text-slate-500">
                  <span>Atención prioritaria por correo electrónico</span>
                  <span className="font-semibold text-green-700">Próximamente</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Botón flotante discreto en móviles únicamente cuando el enlace oficial de WhatsApp esté activo */}
      {showFloatingButton && whatsappActive && (
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Contactar por WhatsApp"
          className="fixed bottom-4 right-4 z-30 md:hidden inline-flex items-center gap-2 px-3.5 py-2.5 rounded-full bg-green-600 hover:bg-green-700 text-white text-xs font-bold shadow-lg border border-white/20"
        >
          <MessageCircle className="w-4 h-4" />
          <span>WhatsApp</span>
        </a>
      )}
    </>
  );
}
