'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, logOut, reloadFirebaseUser, signInWithGoogle } from '@/lib/firebase';
import { DEFAULT_CATEGORIES, DEFAULT_STORE_SETTINGS } from '@/lib/constants';
import { formatPrice, getDefaultRatesRecord } from '@/lib/currency';
import {
  fetchActiveCategories,
  fetchActivePromotions,
  fetchPublishedProducts,
  fetchPublishedStoreSettings,
  syncSignedInUser,
  type AuthSyncDiagnostic,
} from '@/lib/store-service';
import type {
  AdminUserRecord,
  CartItem,
  CategoryRecord,
  ExchangeRatesRecord,
  ProductRecord,
  PromotionRecord,
  StaffRole,
  StoreSettings,
  SupportedCurrency,
  UserProfile,
} from '@/lib/types';

interface StoreContextValue {
  authReady: boolean;
  user: User | null;
  userProfile: UserProfile | null;
  adminRecord: AdminUserRecord | null;
  authDiagnostic: AuthSyncDiagnostic | null;
  authError: string;
  isStaff: boolean;
  staffRole: StaffRole | null;
  signIn: () => Promise<void>;
  signOutUser: () => Promise<void>;
  refreshAuthSession: () => Promise<void>;
  getIdToken: () => Promise<string | null>;

  settings: StoreSettings;
  categories: CategoryRecord[];
  products: ProductRecord[];
  promotions: PromotionRecord[];
  catalogLoading: boolean;
  refreshStoreData: () => Promise<void>;

  currency: SupportedCurrency;
  setCurrency: (c: SupportedCurrency) => void;
  rates: ExchangeRatesRecord;
  refreshRates: () => Promise<void>;
  formatMoney: (amountEur: number) => string;

  cart: CartItem[];
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;
  addToCart: (item: CartItem, openDrawer?: boolean) => void;
  updateCartQuantity: (productId: string, variant: string | undefined, qty: number) => void;
  removeFromCart: (productId: string, variant?: string) => void;
  clearCart: () => void;
  cartCount: number;
  cartSubtotalEur: number;

  wishlist: string[];
  toggleWishlist: (productId: string) => void;
  isWishlisted: (productId: string) => boolean;

  searchQuery: string;
  setSearchQuery: (q: string) => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

const CART_KEY = 'teum_cart_v2_es';
const LEGACY_CART_KEY = 'teum_cart_v1';
const WISHLIST_KEY = 'teum_wishlist_v1';
const CURRENCY_KEY = 'teum_currency_v2_es';

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [adminRecord, setAdminRecord] = useState<AdminUserRecord | null>(null);
  const [authDiagnostic, setAuthDiagnostic] = useState<AuthSyncDiagnostic | null>(null);
  const [authError, setAuthError] = useState('');

  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [categories, setCategories] = useState<CategoryRecord[]>(
    DEFAULT_CATEGORIES.map((c) => ({ ...c })),
  );
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [promotions, setPromotions] = useState<PromotionRecord[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);

  const [currency, setCurrencyState] = useState<SupportedCurrency>('EUR');
  const [rates, setRates] = useState<ExchangeRatesRecord>(getDefaultRatesRecord);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [wishlist, setWishlist] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      try {
        const savedCart = localStorage.getItem(CART_KEY) || localStorage.getItem(LEGACY_CART_KEY);
        if (savedCart) {
          const parsed = JSON.parse(savedCart) as Array<CartItem & { unitPriceMxn?: number }>;
          if (Array.isArray(parsed)) {
            setCart(
              parsed.map((item) => ({
                ...item,
                unitPriceEur:
                  typeof item.unitPriceEur === 'number'
                    ? item.unitPriceEur
                    : typeof item.unitPriceMxn === 'number'
                      ? item.unitPriceMxn
                      : 0,
              })),
            );
          }
        }
        const savedWish = localStorage.getItem(WISHLIST_KEY);
        if (savedWish) setWishlist(JSON.parse(savedWish) as string[]);
        const savedCurrency = localStorage.getItem(CURRENCY_KEY) as SupportedCurrency | null;
        if (savedCurrency && ['EUR', 'USD', 'GBP', 'MZN'].includes(savedCurrency)) {
          setCurrencyState(savedCurrency);
        }
      } catch {
        // ignore storage errors
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const setCurrency = useCallback((c: SupportedCurrency) => {
    setCurrencyState(c);
    try {
      localStorage.setItem(CURRENCY_KEY, c);
    } catch {
      // ignore
    }
  }, []);

  const refreshRates = useCallback(async () => {
    try {
      const res = await fetch('/api/exchange-rates');
      if (res.ok) {
        const data = (await res.json()) as ExchangeRatesRecord;
        setRates(data);
      }
    } catch {
      // keep fallback rates
    }
  }, []);

  const refreshStoreData = useCallback(async () => {
    setCatalogLoading(true);
    try {
      const [loadedSettings, loadedCats, loadedProducts, loadedPromos] = await Promise.all([
        fetchPublishedStoreSettings().catch(() => DEFAULT_STORE_SETTINGS),
        fetchActiveCategories().catch(() => []),
        fetchPublishedProducts().catch(() => []),
        fetchActivePromotions().catch(() => []),
      ]);
      setSettings(loadedSettings);
      if (loadedCats.length > 0) {
        // Ensure official Spain category artwork is applied if Firestore holds older blank imageUrl entries
        const fallbackMap = new Map(DEFAULT_CATEGORIES.map((dc) => [dc.id, dc]));
        setCategories(
          loadedCats.map((cat) => {
            const def = fallbackMap.get(cat.id);
            return {
              ...cat,
              imageUrl: cat.imageUrl || def?.imageUrl || '',
            };
          }),
        );
      } else {
        setCategories(DEFAULT_CATEGORIES.map((c) => ({ ...c })));
      }
      setProducts(loadedProducts);
      setPromotions(loadedPromos);
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const boot = async () => {
      await Promise.resolve();
      if (!active) return;
      await Promise.all([refreshStoreData(), refreshRates()]);
    };
    void boot();
    return () => {
      active = false;
    };
  }, [refreshStoreData, refreshRates]);

  const performAuthSync = useCallback(async (firebaseUser: User | null) => {
    setUser(firebaseUser);
    setAuthError('');
    if (firebaseUser && firebaseUser.email) {
      try {
        const synced = await syncSignedInUser({
          uid: firebaseUser.uid,
          email: firebaseUser.email,
          emailVerified: Boolean(firebaseUser.emailVerified),
          displayName: firebaseUser.displayName || firebaseUser.email.split('@')[0],
          photoURL: firebaseUser.photoURL || '',
        });
        setUserProfile(synced.profile);
        setAdminRecord(synced.adminRecord);
        setAuthDiagnostic(synced.diagnostic);
      } catch (err) {
        setUserProfile(null);
        setAdminRecord(null);
        setAuthDiagnostic('firestore_error');
        setAuthError(
          err instanceof Error
            ? err.message
            : 'No pudimos validar los permisos de tu cuenta en Firestore.',
        );
      }
    } else {
      setUserProfile(null);
      setAdminRecord(null);
      setAuthDiagnostic(null);
    }
    setAuthReady(true);
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      void performAuthSync(firebaseUser);
    });
    return unsubscribe;
  }, [performAuthSync]);

  const refreshAuthSession = useCallback(async () => {
    const current = auth.currentUser;
    if (!current) return;
    try {
      const reloaded = await reloadFirebaseUser(current);
      if (reloaded) {
        await reloaded.getIdToken(true);
        await performAuthSync(reloaded);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo recargar la sesión.');
    }
  }, [performAuthSync]);

  const signIn = useCallback(async () => {
    await signInWithGoogle();
  }, []);

  const signOutUser = useCallback(async () => {
    await logOut();
    setUserProfile(null);
    setAdminRecord(null);
    setAuthDiagnostic(null);
    setAuthError('');
  }, []);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  const persistCart = useCallback((next: CartItem[]) => {
    setCart(next);
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  const addToCart = useCallback((item: CartItem, openDrawer = true) => {
    setCart((prev) => {
      const idx = prev.findIndex(
        (p) => p.productId === item.productId && (p.variant || '') === (item.variant || ''),
      );
      let next: CartItem[];
      if (idx >= 0) {
        next = prev.map((p, i) =>
          i === idx ? { ...p, quantity: Math.min(50, p.quantity + item.quantity) } : p,
        );
      } else {
        next = [...prev, item];
      }
      try {
        localStorage.setItem(CART_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    if (openDrawer) setCartOpen(true);
  }, []);

  const updateCartQuantity = useCallback(
    (productId: string, variant: string | undefined, qty: number) => {
      if (qty <= 0) {
        persistCart(
          cart.filter(
            (p) => !(p.productId === productId && (p.variant || '') === (variant || '')),
          ),
        );
        return;
      }
      persistCart(
        cart.map((p) =>
          p.productId === productId && (p.variant || '') === (variant || '')
            ? { ...p, quantity: Math.min(50, qty) }
            : p,
        ),
      );
    },
    [cart, persistCart],
  );

  const removeFromCart = useCallback(
    (productId: string, variant?: string) => {
      persistCart(
        cart.filter(
          (p) => !(p.productId === productId && (p.variant || '') === (variant || '')),
        ),
      );
    },
    [cart, persistCart],
  );

  const clearCart = useCallback(() => {
    persistCart([]);
  }, [persistCart]);

  const toggleWishlist = useCallback((productId: string) => {
    setWishlist((prev) => {
      const next = prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId];
      try {
        localStorage.setItem(WISHLIST_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const isWishlisted = useCallback((productId: string) => wishlist.includes(productId), [wishlist]);

  const formatMoney = useCallback(
    (amountEur: number) => formatPrice(amountEur, currency, rates.rates),
    [currency, rates.rates],
  );

  const cartCount = useMemo(() => cart.reduce((acc, item) => acc + item.quantity, 0), [cart]);
  const cartSubtotalEur = useMemo(
    () =>
      Number(
        cart.reduce((acc, item) => acc + Number(item.unitPriceEur || 0) * item.quantity, 0).toFixed(2),
      ),
    [cart],
  );

  const isStaff = Boolean(
    user?.emailVerified &&
      adminRecord?.active &&
      ['super_admin', 'admin', 'order_manager', 'product_manager', 'employee'].includes(
        adminRecord.role,
      ),
  );
  const staffRole = isStaff ? adminRecord!.role : null;

  const value: StoreContextValue = {
    authReady,
    user,
    userProfile,
    adminRecord,
    authDiagnostic,
    authError,
    isStaff,
    staffRole,
    signIn,
    signOutUser,
    refreshAuthSession,
    getIdToken,
    settings,
    categories,
    products,
    promotions,
    catalogLoading,
    refreshStoreData,
    currency,
    setCurrency,
    rates,
    refreshRates,
    formatMoney,
    cart,
    cartOpen,
    setCartOpen,
    addToCart,
    updateCartQuantity,
    removeFromCart,
    clearCart,
    cartCount,
    cartSubtotalEur,
    wishlist,
    toggleWishlist,
    isWishlisted,
    searchQuery,
    setSearchQuery,
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore debe usarse dentro de StoreProvider.');
  return ctx;
}
