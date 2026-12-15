import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, PackageCheck, ShieldCheck, Truck } from 'lucide-react';
import { StoreHeader } from '@/components/StoreHeader';
import { CartDrawer } from '@/components/CartDrawer';
import { StoreFooter } from '@/components/StoreFooter';
import { SupportCenterSection } from '@/components/SupportCenterSection';

export const metadata: Metadata = {
  title: 'Atención al Cliente y Contacto',
  description:
    'Centro de ayuda de Todo En Uno Market España. Contacta por correo electrónico o WhatsApp para dudas sobre pedidos, envíos y devoluciones.',
};

export default function ContactPage() {
  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-[#0B1B3A]">
      <StoreHeader />
      <CartDrawer />

      <main className="flex-1">
        <section className="bg-[#0B1B3A] text-white py-8 sm:py-12 border-b border-slate-800">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Volver a la tienda
            </Link>
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight">
              Atención al Cliente — Todo En Uno Market España
            </h1>
            <p className="text-sm sm:text-base text-slate-200 max-w-2xl leading-relaxed">
              Nuestro equipo está disponible para ayudarte antes, durante y después de tu compra en
              España.
            </p>
          </div>
        </section>

        <SupportCenterSection showFloatingButton />

        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-2.5">
            <Truck className="w-6 h-6 text-[#0077FF]" />
            <h2 className="text-base font-bold text-[#0B1B3A]">Envíos en España</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Validamos tu código postal y te mantenemos informado sobre el estado de preparación y
              entrega desde Mi cuenta.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-2.5">
            <ShieldCheck className="w-6 h-6 text-green-600" />
            <h2 className="text-base font-extrabold uppercase tracking-wide text-green-700">
              PAGO CONTRA REEMBOLSO
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Pide ahora y paga cuando recibas tu pedido en tu domicilio, con precios claros en
              euros (€) y sin comisiones ocultas.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-2.5">
            <PackageCheck className="w-6 h-6 text-[#FF6B00]" />
            <h2 className="text-base font-bold text-[#0B1B3A]">Devoluciones y desistimiento</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Dispones de 14 días naturales tras la recepción para gestionar devoluciones conforme a
              la normativa española de consumo.
            </p>
          </div>
        </section>
      </main>

      <StoreFooter />
    </div>
  );
}
