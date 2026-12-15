'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  Lock,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Truck,
} from 'lucide-react';
import { StoreHeader } from '@/components/StoreHeader';
import { CartDrawer } from '@/components/CartDrawer';
import { StoreFooter } from '@/components/StoreFooter';
import { useStore } from '@/components/providers/StoreProvider';
import {
  DROPEA_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  SPANISH_PROVINCES,
} from '@/lib/constants';
import { formatEurDirect } from '@/lib/currency';
import {
  createOrderInFirestore,
  fetchUserPrivateInfo,
  updateUserProfileAndAddress,
} from '@/lib/store-service';
import type { OrderItemSnapshot, PromotionRecord } from '@/lib/types';

function CheckoutInner() {
  const {
    authReady,
    user,
    userProfile,
    signIn,
    getIdToken,
    cart,
    cartSubtotalEur,
    clearCart,
    currency,
    formatMoney,
    promotions,
    settings,
  } = useStore();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [country] = useState('España');
  const [stateName, setStateName] = useState('Madrid');
  const [city, setCity] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [address, setAddress] = useState('');
  const [deliveryReference, setDeliveryReference] = useState('');

  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<PromotionRecord | null>(null);
  const [promoFeedback, setPromoFeedback] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmedReceipt, setConfirmedReceipt] = useState<{
    orderNumber: string;
    orderId: string;
    paymentStatusLabel: string;
    dropeaStatusLabel: string;
    dropeaNote?: string;
    totalEur: number;
  } | null>(null);

  const codAvailableForSpain = Boolean(settings.codEnabled && settings.dropeaSpainVerified);

  useEffect(() => {
    if (!authReady || !user) return;
    let active = true;
    fetchUserPrivateInfo(user.uid)
      .then((info) => {
        if (!active) return;
        setFullName((prev) => prev || userProfile?.displayName || user.displayName || '');
        setEmail((prev) => prev || user.email || '');
        if (!info) return;
        if (info.phone) setPhone((prev) => prev || info.phone || '');
        if (info.state && SPANISH_PROVINCES.includes(info.state)) setStateName(info.state);
        if (info.city) setCity((prev) => prev || info.city || '');
        if (info.postalCode) setPostalCode((prev) => prev || info.postalCode || '');
        if (info.address) setAddress((prev) => prev || info.address || '');
        if (info.deliveryReference) {
          setDeliveryReference((prev) => prev || info.deliveryReference || '');
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authReady, user, userProfile]);

  const discountEur = useMemo(() => {
    if (!appliedPromo) return 0;
    const minReq = appliedPromo.minOrderEur ?? 0;
    if (minReq > 0 && cartSubtotalEur < minReq) return 0;
    if (appliedPromo.discountType === 'percentage') {
      return Number(((cartSubtotalEur * appliedPromo.discountValue) / 100).toFixed(2));
    }
    return Math.min(cartSubtotalEur, appliedPromo.discountValue);
  }, [appliedPromo, cartSubtotalEur]);

  const shippingEur = 0;
  const totalEur = Math.max(1, Number((cartSubtotalEur - discountEur + shippingEur).toFixed(2)));

  const handleApplyPromo = () => {
    const code = promoInput.trim().toUpperCase();
    if (!code) return;
    const found = promotions.find((p) => p.active && p.code.toUpperCase() === code);
    if (!found) {
      setAppliedPromo(null);
      setPromoFeedback('El código introducido no existe o no está activo.');
      return;
    }
    const minReq = found.minOrderEur ?? 0;
    if (minReq > 0 && cartSubtotalEur < minReq) {
      setAppliedPromo(null);
      setPromoFeedback(`Este cupón requiere una compra mínima de ${formatEurDirect(minReq)}.`);
      return;
    }
    setAppliedPromo(found);
    setPromoFeedback(`Cupón ${found.code} aplicado: ${found.title}`);
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!user) {
      setErrorMsg('Inicia sesión para confirmar y proteger tu pedido.');
      return;
    }
    if (cart.length === 0) {
      setErrorMsg('Tu carrito está vacío.');
      return;
    }
    if (!codAvailableForSpain) {
      setErrorMsg(
        'El pago contra reembolso en España no está disponible temporalmente. Contacta con atención al cliente si necesitas ayuda.',
      );
      return;
    }
    if (!fullName.trim() || !phone.trim() || !city.trim() || !postalCode.trim() || !address.trim()) {
      setErrorMsg('Completa todos los campos obligatorios de entrega en España.');
      return;
    }

    setSubmitting(true);
    try {
      const idToken = await getIdToken();
      if (!idToken) throw new Error('No pudimos validar tu sesión.');

      await updateUserProfileAndAddress(user.uid, {
        displayName: fullName,
        email: email || user.email || '',
        phone,
        country,
        state: stateName,
        city,
        postalCode,
        address,
        deliveryReference,
      });

      // 0. Validar precios reales, stock y promociones en servidor (evita manipulación de importes en cliente)
      const validateRes = await fetch('/api/orders/validate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          items: cart.map((item) => ({
            productId: item.productId,
            variant: item.variant || '',
            quantity: item.quantity,
          })),
          promoCode: appliedPromo?.code || null,
        }),
      });
      const validated = await validateRes.json();
      if (!validateRes.ok || !validated?.ok || !Array.isArray(validated.items)) {
        throw new Error(
          validated?.error ||
            'No pudimos validar los precios o disponibilidad actual del carrito. Inténtalo de nuevo.',
        );
      }

      const orderItems: OrderItemSnapshot[] = validated.items as OrderItemSnapshot[];
      const verifiedSubtotalEur = Number(validated.subtotalEur);
      const verifiedDiscountEur = Number(validated.discountEur || 0);
      const verifiedShippingEur = Number(validated.shippingEur || 0);
      const verifiedTotalEur = Number(validated.totalEur);

      // 1. Guardar inmediatamente en Firestore antes de cualquier llamada externa
      const created = await createOrderInFirestore({
        userId: user.uid,
        customer: {
          fullName,
          email: email || user.email || '',
          phone,
          country,
          state: stateName,
          city,
          postalCode,
          address,
          deliveryReference,
        },
        items: orderItems,
        subtotalEur: verifiedSubtotalEur,
        discountEur: verifiedDiscountEur,
        shippingEur: verifiedShippingEur,
        totalEur: verifiedTotalEur,
        displayCurrency: currency,
        paymentMethod: 'cod',
        promoCode: (validated.promoCode as string | null) || null,
      });

      // 2. Intentar envío a cola pendiente PENDING en Dropea España (sin aprobación automática)
      let dropeaNote =
        'Tu pedido ha quedado registrado en Todo En Uno Market y pasará a revisión logística antes de expedirse.';
      let dropeaStatusLabel = DROPEA_STATUS_LABELS.pending_send;

      try {
        const dropeaRes = await fetch('/api/dropea', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            action: 'create-order',
            orderId: created.orderId,
            orderNumber: created.orderNumber,
            customerSnapshot: {
              fullName,
              email: email || user.email || '',
              phone,
              country,
              state: stateName,
              city,
              postalCode,
              address,
              deliveryReference,
            },
            items: orderItems,
          }),
        });
        const dropeaData = await dropeaRes.json();
        if (dropeaData?.ok) {
          dropeaStatusLabel = DROPEA_STATUS_LABELS.pending_dropea_approval;
          dropeaNote =
            'Tu pedido ha sido registrado correctamente en cola de revisión logística (pendiente de aprobación manual antes de expedirse).';
        } else {
          dropeaStatusLabel = DROPEA_STATUS_LABELS.requires_manual;
          dropeaNote =
            'Tu pedido se ha guardado correctamente. Nuestro equipo confirmará la entrega contra reembolso en tu código postal.';
        }
      } catch {
        dropeaStatusLabel = DROPEA_STATUS_LABELS.requires_manual;
      }

      clearCart();
      setConfirmedReceipt({
        orderId: created.orderId,
        orderNumber: created.orderNumber,
        paymentStatusLabel: PAYMENT_STATUS_LABELS.pending,
        dropeaStatusLabel,
        dropeaNote,
        totalEur,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No pudimos registrar tu pedido. Inténtalo de nuevo.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmedReceipt) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-10 sm:py-12">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center space-y-5 shadow-sm">
          <div className="w-14 h-14 rounded-full bg-green-50 text-green-600 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <div>
            <p className="text-xs font-semibold text-green-700 uppercase tracking-wider">
              Pedido registrado correctamente
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0B1B3A] mt-1">
              Pedido #{confirmedReceipt.orderNumber}
            </h1>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            {confirmedReceipt.dropeaNote ||
              'Tu pedido ha quedado guardado de forma segura en Todo En Uno Market.'}
          </p>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-left text-sm space-y-2">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Total a pagar al recibir</span>
              <span className="font-bold font-mono tabular-nums text-[#0B1B3A]">
                {formatEurDirect(confirmedReceipt.totalEur)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Forma de pago</span>
              <span className="font-extrabold uppercase tracking-wide text-green-700">
                PAGO CONTRA REEMBOLSO
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Estado del cobro</span>
              <span className="font-semibold text-[#0B1B3A]">
                {confirmedReceipt.paymentStatusLabel}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Estado logístico</span>
              <span className="font-semibold text-[#0B1B3A]">
                {confirmedReceipt.dropeaStatusLabel}
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
            <Link
              href="/mi-cuenta"
              className="px-6 py-3 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold transition-colors"
            >
              Ver en Mis pedidos
            </Link>
            <Link
              href="/"
              className="px-6 py-3 rounded-lg border border-slate-200 text-[#0B1B3A] text-sm font-semibold hover:bg-slate-50"
            >
              Seguir comprando
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
      <div className="mb-6 sm:mb-8">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0B1B3A]">Finalizar compra</h1>
        <p className="text-sm text-slate-600 mt-1">
          Completa tus datos de entrega en España. Pide ahora y paga cuando recibas tu pedido.
        </p>
      </div>

      {!authReady ? (
        <div className="h-64 rounded-2xl bg-white border border-slate-200 animate-pulse" />
      ) : !user ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 max-w-xl mx-auto text-center space-y-4">
          <Lock className="w-10 h-10 text-[#0077FF] mx-auto" />
          <h2 className="text-xl font-bold text-[#0B1B3A]">
            Inicia sesión para proteger tu pedido
          </h2>
          <p className="text-sm text-slate-600">
            Al acceder con tu cuenta, guardamos tu dirección de entrega en España de forma privada y
            podrás hacer seguimiento desde Mis pedidos.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void signIn()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold transition-colors cursor-pointer"
            >
              Continuar con Google
            </button>
            <Link
              href="/mi-cuenta"
              className="w-full sm:w-auto inline-flex items-center justify-center px-5 py-3 rounded-lg border border-slate-200 text-[#0B1B3A] text-sm font-semibold hover:bg-slate-50"
            >
              Entrar con correo y contraseña
            </Link>
          </div>
        </div>
      ) : cart.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center max-w-lg mx-auto space-y-4">
          <ShoppingBag className="w-12 h-12 text-slate-300 mx-auto" />
          <h2 className="text-xl font-bold text-[#0B1B3A]">Tu carrito está vacío</h2>
          <p className="text-sm text-slate-600">
            Añade productos al carrito antes de tramitar tu pedido.
          </p>
          <Link
            href="/"
            className="inline-flex items-center justify-center px-6 py-3 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold"
          >
            Ir al catálogo
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmitOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8">
          {/* Formulario de envío y pago contra reembolso */}
          <div className="lg:col-span-7 space-y-6">
            {errorMsg && (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
              <h2 className="text-lg font-bold text-[#0B1B3A] flex items-center gap-2">
                <Truck className="w-5 h-5 text-[#0077FF]" />
                Dirección de entrega en España
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nombre y apellidos *
                  </label>
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Nombre y apellidos completos"
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-[#0077FF]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Correo electrónico *
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm bg-slate-50 focus:outline-none focus:border-[#0077FF]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Teléfono móvil de contacto *
                  </label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Ej. 612 345 678"
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-[#0077FF]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">País</label>
                  <input
                    readOnly
                    value={country}
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm bg-slate-100 text-slate-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Provincia *
                  </label>
                  <select
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    className="w-full h-11 px-3 rounded-lg border border-slate-200 text-sm bg-white focus:outline-none focus:border-[#0077FF]"
                  >
                    {SPANISH_PROVINCES.map((prov) => (
                      <option key={prov} value={prov}>
                        {prov}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Localidad / Ciudad *
                  </label>
                  <input
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Ej. Madrid"
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-[#0077FF]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Código postal *
                  </label>
                  <input
                    required
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    placeholder="Ej. 28001"
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm font-mono focus:outline-none focus:border-[#0077FF]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Dirección y número (calle, portal, piso, puerta) *
                  </label>
                  <input
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Calle Gran Vía 45, 3º B"
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-[#0077FF]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Indicaciones de entrega (opcional)
                  </label>
                  <input
                    value={deliveryReference}
                    onChange={(e) => setDeliveryReference(e.target.value)}
                    placeholder="Portero, horario preferido o referencias para el repartidor"
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-[#0077FF]"
                  />
                </div>
              </div>
            </section>

            {/* Método de pago único: Pago contra reembolso verificado para España */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
              <h2 className="text-lg font-bold text-[#0B1B3A] flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-green-600" />
                Método de pago
              </h2>

              {codAvailableForSpain ? (
                <div className="p-4 rounded-xl border-2 border-green-600 bg-green-50/40">
                  <div className="flex items-start gap-3">
                    <input
                      type="radio"
                      name="paymentMethod"
                      checked
                      readOnly
                      className="mt-1 accent-green-600"
                    />
                    <div className="space-y-1">
                      <div className="inline-block px-2.5 py-0.5 rounded bg-green-600 text-white text-xs sm:text-sm font-extrabold uppercase tracking-wide">
                        PAGO CONTRA REEMBOLSO
                      </div>
                      <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                        Pide ahora y paga cuando recibas tu pedido en el domicilio indicado. Importe
                        exacto en euros: <strong>{formatEurDirect(totalEur)}</strong>.
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 space-y-2">
                  <p className="text-sm font-bold">
                    Verificación logística de España en curso
                  </p>
                  <p className="text-xs sm:text-sm leading-relaxed">
                    El método <strong className="uppercase">PAGO CONTRA REEMBOLSO</strong> está
                    en validación logística temporal para tu zona. Si necesitas asistencia con un
                    pedido, contacta con{' '}
                    <Link href="/contacto" className="font-bold text-[#0077FF] hover:underline">
                      Atención al cliente
                    </Link>
                    .
                  </p>
                </div>
              )}
            </section>
          </div>

          {/* Resumen del pedido */}
          <div className="lg:col-span-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5 lg:sticky lg:top-24">
              <h2 className="text-lg font-bold text-[#0B1B3A]">Resumen de tu pedido</h2>

              <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {cart.map((item) => (
                  <div
                    key={`${item.productId}_${item.variant || ''}`}
                    className="py-3 flex justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#0B1B3A] line-clamp-1">{item.name}</p>
                      <p className="text-xs text-slate-500">
                        Ud. {item.quantity}
                        {item.variant ? ` · ${item.variant}` : ''}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-[#0B1B3A] shrink-0">
                      {formatMoney(item.unitPriceEur * item.quantity)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Cupón */}
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-[#FF6B00]" />
                  ¿Tienes un código promocional?
                </label>
                <div className="flex gap-2">
                  <input
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value)}
                    placeholder="Código"
                    className="flex-1 h-10 px-3 rounded-lg border border-slate-200 text-sm uppercase font-mono focus:outline-none focus:border-[#0077FF]"
                  />
                  <button
                    type="button"
                    onClick={handleApplyPromo}
                    className="px-4 h-10 rounded-lg bg-[#0B1B3A] text-white text-xs font-semibold hover:bg-[#132954] cursor-pointer"
                  >
                    Aplicar
                  </button>
                </div>
                {promoFeedback && <p className="text-xs text-slate-600">{promoFeedback}</p>}
              </div>

              {/* Totales */}
              <div className="border-t border-slate-200 pt-4 space-y-2 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal ({currency})</span>
                  <span className="font-mono tabular-nums">{formatMoney(cartSubtotalEur)}</span>
                </div>
                {discountEur > 0 && (
                  <div className="flex justify-between text-green-700 font-medium">
                    <span>Descuento ({appliedPromo?.code})</span>
                    <span className="font-mono tabular-nums">-{formatMoney(discountEur)}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>Gastos de envío</span>
                  <span>Confirmados antes del despacho</span>
                </div>
                <div className="flex justify-between text-lg font-extrabold text-[#0B1B3A] pt-2 border-t border-slate-100">
                  <span>Total ({currency})</span>
                  <span className="font-mono tabular-nums">{formatMoney(totalEur)}</span>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
                  <div>
                    Importe oficial al recibir:{' '}
                    <strong className="text-[#0B1B3A]">
                      {formatEurDirect(totalEur)} (EUR contra reembolso)
                    </strong>
                  </div>
                  {stateName && city && (
                    <div className="text-slate-500">
                      Entrega prevista en: {city}, {stateName} ({postalCode || 'CP pendiente'})
                    </div>
                  )}
                </div>
              </div>

              {/* Botón verde obligatorio de conversión */}
              <button
                type="submit"
                disabled={submitting || !codAvailableForSpain}
                className="w-full py-3.5 px-6 rounded-lg bg-green-600 hover:bg-green-700 text-white text-base font-bold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-sm flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-5 h-5" />
                {submitting ? 'Registrando pedido...' : 'Confirmar pedido contra reembolso'}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <StoreHeader />
      <CartDrawer />
      <main className="flex-1">
        <Suspense
          fallback={
            <div className="max-w-7xl mx-auto px-4 py-12">
              <div className="h-72 rounded-2xl bg-white border border-slate-200 animate-pulse" />
            </div>
          }
        >
          <CheckoutInner />
        </Suspense>
      </main>
      <StoreFooter />
    </div>
  );
}
