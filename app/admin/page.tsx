'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Database,
  Eye,
  FolderTree,
  LayoutDashboard,
  Lock,
  LogOut,
  Package,
  Plug,
  Settings,
  Shield,
  ShieldAlert,
  ShoppingBag,
  Users,
} from 'lucide-react';
import { useStore } from '@/components/providers/StoreProvider';
import { AdminDashboard } from '@/components/admin/AdminDashboard';
import { AdminCategories } from '@/components/admin/AdminCategories';
import { AdminCatalogAndImporter } from '@/components/admin/AdminCatalogAndImporter';
import { AdminOrdersAndDropea } from '@/components/admin/AdminOrdersAndDropea';
import { AdminDropeaIntegration } from '@/components/admin/AdminDropeaIntegration';
import { AdminCustomersPaymentsPromos } from '@/components/admin/AdminCustomersPaymentsPromos';
import { AdminLivePreview } from '@/components/admin/AdminLivePreview';
import { AdminSettingsAndStaff } from '@/components/admin/AdminSettingsAndStaff';
import { AdminBackupAndSecurity } from '@/components/admin/AdminBackupAndSecurity';
import {
  fetchAllCategoriesAdmin,
  fetchAllCustomersAdmin,
  fetchAllOrdersAdmin,
  fetchAllPaymentsAdmin,
  fetchAllProductsAdmin,
  fetchAllPromotionsAdmin,
  fetchDropeaConnectionState,
} from '@/lib/store-service';
import type {
  CategoryRecord,
  CustomerRecord,
  OrderRecord,
  PaymentRecord,
  ProductRecord,
  PromotionRecord,
  StaffRole,
} from '@/lib/types';

type AdminTab =
  | 'dashboard'
  | 'pedidos'
  | 'dropea'
  | 'catalogo'
  | 'categorias'
  | 'crm'
  | 'preview'
  | 'config'
  | 'backup';

const ROLE_LABELS: Record<StaffRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Administrador',
  order_manager: 'Gestor de Pedidos',
  product_manager: 'Gestor de Catálogo',
  employee: 'Empleado',
};

const TAB_CONFIG: Array<{
  id: AdminTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  allowedRoles: StaffRole[];
}> = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
    allowedRoles: ['super_admin', 'admin', 'order_manager', 'product_manager', 'employee'],
  },
  {
    id: 'pedidos',
    label: 'Pedidos y Dropea',
    icon: ShoppingBag,
    allowedRoles: ['super_admin', 'admin', 'order_manager', 'employee'],
  },
  {
    id: 'dropea',
    label: 'Integración Dropea',
    icon: Plug,
    allowedRoles: ['super_admin', 'admin', 'order_manager', 'product_manager'],
  },
  {
    id: 'catalogo',
    label: 'Catálogo e Importador',
    icon: Package,
    allowedRoles: ['super_admin', 'admin', 'product_manager', 'employee'],
  },
  {
    id: 'categorias',
    label: 'Categorías',
    icon: FolderTree,
    allowedRoles: ['super_admin', 'admin', 'product_manager'],
  },
  {
    id: 'crm',
    label: 'Clientes, Pagos y Promos',
    icon: Users,
    allowedRoles: ['super_admin', 'admin', 'order_manager'],
  },
  {
    id: 'preview',
    label: 'Previsualizar como cliente',
    icon: Eye,
    allowedRoles: ['super_admin', 'admin', 'product_manager'],
  },
  {
    id: 'config',
    label: 'Configuración y Equipo',
    icon: Settings,
    allowedRoles: ['super_admin', 'admin'],
  },
  {
    id: 'backup',
    label: 'Backup y Seguridad',
    icon: Database,
    allowedRoles: ['super_admin', 'admin'],
  },
];

function AdminConsoleInner() {
  const searchParams = useSearchParams();
  const {
    authReady,
    user,
    isStaff,
    staffRole,
    signIn,
    signOutUser,
    getIdToken,
    settings,
    categories: publicCategories,
    refreshStoreData,
  } = useStore();

  const [activeTab, setActiveTab] = useState<AdminTab>(() => {
    const sec = searchParams.get('section');
    if (sec === 'importar') return 'catalogo';
    if (sec === 'dropea') return 'dropea';
    if (sec === 'configuracion') return 'config';
    return 'dashboard';
  });
  const [previewProduct, setPreviewProduct] = useState<ProductRecord | null>(null);

  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [promotions, setPromotions] = useState<PromotionRecord[]>([]);
  const [hasFirestoreCategories, setHasFirestoreCategories] = useState(true);
  const [dropeaStoreId, setDropeaStoreId] = useState<number | null>(null);

  const reloadAdminData = useCallback(async () => {
    if (!authReady || !isStaff) return;
    setLoadingAdmin(true);
    try {
      const [ords, prods, cats, custs, pays, promos, dropeaConn] = await Promise.all([
        fetchAllOrdersAdmin().catch(() => []),
        fetchAllProductsAdmin().catch(() => []),
        fetchAllCategoriesAdmin().catch(() => []),
        fetchAllCustomersAdmin().catch(() => []),
        fetchAllPaymentsAdmin().catch(() => []),
        fetchAllPromotionsAdmin().catch(() => []),
        fetchDropeaConnectionState().catch(() => null),
      ]);
      setOrders(ords);
      setProducts(prods);
      setHasFirestoreCategories(cats.length > 0);
      setCategories(cats.length > 0 ? cats : publicCategories);
      setCustomers(custs);
      setPayments(pays);
      setPromotions(promos);
      setDropeaStoreId(dropeaConn?.dropeaStoreId ?? null);
      await refreshStoreData();
    } finally {
      setLoadingAdmin(false);
    }
  }, [authReady, isStaff, publicCategories, refreshStoreData]);

  useEffect(() => {
    if (!authReady || !isStaff) return;
    let active = true;
    const init = async () => {
      await Promise.resolve();
      if (!active) return;
      await reloadAdminData();
    };
    void init();
    return () => {
      active = false;
    };
  }, [authReady, isStaff, reloadAdminData]);

  const visibleTabs = useMemo(() => {
    if (!staffRole) return [];
    return TAB_CONFIG.filter((t) => t.allowedRoles.includes(staffRole));
  }, [staffRole]);

  const effectiveTab = useMemo<AdminTab>(() => {
    if (visibleTabs.some((t) => t.id === activeTab)) return activeTab;
    return visibleTabs[0]?.id || 'dashboard';
  }, [visibleTabs, activeTab]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-md h-48 rounded-2xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#0B1B3A] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl max-w-md w-full p-8 text-center space-y-5 shadow-2xl">
          <div className="w-14 h-14 rounded-full bg-blue-50 text-[#0077FF] flex items-center justify-center mx-auto">
            <Lock className="w-7 h-7" />
          </div>
          <div>
            <p className="text-xs font-bold text-[#FF6B00] uppercase tracking-wider">
              Acceso Restringido
            </p>
            <h1 className="text-2xl font-extrabold text-[#0B1B3A] mt-1">
              Panel Administrativo
            </h1>
            <p className="text-sm text-slate-600 mt-2">
              Inicia sesión con tu cuenta autorizada de Google para gestionar Todo En Uno Market.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signIn()}
            className="w-full py-3 px-6 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold transition-colors cursor-pointer"
          >
            Ingresar con Google
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-[#0B1B3A]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver a la tienda pública
          </Link>
        </div>
      </div>
    );
  }

  if (!isStaff || !staffRole) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-8 text-center space-y-5 shadow-sm">
          <div className="w-14 h-14 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-[#0B1B3A]">Acceso no autorizado</h1>
            <p className="text-sm text-slate-600 mt-2">
              La cuenta <strong>{user.email}</strong> no tiene permisos administrativos asignados.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
            <Link
              href="/"
              className="px-5 py-2.5 rounded-lg bg-[#0B1B3A] text-white text-xs font-semibold hover:bg-[#132954]"
            >
              Ir a la tienda
            </Link>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="px-5 py-2.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cambiar cuenta
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isSuperAdmin = staffRole === 'super_admin';

  return (
    <div className="min-h-screen bg-slate-50 text-[#0B1B3A] flex flex-col">
      {/* Barra superior privada */}
      <header className="bg-[#0B1B3A] text-white border-b border-slate-800 sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Shield className="w-6 h-6 text-[#FF6B00] shrink-0" />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-extrabold truncate">
                {settings.storeName} · Consola Admin
              </h1>
              <p className="text-[11px] text-slate-300 truncate">
                {user.email} · {ROLE_LABELS[staffRole]}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <Link
              href="/"
              className="px-3.5 py-2 rounded-lg border border-white/20 text-xs font-semibold hover:bg-white/10 inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Visualizar tienda</span>
              <span className="sm:hidden">Tienda</span>
            </Link>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-[1440px] w-full mx-auto flex-1 flex flex-col lg:flex-row">
        {/* Navegación lateral (escritorio) y barra horizontal (móvil) */}
        <aside className="lg:w-64 shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 p-3 lg:p-4">
          <nav className="flex lg:flex-col gap-1.5 overflow-x-auto pb-1 lg:pb-0">
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const active = effectiveTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0B1B3A] text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-[#0B1B3A]'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#FF6B00]' : ''}`} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Área de trabajo principal */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 min-w-0">
          {loadingAdmin && orders.length === 0 && products.length === 0 ? (
            <div className="space-y-4">
              <div className="h-24 rounded-2xl bg-white border border-slate-200 animate-pulse" />
              <div className="h-64 rounded-2xl bg-white border border-slate-200 animate-pulse" />
            </div>
          ) : (
            <>
              {effectiveTab === 'dashboard' && (
                <AdminDashboard
                  orders={orders}
                  products={products}
                  customers={customers}
                  payments={payments}
                  hasFirestoreCategories={hasFirestoreCategories}
                  onReloadAll={reloadAdminData}
                />
              )}

              {effectiveTab === 'pedidos' && (
                <AdminOrdersAndDropea
                  orders={orders}
                  getIdToken={getIdToken}
                  actorUid={user.uid}
                  actorEmail={user.email || ''}
                  onReload={reloadAdminData}
                />
              )}

              {effectiveTab === 'dropea' && (
                <AdminDropeaIntegration
                  orders={orders}
                  products={products}
                  settings={settings}
                  getIdToken={getIdToken}
                  actorUid={user.uid}
                  actorEmail={user.email || ''}
                  onReload={reloadAdminData}
                  onNavigateTab={(tab) => setActiveTab(tab)}
                />
              )}

              {effectiveTab === 'catalogo' && (
                <AdminCatalogAndImporter
                  products={products}
                  categories={categories}
                  dropeaStoreId={dropeaStoreId}
                  getIdToken={getIdToken}
                  actorUid={user.uid}
                  actorEmail={user.email || ''}
                  onReload={reloadAdminData}
                  onOpenPreviewProduct={(prod) => {
                    setPreviewProduct(prod);
                    setActiveTab('preview');
                  }}
                />
              )}

              {effectiveTab === 'categorias' && (
                <AdminCategories categories={categories} onReload={reloadAdminData} />
              )}

              {effectiveTab === 'crm' && (
                <AdminCustomersPaymentsPromos
                  customers={customers}
                  payments={payments}
                  orders={orders}
                  promotions={promotions}
                  getIdToken={getIdToken}
                  actorUid={user.uid}
                  actorEmail={user.email || ''}
                  onReload={reloadAdminData}
                />
              )}

              {effectiveTab === 'preview' && (
                <AdminLivePreview
                  publishedSettings={settings}
                  categories={categories}
                  allProducts={products}
                  initialProduct={previewProduct}
                  onPublishedAll={reloadAdminData}
                />
              )}

              {effectiveTab === 'config' && (
                <AdminSettingsAndStaff
                  settings={settings}
                  isSuperAdmin={isSuperAdmin}
                  actorUid={user.uid}
                  actorEmail={user.email || ''}
                  getIdToken={getIdToken}
                  onReload={reloadAdminData}
                />
              )}

              {effectiveTab === 'backup' && (
                <AdminBackupAndSecurity
                  isSuperAdmin={isSuperAdmin}
                  actorUid={user.uid}
                  actorEmail={user.email || ''}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export default function AdminPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="w-full max-w-md h-48 rounded-2xl bg-white border border-slate-200 animate-pulse" />
        </div>
      }
    >
      <AdminConsoleInner />
    </Suspense>
  );
}
