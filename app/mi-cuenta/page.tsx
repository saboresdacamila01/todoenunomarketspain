'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  Heart,
  LogOut,
  Mail,
  Package,
  Shield,
  User,
} from 'lucide-react';
import { StoreHeader } from '@/components/StoreHeader';
import { CartDrawer } from '@/components/CartDrawer';
import { StoreFooter } from '@/components/StoreFooter';
import { ProductCard } from '@/components/ProductCard';
import { SupportCenterSection } from '@/components/SupportCenterSection';
import { useStore } from '@/components/providers/StoreProvider';
import {
  DROPEA_STATUS_LABELS,
  INTERNAL_ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  SPANISH_PROVINCES,
} from '@/lib/constants';
import { formatEurDirect } from '@/lib/currency';
import {
  registerWithEmail,
  requestPasswordReset,
  resendVerificationEmail,
  signInWithEmail,
} from '@/lib/firebase';
import {
  fetchCustomerOrders,
  fetchUserPrivateInfo,
  updateUserProfileAndAddress,
} from '@/lib/store-service';
import type { OrderRecord } from '@/lib/types';

function mapFirebaseAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code: string }).code) : '';
  if (code.includes('invalid-credential') || code.includes('wrong-password')) {
    return 'Correo o contraseña incorrectos. Verifica tus datos.';
  }
  if (code.includes('user-not-found')) {
    return 'No existe ninguna cuenta registrada con ese correo.';
  }
  if (code.includes('email-already-in-use')) {
    return 'Este correo electrónico ya está registrado. Inicia sesión o recupera tu contraseña.';
  }
  if (code.includes('weak-password')) {
    return 'La contraseña debe tener al menos 6 caracteres.';
  }
  if (code.includes('operation-not-allowed')) {
    return 'El acceso con correo y contraseña aún no está habilitado en Firebase Authentication. Usa "Continuar con Google" o actívalo en la consola de Firebase.';
  }
  if (code.includes('too-many-requests')) {
    return 'Demasiados intentos seguidos. Espera unos minutos antes de volver a intentarlo.';
  }
  return err instanceof Error ? err.message : 'No se pudo completar el acceso.';
}

function AccountInner() {
  const searchParams = useSearchParams();
  const initialTab =
    searchParams.get('tab') === 'favoritos'
      ? 'favoritos'
      : searchParams.get('tab') === 'perfil'
        ? 'perfil'
        : 'pedidos';

  const {
    authReady,
    user,
    userProfile,
    isStaff,
    signIn,
    signOutUser,
    products,
    wishlist,
  } = useStore();

  const [selectedTab, setSelectedTab] = useState<'pedidos' | 'perfil' | 'favoritos' | null>(null);
  const activeTab = selectedTab ?? initialTab;
  const setActiveTab = (tab: 'pedidos' | 'perfil' | 'favoritos') => setSelectedTab(tab);

  const [authMode, setAuthMode] = useState<'login' | 'register' | 'reset'>('login');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [verificationSent, setVerificationSent] = useState(false);

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);

  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [stateName, setStateName] = useState('Madrid');
  const [city, setCity] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [address, setAddress] = useState('');
  const [deliveryReference, setDeliveryReference] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSavedMsg, setProfileSavedMsg] = useState('');

  useEffect(() => {
    if (!authReady || !user) return;
    let active = true;
    const loadAccount = async () => {
      await Promise.resolve();
      if (!active) return;
      setDisplayName(userProfile?.displayName || user.displayName || '');
      setOrdersLoading(true);
      try {
        const [ords, info] = await Promise.all([
          fetchCustomerOrders(user.uid).catch(() => []),
          fetchUserPrivateInfo(user.uid).catch(() => null),
        ]);
        if (!active) return;
        setOrders(ords);
        if (info) {
          setPhone(info.phone || '');
          if (info.state && SPANISH_PROVINCES.includes(info.state)) setStateName(info.state);
          setCity(info.city || '');
          setPostalCode(info.postalCode || '');
          setAddress(info.address || '');
          setDeliveryReference(info.deliveryReference || '');
        }
      } finally {
        if (active) setOrdersLoading(false);
      }
    };
    void loadAccount();
    return () => {
      active = false;
    };
  }, [authReady, user, userProfile]);

  const wishlistProducts = useMemo(
    () => products.filter((p) => wishlist.includes(p.id)),
    [products, wishlist],
  );

  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');
    setAuthBusy(true);
    try {
      if (authMode === 'login') {
        await signInWithEmail(authEmail, authPassword);
      } else if (authMode === 'register') {
        if (!authName.trim()) {
          throw new Error('Introduce tu nombre y apellidos.');
        }
        await registerWithEmail(authEmail, authPassword, authName);
        setAuthNotice('Cuenta creada. Revisa tu bandeja para verificar tu correo electrónico.');
      } else {
        await requestPasswordReset(authEmail);
        setAuthNotice('Te hemos enviado un enlace de recuperación a tu correo electrónico.');
      }
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (!user) return;
    try {
      await resendVerificationEmail(user);
      setVerificationSent(true);
    } catch {
      // ignore rate limit errors
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingProfile(true);
    setProfileSavedMsg('');
    try {
      await updateUserProfileAndAddress(user.uid, {
        displayName: displayName || user.displayName || 'Cliente',
        email: user.email || '',
        phone,
        country: 'España',
        state: stateName,
        city,
        postalCode,
        address,
        deliveryReference,
      });
      setProfileSavedMsg('Tus datos y dirección en España se han guardado correctamente.');
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
      {!authReady ? (
        <div className="h-64 rounded-2xl bg-white border border-slate-200 animate-pulse" />
      ) : !user ? (
        <div className="max-w-md mx-auto bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5 shadow-sm">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-full bg-blue-50 text-[#0077FF] flex items-center justify-center mx-auto">
              <User className="w-6 h-6" />
            </div>
            <h1 className="text-2xl font-extrabold text-[#0B1B3A]">Mi cuenta</h1>
            <p className="text-sm text-slate-600">
              Consulta tus pedidos, guarda tu dirección en España y gestiona tus favoritos.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void signIn()}
            className="w-full py-3 px-5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold transition-colors cursor-pointer"
          >
            Continuar con Google
          </button>

          <div className="relative flex items-center justify-center">
            <span className="w-full border-t border-slate-200" />
            <span className="px-3 bg-white text-xs text-slate-400 whitespace-nowrap">
              o accede con correo
            </span>
            <span className="w-full border-t border-slate-200" />
          </div>

          <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-lg text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError('');
                setAuthNotice('');
              }}
              className={`py-2 rounded-md cursor-pointer ${
                authMode === 'login' ? 'bg-white text-[#0B1B3A] shadow-2xs' : 'text-slate-600'
              }`}
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('register');
                setAuthError('');
                setAuthNotice('');
              }}
              className={`py-2 rounded-md cursor-pointer ${
                authMode === 'register' ? 'bg-white text-[#0B1B3A] shadow-2xs' : 'text-slate-600'
              }`}
            >
              Crear cuenta
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('reset');
                setAuthError('');
                setAuthNotice('');
              }}
              className={`py-2 rounded-md cursor-pointer ${
                authMode === 'reset' ? 'bg-white text-[#0B1B3A] shadow-2xs' : 'text-slate-600'
              }`}
            >
              Recuperar
            </button>
          </div>

          {authError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          {authNotice && (
            <div className="p-3 rounded-lg bg-green-50 border border-green-200 text-green-800 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authNotice}</span>
            </div>
          )}

          <form onSubmit={handleEmailAuthSubmit} className="space-y-3">
            {authMode === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nombre y apellidos
                </label>
                <input
                  required
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  placeholder="Tu nombre completo"
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-[#0077FF]"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Correo electrónico
              </label>
              <input
                type="email"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="nombre@correo.es"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-[#0077FF]"
              />
            </div>
            {authMode !== 'reset' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Contraseña
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-[#0077FF]"
                />
              </div>
            )}
            <button
              type="submit"
              disabled={authBusy}
              className="w-full py-2.5 px-4 rounded-lg bg-[#0B1B3A] hover:bg-[#132954] text-white text-sm font-bold transition-colors cursor-pointer disabled:opacity-60"
            >
              {authBusy
                ? 'Procesando...'
                : authMode === 'login'
                  ? 'Iniciar sesión'
                  : authMode === 'register'
                    ? 'Registrarme'
                    : 'Enviar enlace de recuperación'}
            </button>
          </form>

          <p className="text-[11px] text-slate-500 text-center">
            Autenticación segura mediante Firebase. Tus datos personales están protegidos.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {!user.emailVerified && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2">
                <Mail className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <span>
                  Tu correo electrónico aún no está verificado. Confírmalo desde tu bandeja de
                  entrada para reforzar la seguridad de tu cuenta.
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleResendVerification()}
                disabled={verificationSent}
                className="px-3.5 py-1.5 rounded-lg bg-amber-800 text-white text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-60"
              >
                {verificationSent ? 'Correo reenviado' : 'Reenviar verificación'}
              </button>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-[#0B1B3A]">
                Hola, {userProfile?.displayName || user.displayName || 'cliente'}
              </h1>
              <p className="text-sm text-slate-500">{user.email}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {isStaff && (
                <Link
                  href="/admin"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0B1B3A] text-white text-xs font-semibold hover:bg-[#142c5c]"
                >
                  <Shield className="w-4 h-4 text-[#FF6B00]" />
                  Panel administrativo
                </Link>
              )}
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Cerrar sesión
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 border-b border-slate-200 pb-2 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('pedidos')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer whitespace-nowrap ${
                activeTab === 'pedidos'
                  ? 'bg-[#0B1B3A] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Package className="w-4 h-4" />
              Mis pedidos ({orders.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('perfil')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer whitespace-nowrap ${
                activeTab === 'perfil'
                  ? 'bg-[#0B1B3A] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <User className="w-4 h-4" />
              Mis datos y dirección
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('favoritos')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer whitespace-nowrap ${
                activeTab === 'favoritos'
                  ? 'bg-[#0B1B3A] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Heart className="w-4 h-4" />
              Favoritos ({wishlistProducts.length})
            </button>
          </div>

          {activeTab === 'pedidos' && (
            <div className="space-y-4">
              {ordersLoading ? (
                <div className="h-40 rounded-xl bg-white border border-slate-200 animate-pulse" />
              ) : orders.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center space-y-3">
                  <Package className="w-10 h-10 text-slate-300 mx-auto" />
                  <h2 className="text-lg font-bold text-[#0B1B3A]">
                    Aún no tienes pedidos registrados
                  </h2>
                  <p className="text-sm text-slate-500">
                    Cuando realices tu primera compra en España aparecerá aquí con su estado.
                  </p>
                  <Link
                    href="/"
                    className="inline-flex px-5 py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold"
                  >
                    Explorar tienda
                  </Link>
                </div>
              ) : (
                orders.map((ord) => (
                  <div
                    key={ord.id}
                    className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <p className="text-xs text-slate-500 font-mono">
                          Pedido #{ord.orderNumber}
                        </p>
                        <p className="text-sm font-bold text-[#0B1B3A]">
                          {INTERNAL_ORDER_STATUS_LABELS[ord.internalStatus] || ord.internalStatus}
                        </p>
                      </div>
                      <div className="text-left sm:text-right">
                        <p className="text-base font-extrabold text-[#0B1B3A] font-mono tabular-nums">
                          {formatEurDirect(ord.totalEur)}
                        </p>
                        <p className="text-xs text-slate-500">
                          Pago contra reembolso ·{' '}
                          {PAYMENT_STATUS_LABELS[ord.paymentStatus] || ord.paymentStatus}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2 text-sm">
                      {ord.items.map((item, i) => (
                        <div key={i} className="flex justify-between gap-4">
                          <span className="text-slate-700">
                            {item.quantity}x {item.name}
                            {item.variant ? ` (${item.variant})` : ''}
                          </span>
                          <span className="font-mono tabular-nums text-[#0B1B3A]">
                            {formatEurDirect(item.lineTotalEur)}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex flex-wrap justify-between gap-2 text-xs text-slate-500">
                      <span>
                        Entrega: {ord.customerSnapshot.address}, {ord.customerSnapshot.city},{' '}
                        {ord.customerSnapshot.state} ({ord.customerSnapshot.postalCode})
                      </span>
                      <span>
                        Logística: {DROPEA_STATUS_LABELS[ord.dropeaStatus] || ord.dropeaStatus}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'perfil' && (
            <form
              onSubmit={handleSaveProfile}
              className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4 max-w-2xl"
            >
              <h2 className="text-lg font-bold text-[#0B1B3A]">
                Datos personales y dirección en España
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nombre y apellidos
                  </label>
                  <input
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Teléfono móvil
                  </label>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Ej. 612 345 678"
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Provincia (España)
                  </label>
                  <select
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    className="w-full h-11 px-3 rounded-lg border border-slate-200 text-sm bg-white"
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
                    Localidad / Ciudad
                  </label>
                  <input
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Código postal
                  </label>
                  <input
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    placeholder="28001"
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Dirección de entrega
                  </label>
                  <input
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Indicaciones de entrega
                  </label>
                  <input
                    value={deliveryReference}
                    onChange={(e) => setDeliveryReference(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-200 text-sm"
                  />
                </div>
              </div>

              {profileSavedMsg && (
                <p className="text-xs text-green-700 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  {profileSavedMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={savingProfile}
                className="px-6 py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold cursor-pointer disabled:opacity-60"
              >
                {savingProfile ? 'Guardando...' : 'Guardar cambios'}
              </button>
            </form>
          )}

          {activeTab === 'favoritos' && (
            <div>
              {wishlistProducts.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
                  <Heart className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                  <p className="text-sm text-slate-600">
                    Todavía no tienes productos guardados en favoritos.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  {wishlistProducts.map((p) => (
                    <ProductCard key={p.id} product={p} />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <SupportCenterSection compact />
    </div>
  );
}

export default function MyAccountPage() {
  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <StoreHeader />
      <CartDrawer />
      <main className="flex-1">
        <Suspense
          fallback={
            <div className="max-w-6xl mx-auto px-4 py-12">
              <div className="h-64 rounded-2xl bg-white border border-slate-200 animate-pulse" />
            </div>
          }
        >
          <AccountInner />
        </Suspense>
      </main>
      <StoreFooter />
    </div>
  );
}
