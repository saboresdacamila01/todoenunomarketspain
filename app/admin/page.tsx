'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  BarChart3,
  ExternalLink,
  Eye,
  FolderTree,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  PackageSearch,
  Plug,
  Settings,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Truck,
  UserCheck,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import { STAFF_ROLE_LABELS } from '@/lib/constants';
import { useStore } from '@/components/providers/StoreProvider';
import { AdminLoginScreen } from '@/components/admin/AdminLoginScreen';
import { AdminDashboard } from '@/components/admin/AdminDashboard';
import { AdminCategories } from '@/components/admin/AdminCategories';
import { AdminCatalogAndImporter } from '@/components/admin/AdminCatalogAndImporter';
import { AdminOrdersAndDropea } from '@/components/admin/AdminOrdersAndDropea';
import { AdminDropeaIntegration } from '@/components/admin/AdminDropeaIntegration';
import { AdminCustomersPaymentsPromos } from '@/components/admin/AdminCustomersPaymentsPromos';
import { AdminInventorySection } from '@/components/admin/AdminInventorySection';
import { AdminShipmentsSection } from '@/components/admin/AdminShipmentsSection';
import { AdminIncidentsSection } from '@/components/admin/AdminIncidentsSection';
import { AdminAnalyticsSection } from '@/components/admin/AdminAnalyticsSection';
import { AdminUsersPermissions } from '@/components/admin/AdminUsersPermissions';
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
  | 'productos'
  | 'categorias'
  | 'importador'
  | 'pedidos'
  | 'clientes'
  | 'inventario'
  | 'envios'
  | 'incidencias'
  | 'estadisticas'
  | 'dropea'
  | 'usuarios'
  | 'configuracion'
  | 'seguridad'
  | 'preview';

const TAB_CONFIG: Array<{
  id: Exclude<AdminTab, 'preview'>;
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
    id: 'productos',
    label: 'Productos',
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
    id: 'importador',
    label: 'Importar productos desde Dropea',
    icon: PackageSearch,
    allowedRoles: ['super_admin', 'admin', 'product_manager'],
  },
  {
    id: 'pedidos',
    label: 'Pedidos',
    icon: ShoppingBag,
    allowedRoles: ['super_admin', 'admin', 'order_manager', 'employee'],
  },
  {
    id: 'clientes',
    label: 'Clientes',
    icon: Users,
    allowedRoles: ['super_admin', 'admin', 'order_manager'],
  },
  {
    id: 'inventario',
    label: 'Inventario',
    icon: Warehouse,
    allowedRoles: ['super_admin', 'admin', 'product_manager', 'employee'],
  },
  {
    id: 'envios',
    label: 'Envíos y entregas',
    icon: Truck,
    allowedRoles: ['super_admin', 'admin', 'order_manager', 'employee'],
  },
  {
    id: 'incidencias',
    label: 'Incidencias',
    icon: AlertTriangle,
    allowedRoles: ['super_admin', 'admin', 'order_manager'],
  },
  {
    id: 'estadisticas',
    label: 'Estadísticas',
    icon: BarChart3,
    allowedRoles: ['super_admin', 'admin', 'order_manager', 'product_manager'],
  },
  {
    id: 'dropea',
    label: 'Integración con Dropea',
    icon: Plug,
    allowedRoles: ['super_admin', 'admin', 'order_manager', 'product_manager'],
  },
  {
    id: 'usuarios',
    label: 'Usuarios y permisos',
    icon: UserCheck,
    allowedRoles: ['super_admin', 'admin'],
  },
  {
    id: 'configuracion',
    label: 'Configuración',
    icon: Settings,
    allowedRoles: ['super_admin', 'admin'],
  },
  {
    id: 'seguridad',
    label: 'Seguridad y acceso',
    icon: ShieldCheck,
    allowedRoles: ['super_admin', 'admin'],
  },
];

function resolveInitialTab(sec: string | null): AdminTab {
  if (!sec) return 'dashboard';
  if (sec === 'importar' || sec === 'importador') return 'importador';
  if (sec === 'catalogo' || sec === 'productos') return 'productos';
  if (sec === 'dropea') return 'dropea';
  if (sec === 'config' || sec === 'configuracion') return 'configuracion';
  if (sec === 'backup' || sec === 'seguridad') return 'seguridad';
  if (sec === 'crm' || sec === 'clientes') return 'clientes';
  if (sec === 'pedidos') return 'pedidos';
  if (sec === 'categorias') return 'categorias';
  if (sec === 'inventario') return 'inventario';
  if (sec === 'envios') return 'envios';
  if (sec === 'incidencias') return 'incidencias';
  if (sec === 'estadisticas') return 'estadisticas';
  if (sec === 'usuarios') return 'usuarios';
  if (sec === 'preview') return 'preview';
  return 'dashboard';
}

function AdminConsoleInner() {
  const searchParams = useSearchParams();
  const {
    authReady,
    user,
    isStaff,
    staffRole,
    signOutUser,
    getIdToken,
    settings,
    categories: publicCategories,
    refreshStoreData,
  } = useStore();

  const [activeTab, setActiveTab] = useState<AdminTab>(() =>
    resolveInitialTab(searchParams.get('section')),
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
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
    if (
      activeTab === 'preview' &&
      staffRole &&
      ['super_admin', 'admin', 'product_manager'].includes(staffRole)
    ) {
      return 'preview';
    }
    if (visibleTabs.some((t) => t.id === activeTab)) return activeTab;
    return visibleTabs[0]?.id || 'dashboard';
  }, [visibleTabs, activeTab, staffRole]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-md h-48 rounded-2xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  if (!user || !isStaff || !staffRole) {
    return <AdminLoginScreen />;
  }

  const isSuperAdmin = staffRole === 'super_admin';
  const canPreview = ['super_admin', 'admin', 'product_manager'].includes(staffRole);

  const selectTab = (tab: AdminTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-[#0B1B3A] flex flex-col">
      {/* Barra superior privada */}
      <header className="bg-[#0B1B3A] text-white border-b border-slate-800 sticky top-0 z-30">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((p) => !p)}
              aria-label="Abrir menú lateral"
              className="lg:hidden p-2 rounded-lg border border-white/20 hover:bg-white/10 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <Shield className="w-6 h-6 text-[#FF6B00] shrink-0 hidden sm:block" />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-extrabold truncate">
                {settings.storeName} · Administración
              </h1>
              <p className="text-[11px] text-slate-300 truncate">
                {user.email} · {STAFF_ROLE_LABELS[staffRole]}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canPreview && (
              <button
                type="button"
                onClick={() => selectTab('preview')}
                className={`px-3 py-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  effectiveTab === 'preview'
                    ? 'bg-[#0077FF] border-[#0077FF] text-white'
                    : 'border-white/20 hover:bg-white/10 text-white'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Previsualizar como cliente</span>
              </button>
            )}
            <Link
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-2 rounded-lg border border-white/20 text-xs font-semibold hover:bg-white/10 inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Tienda pública</span>
            </Link>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Cerrar sesión</span>
            </button>
          </div>
        </div>
      </header>

      {/* Menú lateral móvil desplegable */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 top-16 z-20 bg-black/50">
          <aside className="w-72 max-w-[85vw] h-full bg-white border-r border-slate-200 p-4 overflow-y-auto space-y-1">
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const active = effectiveTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => selectTab(tab.id)}
                  className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0B1B3A] text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-[#0B1B3A]'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#FF6B00]' : ''}`} />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </aside>
        </div>
      )}

      <div className="max-w-[1600px] w-full mx-auto flex-1 flex">
        {/* Barra lateral fija en escritorio */}
        <aside className="hidden lg:block w-72 shrink-0 bg-white border-r border-slate-200 p-4">
          <nav className="space-y-1 sticky top-20">
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const active = effectiveTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => selectTab(tab.id)}
                  className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0B1B3A] text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-[#0B1B3A]'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#FF6B00]' : ''}`} />
                  <span className="truncate">{tab.label}</span>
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

              {effectiveTab === 'productos' && (
                <AdminCatalogAndImporter
                  key="productos"
                  products={products}
                  categories={categories}
                  dropeaStoreId={dropeaStoreId}
                  viewMode="productos"
                  getIdToken={getIdToken}
                  actorUid={user.uid}
                  actorEmail={user.email || ''}
                  onReload={reloadAdminData}
                  onOpenPreviewProduct={(prod) => {
                    setPreviewProduct(prod);
                    selectTab('preview');
                  }}
                  onSwitchMode={(mode) => selectTab(mode)}
                />
              )}

              {effectiveTab === 'categorias' && (
                <AdminCategories categories={categories} onReload={reloadAdminData} />
              )}

              {effectiveTab === 'importador' && (
                <AdminCatalogAndImporter
                  key="importador"
                  products={products}
                  categories={categories}
                  dropeaStoreId={dropeaStoreId}
                  viewMode="importador"
                  getIdToken={getIdToken}
                  actorUid={user.uid}
                  actorEmail={user.email || ''}
                  onReload={reloadAdminData}
                  onOpenPreviewProduct={(prod) => {
                    setPreviewProduct(prod);
                    selectTab('preview');
                  }}
                  onSwitchMode={(mode) => selectTab(mode)}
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

              {effectiveTab === 'clientes' && (
                <AdminCustomersPaymentsPromos
                  customers={customers}
                  payments={payments}
                  orders={orders}
                  promotions={promotions}
                  initialSubTab="clientes"
                  getIdToken={getIdToken}
                  actorUid={user.uid}
                  actorEmail={user.email || ''}
                  onReload={reloadAdminData}
                />
              )}

              {effectiveTab === 'inventario' && (
                <AdminInventorySection
                  products={products}
                  dropeaStoreId={dropeaStoreId}
                  getIdToken={getIdToken}
                  actorUid={user.uid}
                  actorEmail={user.email || ''}
                  onReload={reloadAdminData}
                  onNavigateTab={(tab) => selectTab(tab)}
                />
              )}

              {effectiveTab === 'envios' && (
                <AdminShipmentsSection
                  orders={orders}
                  getIdToken={getIdToken}
                  actorUid={user.uid}
                  actorEmail={user.email || ''}
                  onReload={reloadAdminData}
                />
              )}

              {effectiveTab === 'incidencias' && (
                <AdminIncidentsSection
                  orders={orders}
                  getIdToken={getIdToken}
                  onNavigateTab={(tab) => selectTab(tab)}
                />
              )}

              {effectiveTab === 'estadisticas' && (
                <AdminAnalyticsSection
                  orders={orders}
                  products={products}
                  customers={customers}
                  payments={payments}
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
                  onNavigateTab={(tab) => selectTab(tab)}
                />
              )}

              {effectiveTab === 'usuarios' && (
                <AdminUsersPermissions
                  isSuperAdmin={isSuperAdmin}
                  actorUid={user.uid}
                  actorEmail={user.email || ''}
                />
              )}

              {effectiveTab === 'configuracion' && (
                <AdminSettingsAndStaff
                  settings={settings}
                  isSuperAdmin={isSuperAdmin}
                  actorUid={user.uid}
                  actorEmail={user.email || ''}
                  getIdToken={getIdToken}
                  onReload={reloadAdminData}
                  onOpenLivePreview={() => selectTab('preview')}
                  onOpenUsersTab={() => selectTab('usuarios')}
                />
              )}

              {effectiveTab === 'seguridad' && (
                <AdminBackupAndSecurity
                  isSuperAdmin={isSuperAdmin}
                  actorUid={user.uid}
                  actorEmail={user.email || ''}
                  getIdToken={getIdToken}
                  onOpenUsersTab={() => selectTab('usuarios')}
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
