'use client';

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestore-errors';
import {
  BOOTSTRAP_SUPER_ADMIN_EMAIL,
  DEFAULT_CATEGORIES,
  DEFAULT_STORE_SETTINGS,
  FIELD_LIMITS,
} from './constants';
import type {
  AdminUserRecord,
  AuditLogRecord,
  BackupRecord,
  CategoryRecord,
  CustomerRecord,
  CustomerSnapshot,
  DropeaConnectionState,
  DropeaIssueRecord,
  DropeaSyncStatus,
  InternalOrderStatus,
  OrderHistoryEvent,
  OrderItemSnapshot,
  OrderRecord,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
  ProductAdminMeta,
  ProductRecord,
  ProductSyncMeta,
  ProductVariant,
  PromotionRecord,
  SecurityEventRecord,
  StaffInviteRecord,
  StaffRole,
  StoreSettings,
  SupportedCurrency,
  SyncLogRecord,
  UserPrivateInfo,
  UserProfile,
  WebhookEventRecord,
} from './types';

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function slugifyText(input: string): string {
  return (
    input
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 180) || 'producto'
  );
}

// ============================================================================
// Backward-compatible Normalizers (supports EUR primary & optional legacy Mxn)
// ============================================================================

function normalizeProduct(id: string, raw: Record<string, unknown>): ProductRecord {
  const data = raw as Partial<ProductRecord>;
  const priceEur =
    typeof data.priceEur === 'number' && data.priceEur > 0
      ? data.priceEur
      : typeof data.priceMxn === 'number' && data.priceMxn > 0
        ? data.priceMxn
        : 1;
  const promoPriceEur =
    typeof data.promoPriceEur === 'number'
      ? data.promoPriceEur
      : typeof data.promoPriceMxn === 'number'
        ? data.promoPriceMxn
        : null;

  return {
    ...(data as ProductRecord),
    id,
    priceEur,
    promoPriceEur,
    variants: Array.isArray(data.variants)
      ? data.variants.map((v) => ({
          ...v,
          priceEur: v.priceEur ?? v.priceMxn,
        }))
      : [],
  };
}

function normalizeOrder(id: string, raw: Record<string, unknown>): OrderRecord {
  const data = raw as Partial<OrderRecord>;
  const totalEur =
    typeof data.totalEur === 'number'
      ? data.totalEur
      : typeof data.totalMxn === 'number'
        ? data.totalMxn
        : 0;
  return {
    ...(data as OrderRecord),
    id,
    totalEur,
    items: Array.isArray(data.items)
      ? data.items.map((it) => ({
          ...it,
          unitPriceEur: it.unitPriceEur ?? it.unitPriceMxn ?? 0,
          lineTotalEur: it.lineTotalEur ?? it.lineTotalMxn ?? 0,
        }))
      : [],
  };
}

function normalizePayment(id: string, raw: Record<string, unknown>): PaymentRecord {
  const data = raw as Partial<PaymentRecord>;
  return {
    ...(data as PaymentRecord),
    id,
    amountEur:
      typeof data.amountEur === 'number'
        ? data.amountEur
        : typeof data.amountMxn === 'number'
          ? data.amountMxn
          : 0,
  };
}

function normalizeCustomer(raw: Record<string, unknown>): CustomerRecord {
  const data = raw as Partial<CustomerRecord>;
  return {
    ...(data as CustomerRecord),
    totalSpentEur:
      typeof data.totalSpentEur === 'number'
        ? data.totalSpentEur
        : typeof data.totalSpentMxn === 'number'
          ? data.totalSpentMxn
          : 0,
  };
}

function normalizePromotion(id: string, raw: Record<string, unknown>): PromotionRecord {
  const data = raw as Partial<PromotionRecord>;
  return {
    ...(data as PromotionRecord),
    id,
    minOrderEur:
      typeof data.minOrderEur === 'number'
        ? data.minOrderEur
        : typeof data.minOrderMxn === 'number'
          ? data.minOrderMxn
          : 0,
  };
}

function normalizeSettings(raw: Partial<StoreSettings> | null | undefined): StoreSettings {
  if (!raw) return DEFAULT_STORE_SETTINGS;
  // Cleanly upgrade legacy currency/country defaults if stored before Spain migration
  const rawCurrency = String(raw.defaultCurrency || 'EUR');
  const safeCurrency: SupportedCurrency = ['EUR', 'USD', 'GBP', 'MZN'].includes(rawCurrency)
    ? (rawCurrency as SupportedCurrency)
    : 'EUR';

  const legacyBanners = new Set([
    '',
    '/images/brand/hero_market_banner.jpg',
    '/images/brand/hero_mobile_banner.jpg',
  ]);
  const resolvedBannerUrl =
    raw.bannerUrl && !legacyBanners.has(raw.bannerUrl.trim())
      ? raw.bannerUrl
      : DEFAULT_STORE_SETTINGS.bannerUrl;
  const resolvedMobileBannerUrl =
    raw.mobileBannerUrl && !legacyBanners.has(raw.mobileBannerUrl.trim())
      ? raw.mobileBannerUrl
      : DEFAULT_STORE_SETTINGS.mobileBannerUrl;

  const legacyCodRegex =
    /confirmaci[oó]n log[ií]stica|cobertura log[ií]stica|sujeto a|seg[uú]n cobertura/i;
  const resolvedTopAnnouncement =
    raw.topAnnouncement && !legacyCodRegex.test(raw.topAnnouncement)
      ? raw.topAnnouncement
      : DEFAULT_STORE_SETTINGS.topAnnouncement;
  const resolvedShippingInfo =
    raw.shippingInfo && !legacyCodRegex.test(raw.shippingInfo)
      ? raw.shippingInfo
      : DEFAULT_STORE_SETTINGS.shippingInfo;
  const resolvedTerms =
    raw.termsAndConditions && !legacyCodRegex.test(raw.termsAndConditions)
      ? raw.termsAndConditions
      : DEFAULT_STORE_SETTINGS.termsAndConditions;

  return {
    ...DEFAULT_STORE_SETTINGS,
    ...raw,
    logoUrl: resolvedBannerUrl,
    bannerUrl: resolvedBannerUrl,
    mobileBannerUrl: resolvedMobileBannerUrl,
    topAnnouncement: resolvedTopAnnouncement,
    shippingInfo: resolvedShippingInfo,
    termsAndConditions: resolvedTerms,
    defaultCountry: 'España',
    defaultCurrency: safeCurrency,
    contactEmail: raw.contactEmail && !raw.contactEmail.includes('.mx')
      ? raw.contactEmail
      : DEFAULT_STORE_SETTINGS.contactEmail,
    whatsappUrl: raw.whatsappUrl ?? '',
    whatsappEnabled: Boolean(raw.whatsappEnabled && (raw.whatsappUrl || '').trim()),
    dropeaSpainVerified: Boolean(raw.dropeaSpainVerified),
  };
}

// ============================================================================
// User & RBAC Bootstrap / Sync
// ============================================================================

export function staffInviteIdFromEmail(email: string): string {
  const norm = email.trim().toLowerCase();
  const safe = norm.replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  return `inv_${safe}`.slice(0, 120) || 'inv_invalid';
}

export type AuthSyncDiagnostic =
  | 'ok'
  | 'unverified_email'
  | 'inactive_staff'
  | 'not_authorized'
  | 'firestore_error';

export async function syncSignedInUser(params: {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  photoURL?: string;
}): Promise<{
  profile: UserProfile | null;
  adminRecord: AdminUserRecord | null;
  diagnostic: AuthSyncDiagnostic;
}> {
  if (!params.emailVerified) {
    return {
      profile: null,
      adminRecord: null,
      diagnostic: 'unverified_email',
    };
  }

  const userPath = `users/${params.uid}`;
  const isBootstrapOwner =
    params.email.toLowerCase() === BOOTSTRAP_SUPER_ADMIN_EMAIL.toLowerCase();

  let adminRecord: AdminUserRecord | null = null;
  try {
    const adminSnap = await getDoc(doc(db, 'admin_users', params.uid));
    if (adminSnap.exists()) {
      adminRecord = adminSnap.data() as AdminUserRecord;
    } else if (isBootstrapOwner) {
      const newAdmin: AdminUserRecord = {
        uid: params.uid,
        email: params.email,
        displayName: params.displayName.slice(0, 120),
        role: 'super_admin',
        active: true,
        createdBy: params.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'admin_users', params.uid), newAdmin);
      adminRecord = newAdmin;
    } else {
      // Check verified email-based staff invitation if admin_users/{uid} does not exist yet
      const invId = staffInviteIdFromEmail(params.email);
      const invSnap = await getDoc(doc(db, 'staff_invites', invId)).catch(() => null);
      if (invSnap && invSnap.exists()) {
        const inv = invSnap.data() as StaffInviteRecord;
        if (
          inv.active &&
          inv.email.trim().toLowerCase() === params.email.trim().toLowerCase()
        ) {
          const claimedAdmin: AdminUserRecord = {
            uid: params.uid,
            email: params.email,
            displayName: (inv.displayName || params.displayName).slice(0, 120),
            role: inv.role,
            active: true,
            createdBy: `invite:${invId}`,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(doc(db, 'admin_users', params.uid), claimedAdmin);
          adminRecord = claimedAdmin;
        }
      }
    }
  } catch (err) {
    if (isBootstrapOwner) {
      handleFirestoreError(err, OperationType.WRITE, `admin_users/${params.uid}`);
    }
  }

  const effectiveRole =
    adminRecord && adminRecord.active ? adminRecord.role : isBootstrapOwner ? 'super_admin' : 'customer';

  try {
    const userRef = doc(db, 'users', params.uid);
    const userSnap = await getDoc(userRef);
    let profile: UserProfile;
    if (!userSnap.exists()) {
      profile = {
        uid: params.uid,
        displayName: (params.displayName || 'Cliente').slice(0, 120),
        photoURL: (params.photoURL || '').slice(0, 500),
        role: effectiveRole,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(userRef, profile);
    } else {
      profile = userSnap.data() as UserProfile;
      await updateDoc(userRef, {
        displayName: (params.displayName || profile.displayName || 'Cliente').slice(0, 120),
        photoURL: (params.photoURL || profile.photoURL || '').slice(0, 500),
        updatedAt: serverTimestamp(),
      });
    }

    const privateRef = doc(db, 'users', params.uid, 'private', 'info');
    const privateSnap = await getDoc(privateRef);
    if (!privateSnap.exists()) {
      const privateInfo: UserPrivateInfo = {
        uid: params.uid,
        email: params.email.slice(0, 200),
        country: 'España',
        updatedAt: serverTimestamp(),
      };
      await setDoc(privateRef, privateInfo);
    }

    const diagnostic: AuthSyncDiagnostic =
      adminRecord && !adminRecord.active
        ? 'inactive_staff'
        : effectiveRole !== 'customer'
          ? 'ok'
          : 'not_authorized';

    return { profile: { ...profile, role: effectiveRole }, adminRecord, diagnostic };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }
}

export async function fetchUserPrivateInfo(uid: string): Promise<UserPrivateInfo | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
    return snap.exists() ? (snap.data() as UserPrivateInfo) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}/private/info`);
  }
}

export async function updateUserProfileAndAddress(
  uid: string,
  data: {
    displayName: string;
    email: string;
    phone: string;
    country: string;
    state: string;
    city: string;
    postalCode: string;
    address: string;
    deliveryReference?: string;
  },
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: data.displayName.trim().slice(0, 120),
      updatedAt: serverTimestamp(),
    });
    await setDoc(
      doc(db, 'users', uid, 'private', 'info'),
      {
        uid,
        email: data.email.trim().slice(0, 200),
        phone: data.phone.trim().slice(0, 30),
        country: (data.country || 'España').trim().slice(0, 60),
        state: data.state.trim().slice(0, 80),
        city: data.city.trim().slice(0, 80),
        postalCode: data.postalCode.trim().slice(0, 20),
        address: data.address.trim().slice(0, FIELD_LIMITS.ADDRESS_MAX),
        deliveryReference: (data.deliveryReference || '').trim().slice(0, FIELD_LIMITS.ADDRESS_MAX),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/private/info`);
  }
}

// ============================================================================
// Store Settings & Live Preview Drafts
// ============================================================================

export async function fetchPublishedStoreSettings(): Promise<StoreSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'store'));
    if (!snap.exists()) return DEFAULT_STORE_SETTINGS;
    return normalizeSettings(snap.data() as Partial<StoreSettings>);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/store');
  }
}

export async function fetchStoreSettingsDraft(): Promise<{
  draft: StoreSettings | null;
  hasUnpublishedEdits: boolean;
}> {
  try {
    const snap = await getDoc(doc(db, 'settings_drafts', 'store'));
    if (!snap.exists()) return { draft: null, hasUnpublishedEdits: false };
    const data = snap.data() as { draft: Partial<StoreSettings>; hasUnpublishedEdits: boolean };
    return {
      draft: data.draft ? normalizeSettings(data.draft) : null,
      hasUnpublishedEdits: Boolean(data.hasUnpublishedEdits),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings_drafts/store');
  }
}

export async function saveStoreSettingsDraft(draft: StoreSettings): Promise<void> {
  try {
    await setDoc(doc(db, 'settings_drafts', 'store'), {
      draft,
      hasUnpublishedEdits: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings_drafts/store');
  }
}

export async function publishStoreSettings(settings: StoreSettings): Promise<void> {
  try {
    const clean: StoreSettings = {
      storeName: settings.storeName.trim().slice(0, 100),
      slogan: settings.slogan.trim().slice(0, 160),
      logoUrl: (settings.logoUrl || '').trim().slice(0, 500),
      bannerUrl: (settings.bannerUrl || DEFAULT_STORE_SETTINGS.bannerUrl || '').trim().slice(0, 500),
      mobileBannerUrl: (settings.mobileBannerUrl || DEFAULT_STORE_SETTINGS.mobileBannerUrl || '').trim().slice(0, 500),
      topAnnouncement: (settings.topAnnouncement || '').trim().slice(0, 200),
      primaryColor: (settings.primaryColor || '#0B1B3A').trim().slice(0, 20),
      accentColor: (settings.accentColor || '#FF6B00').trim().slice(0, 20),
      ctaColor: (settings.ctaColor || '#16A34A').trim().slice(0, 20),
      contactEmail: (settings.contactEmail || DEFAULT_STORE_SETTINGS.contactEmail || '').trim().slice(0, 200),
      whatsappUrl: (settings.whatsappUrl || '').trim().slice(0, 500),
      whatsappEnabled: Boolean(settings.whatsappEnabled && (settings.whatsappUrl || '').trim()),
      whatsappNumber: (settings.whatsappNumber || '').trim().slice(0, 30),
      defaultCountry: 'España',
      defaultCurrency: settings.defaultCurrency || 'EUR',
      codEnabled: Boolean(settings.codEnabled),
      dropeaSpainVerified: Boolean(settings.dropeaSpainVerified),
      shippingInfo: (settings.shippingInfo || '').trim().slice(0, 2000),
      returnPolicy: (settings.returnPolicy || '').trim().slice(0, 3000),
      privacyPolicy: (settings.privacyPolicy || '').trim().slice(0, 5000),
      cookiesPolicy: (settings.cookiesPolicy || '').trim().slice(0, 3000),
      termsAndConditions: (settings.termsAndConditions || '').trim().slice(0, 5000),
      legalNotice: (settings.legalNotice || '').trim().slice(0, 3000),
      socialLinks: settings.socialLinks || {},
      faqs: (settings.faqs || []).slice(0, 20),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'settings', 'store'), clean);
    await setDoc(doc(db, 'settings_drafts', 'store'), {
      draft: clean,
      hasUnpublishedEdits: false,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/store');
  }
}

// ============================================================================
// Categories
// ============================================================================

export async function fetchActiveCategories(): Promise<CategoryRecord[]> {
  try {
    const q = query(
      collection(db, 'categories'),
      where('active', '==', true),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<CategoryRecord, 'id'>) }))
      .sort((a, b) => a.order - b.order);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'categories');
  }
}

export async function fetchAllCategoriesAdmin(): Promise<CategoryRecord[]> {
  try {
    const q = query(collection(db, 'categories'), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<CategoryRecord, 'id'>) }))
      .sort((a, b) => a.order - b.order);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'categories');
  }
}

export async function saveCategory(
  category: Omit<CategoryRecord, 'createdAt' | 'updatedAt'>,
  isNew: boolean,
): Promise<void> {
  const safeId = category.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || makeSafeId('cat');
  try {
    const payload = {
      name: category.name.trim().slice(0, 80),
      slug: slugifyText(category.slug || category.name).slice(0, 100),
      description: (category.description || '').trim().slice(0, 400),
      imageUrl: (category.imageUrl || '').trim().slice(0, 500),
      iconKey: (category.iconKey || 'tag').trim().slice(0, 40),
      subcategories: (category.subcategories || []).slice(0, 20),
      order: Number(category.order) || 0,
      active: Boolean(category.active),
      showOnHomepage: Boolean(category.showOnHomepage),
      updatedAt: serverTimestamp(),
    };
    if (isNew) {
      await setDoc(doc(db, 'categories', safeId), {
        ...payload,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'categories', safeId), payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `categories/${safeId}`);
  }
}

export async function deleteCategory(categoryId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'categories', categoryId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `categories/${categoryId}`);
  }
}

export async function seedOfficialCategoriesAndSettings(): Promise<number> {
  try {
    const batch = writeBatch(db);
    for (const cat of DEFAULT_CATEGORIES) {
      batch.set(doc(db, 'categories', cat.id), {
        name: cat.name,
        slug: cat.slug,
        description: cat.description || '',
        imageUrl: cat.imageUrl || '',
        iconKey: cat.iconKey || 'tag',
        subcategories: cat.subcategories || [],
        order: cat.order,
        active: cat.active,
        showOnHomepage: cat.showOnHomepage,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    const existingSettings = await getDoc(doc(db, 'settings', 'store'));
    if (!existingSettings.exists()) {
      batch.set(doc(db, 'settings', 'store'), {
        ...DEFAULT_STORE_SETTINGS,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return DEFAULT_CATEGORIES.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'categories');
  }
}

// ============================================================================
// Products & Admin Meta
// ============================================================================

export async function fetchPublishedProducts(maxLimit = 60): Promise<ProductRecord[]> {
  try {
    const q = query(
      collection(db, 'products'),
      where('status', '==', 'published'),
      limit(maxLimit),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => normalizeProduct(d.id, d.data() as Record<string, unknown>));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'products');
  }
}

export async function fetchPublishedProductBySlug(slug: string): Promise<ProductRecord | null> {
  try {
    const q = query(
      collection(db, 'products'),
      where('status', '==', 'published'),
      where('slug', '==', slug),
      limit(1),
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const d = snap.docs[0];
    return normalizeProduct(d.id, d.data() as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `products/${slug}`);
  }
}

export async function fetchAllProductsAdmin(): Promise<ProductRecord[]> {
  try {
    const q = query(collection(db, 'products'), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((d) => normalizeProduct(d.id, d.data() as Record<string, unknown>));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'products');
  }
}

export async function fetchProductAdminMeta(productId: string): Promise<ProductAdminMeta | null> {
  try {
    const snap = await getDoc(doc(db, 'products', productId, 'private', 'admin_meta'));
    if (!snap.exists()) return null;
    const raw = snap.data() as ProductAdminMeta;
    const syncMeta = raw.syncMeta ?? raw.draftPayload?.syncMeta ?? null;
    return {
      ...raw,
      supplierPriceEur: raw.supplierPriceEur ?? raw.supplierPriceMxn ?? null,
      estimatedMarginEur: raw.estimatedMarginEur ?? raw.estimatedMarginMxn ?? null,
      syncMeta,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `products/${productId}/private/admin_meta`);
  }
}

export async function saveProductAndMeta(params: {
  product: Omit<ProductRecord, 'createdAt' | 'updatedAt'>;
  meta: Omit<ProductAdminMeta, 'updatedAt'>;
  isNew: boolean;
  publishLive: boolean;
}): Promise<string> {
  const productId =
    params.product.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || makeSafeId('prod');
  const p = params.product;
  const priceEur = Number(p.priceEur) > 0 ? Number(p.priceEur) : 1;
  const promoPriceEur = p.promoPriceEur && Number(p.promoPriceEur) > 0 ? Number(p.promoPriceEur) : null;

  const cleanPublicPayload = {
    internalId: (p.internalId || productId).slice(0, 64),
    dropeaId: (p.dropeaId || '').slice(0, 100),
    sku: p.sku.trim().slice(0, FIELD_LIMITS.SKU_MAX),
    name: p.name.trim().slice(0, FIELD_LIMITS.NAME_MAX),
    slug: slugifyText(p.slug || p.name).slice(0, FIELD_LIMITS.SLUG_MAX),
    categoryId: p.categoryId.slice(0, 128),
    categoryName: (p.categoryName || '').slice(0, 80),
    subcategory: (p.subcategory || '').slice(0, 80),
    description: (p.description || '').slice(0, FIELD_LIMITS.DESCRIPTION_MAX),
    priceEur,
    promoPriceEur,
    images: (p.images || []).slice(0, 15),
    videos: (p.videos || []).slice(0, 5),
    variants: (p.variants || []).slice(0, 30),
    benefits: (p.benefits || []).slice(0, 15),
    specifications: (p.specifications || []).slice(0, 30),
    faqs: (p.faqs || []).slice(0, 15),
    stock: p.stock !== undefined && p.stock !== null ? Number(p.stock) : null,
    status: params.publishLive ? 'published' : p.status,
    featured: Boolean(p.featured),
    bestSeller: Boolean(p.bestSeller),
    isNew: Boolean(p.isNew),
    recommended: Boolean(p.recommended),
    isOffer: Boolean(p.isOffer),
    shippingInfo: (p.shippingInfo || '').slice(0, 500),
    warranty: (p.warranty || '').slice(0, 400),
    seoTitle: (p.seoTitle || '').slice(0, 120),
    seoDescription: (p.seoDescription || '').slice(0, 300),
    salesCount: Number(p.salesCount || 0),
    updatedAt: serverTimestamp(),
  };

  try {
    const prodRef = doc(db, 'products', productId);
    if (params.isNew) {
      await setDoc(prodRef, {
        ...cleanPublicPayload,
        createdAt: serverTimestamp(),
      });
    } else if (params.publishLive) {
      await updateDoc(prodRef, cleanPublicPayload);
    }

    const metaRef = doc(db, 'products', productId, 'private', 'admin_meta');
    const supplierPrice = params.meta.supplierPriceEur ?? null;
    const sellPrice = cleanPublicPayload.promoPriceEur || cleanPublicPayload.priceEur;
    const margin =
      supplierPrice !== null ? Number((sellPrice - supplierPrice).toFixed(2)) : null;
    const syncMeta = params.meta.syncMeta ?? null;
    const draftPayload = !params.publishLive
      ? {
          ...cleanPublicPayload,
          id: productId,
          ...(syncMeta ? { syncMeta } : {}),
        }
      : syncMeta
        ? { _syncMetaOnly: true, syncMeta }
        : null;

    await setDoc(metaRef, {
      productId,
      supplierPriceEur: supplierPrice,
      recommendedSalePriceEur: params.meta.recommendedSalePriceEur ?? null,
      estimatedMarginEur: margin,
      dropeaSourceUrl: (params.meta.dropeaSourceUrl || '').slice(0, 500),
      dropeaLogisticsNote: (params.meta.dropeaLogisticsNote || '').slice(0, 500),
      hasUnpublishedEdits: !params.publishLive,
      draftPayload,
      updatedAt: serverTimestamp(),
    });

    return productId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `products/${productId}`);
  }
}

export async function applyDropeaProductSyncToFirestore(params: {
  product: ProductRecord;
  remoteStock: number | null;
  remoteSupplierPriceEur: number | null;
  remoteRecommendedSalePriceEur: number | null;
  remoteVariants: ProductVariant[];
  remoteLogisticsNote?: string;
  dropeaStoreId?: number | null;
  syncedAt: string;
  syncError?: string | null;
}): Promise<{
  changesDetected: boolean;
  details: string;
  syncMeta: ProductSyncMeta;
}> {
  const { product } = params;
  const meta = await fetchProductAdminMeta(product.id).catch(() => null);
  const existingSyncMeta = meta?.syncMeta ?? meta?.draftPayload?.syncMeta ?? null;

  if (params.syncError) {
    const errSyncMeta: ProductSyncMeta = {
      dropeaStoreId: params.dropeaStoreId ?? existingSyncMeta?.dropeaStoreId ?? null,
      lastSyncAt: params.syncedAt,
      lastSyncStatus: 'error',
      lastSyncError: params.syncError.slice(0, 400),
      lastSupplierPriceEur: meta?.supplierPriceEur ?? null,
      lastStock: product.stock ?? null,
    };
    const metaRef = doc(db, 'products', product.id, 'private', 'admin_meta');
    const baseDraft =
      meta?.hasUnpublishedEdits && meta.draftPayload && !meta.draftPayload._syncMetaOnly
        ? { ...meta.draftPayload, syncMeta: errSyncMeta }
        : { _syncMetaOnly: true, syncMeta: errSyncMeta };
    await setDoc(metaRef, {
      productId: product.id,
      supplierPriceEur: meta?.supplierPriceEur ?? null,
      recommendedSalePriceEur: meta?.recommendedSalePriceEur ?? null,
      estimatedMarginEur: meta?.estimatedMarginEur ?? null,
      dropeaSourceUrl: (meta?.dropeaSourceUrl || '').slice(0, 500),
      dropeaLogisticsNote: (meta?.dropeaLogisticsNote || '').slice(0, 500),
      hasUnpublishedEdits: Boolean(meta?.hasUnpublishedEdits),
      draftPayload: baseDraft,
      updatedAt: serverTimestamp(),
    });
    return {
      changesDetected: false,
      details: params.syncError,
      syncMeta: errSyncMeta,
    };
  }

  const oldStock = product.stock ?? null;
  const oldSup = meta?.supplierPriceEur ?? null;

  // Merge remote variant stock and supplier cost while preserving admin retail priceEur
  const existingVariants = product.variants || [];
  const mergedVariants: ProductVariant[] =
    existingVariants.length > 0
      ? existingVariants.slice(0, 30).map((ev) => {
          const matched = params.remoteVariants.find(
            (rv) =>
              (ev.dropeaVariantId && rv.dropeaVariantId === ev.dropeaVariantId) ||
              (ev.sku && rv.sku && rv.sku.toLowerCase() === ev.sku.toLowerCase()),
          );
          if (!matched) return ev;
          return {
            ...ev,
            stock: matched.stock ?? ev.stock,
            supplierPriceEur: matched.supplierPriceEur ?? ev.supplierPriceEur,
            recommendedSalePriceEur: matched.recommendedSalePriceEur ?? ev.recommendedSalePriceEur,
          };
        })
      : params.remoteVariants.slice(0, 30).map((rv) => ({
          ...rv,
          // Do not overwrite store retail price if admin already set one; fallback to product price
          priceEur: product.priceEur,
        }));

  const stockChanged = params.remoteStock !== oldStock;
  const costChanged =
    params.remoteSupplierPriceEur !== null && params.remoteSupplierPriceEur !== oldSup;
  const changesDetected = stockChanged || costChanged;

  const prodRef = doc(db, 'products', product.id);
  await updateDoc(prodRef, {
    stock: params.remoteStock,
    variants: mergedVariants,
    updatedAt: serverTimestamp(),
  });

  const nextSupplierPrice = params.remoteSupplierPriceEur ?? oldSup ?? null;
  const nextPvpr = params.remoteRecommendedSalePriceEur ?? meta?.recommendedSalePriceEur ?? null;
  const sellPrice = product.promoPriceEur && product.promoPriceEur > 0 ? product.promoPriceEur : product.priceEur;
  const nextMargin =
    nextSupplierPrice !== null ? Number((sellPrice - nextSupplierPrice).toFixed(2)) : null;

  const nextSyncMeta: ProductSyncMeta = {
    dropeaStoreId: params.dropeaStoreId ?? existingSyncMeta?.dropeaStoreId ?? null,
    lastSyncAt: params.syncedAt,
    lastSyncStatus: changesDetected ? 'changes_detected' : 'synced',
    lastSyncError: null,
    lastSupplierPriceEur: nextSupplierPrice,
    lastStock: params.remoteStock,
  };

  const nextDraftPayload =
    meta?.hasUnpublishedEdits && meta.draftPayload && !meta.draftPayload._syncMetaOnly
      ? {
          ...meta.draftPayload,
          stock: params.remoteStock,
          variants: mergedVariants,
          syncMeta: nextSyncMeta,
        }
      : {
          _syncMetaOnly: true,
          syncMeta: nextSyncMeta,
        };

  const metaRef = doc(db, 'products', product.id, 'private', 'admin_meta');
  await setDoc(metaRef, {
    productId: product.id,
    supplierPriceEur: nextSupplierPrice,
    recommendedSalePriceEur: nextPvpr,
    estimatedMarginEur: nextMargin,
    dropeaSourceUrl: (meta?.dropeaSourceUrl || '').slice(0, 500),
    dropeaLogisticsNote: (params.remoteLogisticsNote || meta?.dropeaLogisticsNote || '').slice(0, 500),
    hasUnpublishedEdits: Boolean(meta?.hasUnpublishedEdits),
    draftPayload: nextDraftPayload,
    updatedAt: serverTimestamp(),
  });

  const changeNotes: string[] = [];
  if (stockChanged) changeNotes.push(`Stock: ${oldStock ?? 'N/D'} → ${params.remoteStock ?? 'N/D'}`);
  if (costChanged) changeNotes.push(`Coste: ${oldSup ?? 'N/D'} € → ${nextSupplierPrice ?? 'N/D'} €`);
  const details =
    changeNotes.length > 0
      ? `Cambios aplicados sin alterar PVP (${changeNotes.join(' · ')})`
      : 'Sin cambios en stock ni coste proveedor';

  return { changesDetected, details, syncMeta: nextSyncMeta };
}

export async function deleteProductAdmin(productId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'products', productId, 'private', 'admin_meta')).catch(() => {});
    await deleteDoc(doc(db, 'products', productId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `products/${productId}`);
  }
}

// ============================================================================
// Orders & COD Payments (Saved Immediately Regardless of Dropea)
// ============================================================================

export async function createOrderInFirestore(params: {
  userId: string;
  customer: CustomerSnapshot;
  items: OrderItemSnapshot[];
  subtotalEur: number;
  discountEur: number;
  shippingEur: number;
  totalEur: number;
  displayCurrency: SupportedCurrency;
  paymentMethod: PaymentMethod;
  promoCode?: string | null;
}): Promise<{ orderId: string; orderNumber: string; paymentId: string }> {
  const orderId = makeSafeId('ord');
  const paymentId = makeSafeId('pay');
  const orderNumber = `TM-${new Date().getFullYear().toString().slice(-2)}${String(
    Math.floor(100000 + Math.random() * 900000),
  )}`;

  const cleanCustomer: CustomerSnapshot = {
    fullName: params.customer.fullName.trim().slice(0, 140),
    email: params.customer.email.trim().slice(0, 200),
    phone: params.customer.phone.trim().slice(0, 30),
    country: (params.customer.country || 'España').trim().slice(0, 60),
    state: params.customer.state.trim().slice(0, 80),
    city: params.customer.city.trim().slice(0, 80),
    postalCode: params.customer.postalCode.trim().slice(0, 20),
    address: params.customer.address.trim().slice(0, 300),
    deliveryReference: (params.customer.deliveryReference || '').trim().slice(0, 300),
  };

  const initialHistory: OrderHistoryEvent[] = [
    {
      timestamp: new Date().toISOString(),
      actor: 'Sistema / Cliente',
      note: 'Pedido registrado con Pago contra reembolso en España (pendiente de revisión y envío a Dropea).',
    },
  ];

  try {
    const batch = writeBatch(db);
    const orderRef = doc(db, 'orders', orderId);
    batch.set(orderRef, {
      orderNumber,
      userId: params.userId,
      customerSnapshot: cleanCustomer,
      items: params.items.slice(0, 25),
      subtotalEur: params.subtotalEur,
      discountEur: params.discountEur,
      shippingEur: params.shippingEur,
      totalEur: params.totalEur,
      displayCurrency: params.displayCurrency,
      chargedCurrency: 'EUR',
      chargedAmount: params.totalEur,
      paymentMethod: 'cod',
      paymentStatus: 'pending',
      internalStatus: 'new',
      dropeaStatus: 'pending_send',
      externalDropeaId: null,
      promoCode: params.promoCode || null,
      history: initialHistory,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    params.items.slice(0, 25).forEach((item, idx) => {
      const itemRef = doc(db, 'orders', orderId, 'items', `item_${idx + 1}`);
      batch.set(itemRef, {
        orderId,
        productId: item.productId,
        dropeaId: item.dropeaId || '',
        dropeaVariantId: item.dropeaVariantId ?? null,
        sku: item.sku,
        name: item.name.slice(0, 180),
        variant: item.variant || '',
        quantity: item.quantity,
        unitPriceEur: item.unitPriceEur,
        lineTotalEur: item.lineTotalEur,
      });
    });

    batch.set(doc(db, 'payments', paymentId), {
      orderId,
      orderNumber,
      userId: params.userId,
      method: 'cod',
      amountEur: params.totalEur,
      chargedCurrency: 'EUR',
      chargedAmount: params.totalEur,
      status: 'pending',
      webhookVerified: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const custSnap = await getDoc(doc(db, 'customers', params.userId));
    if (custSnap.exists()) {
      const prev = normalizeCustomer(custSnap.data() as Record<string, unknown>);
      batch.update(doc(db, 'customers', params.userId), {
        fullName: cleanCustomer.fullName,
        phone: cleanCustomer.phone,
        country: cleanCustomer.country,
        state: cleanCustomer.state,
        city: cleanCustomer.city,
        postalCode: cleanCustomer.postalCode,
        address: cleanCustomer.address,
        deliveryReference: cleanCustomer.deliveryReference,
        ordersCount: Number(prev.ordersCount || 0) + 1,
        totalSpentEur: Number((Number(prev.totalSpentEur || 0) + params.totalEur).toFixed(2)),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(db, 'customers', params.userId), {
        uid: params.userId,
        fullName: cleanCustomer.fullName,
        email: cleanCustomer.email,
        phone: cleanCustomer.phone,
        country: cleanCustomer.country,
        state: cleanCustomer.state,
        city: cleanCustomer.city,
        postalCode: cleanCustomer.postalCode,
        address: cleanCustomer.address,
        deliveryReference: cleanCustomer.deliveryReference,
        ordersCount: 1,
        totalSpentEur: params.totalEur,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return { orderId, orderNumber, paymentId };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `orders/${orderId}`);
  }
}

export async function fetchCustomerOrders(uid: string): Promise<OrderRecord[]> {
  try {
    const q = query(
      collection(db, 'orders'),
      where('userId', '==', uid),
      limit(50),
    );
    const snap = await getDocs(q);
    const toMs = (val: unknown): number => {
      if (!val) return 0;
      if (
        typeof val === 'object' &&
        val !== null &&
        'toMillis' in val &&
        typeof (val as { toMillis: () => number }).toMillis === 'function'
      ) {
        return (val as { toMillis: () => number }).toMillis();
      }
      if (typeof val === 'string' || typeof val === 'number') {
        const ms = new Date(val).getTime();
        return Number.isNaN(ms) ? 0 : ms;
      }
      return 0;
    };
    return snap.docs
      .map((d) => normalizeOrder(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'orders');
  }
}

export async function fetchAllOrdersAdmin(): Promise<OrderRecord[]> {
  try {
    const q = query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((d) => normalizeOrder(d.id, d.data() as Record<string, unknown>));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'orders');
  }
}

export async function updateOrderAdmin(params: {
  orderId: string;
  paymentStatus?: PaymentStatus;
  internalStatus?: InternalOrderStatus;
  dropeaStatus?: DropeaSyncStatus;
  externalDropeaId?: string | null;
  dropeaRawStatus?: string | null;
  dropeaSubStatus?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  manualNotes?: string | null;
  manualCreatedAt?: string | null;
  lastTransmitAttemptAt?: string | null;
  lastErrorMessage?: string | null;
  history: OrderHistoryEvent[];
  note: string;
  actorEmail: string;
}): Promise<void> {
  try {
    const updates: Record<string, unknown> = {
      history: [
        ...params.history.slice(-45),
        {
          timestamp: new Date().toISOString(),
          actor: params.actorEmail,
          note: params.note,
        },
      ],
      updatedAt: serverTimestamp(),
    };
    if (params.paymentStatus) updates.paymentStatus = params.paymentStatus;
    if (params.internalStatus) updates.internalStatus = params.internalStatus;
    if (params.dropeaStatus) updates.dropeaStatus = params.dropeaStatus;
    if (params.externalDropeaId !== undefined) updates.externalDropeaId = params.externalDropeaId;
    if (params.dropeaRawStatus !== undefined) {
      updates.dropeaRawStatus = params.dropeaRawStatus ? params.dropeaRawStatus.slice(0, 80) : null;
    }
    if (params.dropeaSubStatus !== undefined) {
      updates.dropeaSubStatus = params.dropeaSubStatus ? params.dropeaSubStatus.slice(0, 80) : null;
    }
    if (params.trackingNumber !== undefined) {
      updates.trackingNumber = params.trackingNumber ? params.trackingNumber.slice(0, 120) : null;
    }
    if (params.trackingUrl !== undefined) {
      updates.trackingUrl = params.trackingUrl ? params.trackingUrl.slice(0, 500) : null;
    }
    if (params.manualNotes !== undefined) {
      updates.manualNotes = params.manualNotes ? params.manualNotes.slice(0, 1000) : null;
    }
    if (params.manualCreatedAt !== undefined) {
      updates.manualCreatedAt = params.manualCreatedAt ? params.manualCreatedAt.slice(0, 60) : null;
    }
    if (params.lastTransmitAttemptAt !== undefined) {
      updates.lastTransmitAttemptAt = params.lastTransmitAttemptAt
        ? params.lastTransmitAttemptAt.slice(0, 60)
        : null;
    }
    if (params.lastErrorMessage !== undefined) {
      updates.lastErrorMessage = params.lastErrorMessage ? params.lastErrorMessage.slice(0, 1000) : null;
    }

    await updateDoc(doc(db, 'orders', params.orderId), updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${params.orderId}`);
  }
}

// ============================================================================
// Admin Collections: Customers, Payments, Promotions, Staff, Logs, Backups
// ============================================================================

export async function fetchAllCustomersAdmin(): Promise<CustomerRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'customers'), limit(150)));
    return snap.docs.map((d) => normalizeCustomer(d.data() as Record<string, unknown>));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'customers');
  }
}

export async function fetchAllPaymentsAdmin(): Promise<PaymentRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'payments'), orderBy('createdAt', 'desc'), limit(150)),
    );
    return snap.docs.map((d) => normalizePayment(d.id, d.data() as Record<string, unknown>));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'payments');
  }
}

export async function updatePaymentAdmin(
  paymentId: string,
  updates: { status: PaymentStatus; webhookVerified: boolean },
): Promise<void> {
  try {
    await updateDoc(doc(db, 'payments', paymentId), {
      status: updates.status,
      webhookVerified: updates.webhookVerified,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `payments/${paymentId}`);
  }
}

export async function fetchActivePromotions(): Promise<PromotionRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'promotions'), where('active', '==', true), limit(50)),
    );
    return snap.docs.map((d) => normalizePromotion(d.id, d.data() as Record<string, unknown>));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'promotions');
  }
}

export async function fetchAllPromotionsAdmin(): Promise<PromotionRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'promotions'), limit(100)));
    return snap.docs.map((d) => normalizePromotion(d.id, d.data() as Record<string, unknown>));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'promotions');
  }
}

export async function savePromotionAdmin(
  promo: Omit<PromotionRecord, 'createdAt' | 'updatedAt'>,
  isNew: boolean,
): Promise<void> {
  const id = promo.id.replace(/[^a-zA-Z0-9_-]/g, '') || makeSafeId('promo');
  try {
    const payload = {
      title: promo.title.trim().slice(0, 120),
      code: promo.code.trim().toUpperCase().slice(0, 40),
      discountType: promo.discountType,
      discountValue: Number(promo.discountValue),
      minOrderEur: Number(promo.minOrderEur || 0),
      active: Boolean(promo.active),
      updatedAt: serverTimestamp(),
    };
    if (isNew) {
      await setDoc(doc(db, 'promotions', id), { ...payload, createdAt: serverTimestamp() });
    } else {
      await updateDoc(doc(db, 'promotions', id), payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `promotions/${id}`);
  }
}

export async function deletePromotionAdmin(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'promotions', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `promotions/${id}`);
  }
}

export async function fetchAdminUsers(): Promise<AdminUserRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'admin_users'), limit(100)));
    return snap.docs.map((d) => d.data() as AdminUserRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_users');
  }
}

export async function saveAdminUser(params: {
  uid: string;
  email: string;
  displayName: string;
  role: StaffRole;
  active: boolean;
  createdBy: string;
  isNew: boolean;
}): Promise<void> {
  const safeUid = params.uid.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  try {
    if (params.isNew) {
      await setDoc(doc(db, 'admin_users', safeUid), {
        uid: safeUid,
        email: params.email.trim().slice(0, 200),
        displayName: params.displayName.trim().slice(0, 120),
        role: params.role,
        active: params.active,
        createdBy: params.createdBy,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'admin_users', safeUid), {
        email: params.email.trim().slice(0, 200),
        displayName: params.displayName.trim().slice(0, 120),
        role: params.role,
        active: params.active,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `admin_users/${safeUid}`);
  }
}

export async function deleteAdminUser(uid: string): Promise<void> {
  const safeUid = uid.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  try {
    await deleteDoc(doc(db, 'admin_users', safeUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `admin_users/${safeUid}`);
  }
}

export async function fetchStaffInvites(): Promise<StaffInviteRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'staff_invites'), limit(100)));
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<StaffInviteRecord, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'staff_invites');
  }
}

export async function saveStaffInvite(params: {
  email: string;
  displayName: string;
  role: Exclude<StaffRole, 'super_admin'>;
  active: boolean;
  invitedByUid: string;
  invitedByEmail: string;
}): Promise<string> {
  const cleanEmail = params.email.trim().toLowerCase().slice(0, 200);
  const id = staffInviteIdFromEmail(cleanEmail);
  try {
    const ref = doc(db, 'staff_invites', id);
    const existing = await getDoc(ref);
    const basePayload = {
      id,
      email: cleanEmail,
      displayName: params.displayName.trim().slice(0, 120) || cleanEmail.split('@')[0],
      role: params.role,
      active: Boolean(params.active),
      invitedByUid: params.invitedByUid,
      invitedByEmail: params.invitedByEmail.trim().slice(0, 200),
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await updateDoc(ref, basePayload);
    } else {
      await setDoc(ref, {
        ...basePayload,
        claimedUid: null,
        createdAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `staff_invites/${id}`);
  }
}

export async function deleteStaffInvite(inviteId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'staff_invites', inviteId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `staff_invites/${inviteId}`);
  }
}

export async function recordAuditLog(params: {
  actorUid: string;
  actorEmail: string;
  actorRole?: string;
  action: string;
  targetCollection: string;
  targetId?: string;
  details?: string;
}): Promise<void> {
  const id = makeSafeId('aud');
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      actorUid: params.actorUid,
      actorEmail: params.actorEmail.slice(0, 200),
      actorRole: (params.actorRole || 'admin').slice(0, 40),
      action: params.action.slice(0, 120),
      targetCollection: params.targetCollection.slice(0, 60),
      targetId: (params.targetId || '').slice(0, 128),
      details: (params.details || '').slice(0, 1000),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit log fallback
  }
}

export async function fetchAuditLogsAdmin(): Promise<AuditLogRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(100)),
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogRecord, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'audit_logs');
  }
}

export async function recordSyncLog(params: {
  orderId: string;
  orderNumber: string;
  action: string;
  status: string;
  externalId?: string | null;
  message?: string;
  actorUid?: string;
}): Promise<void> {
  const id = makeSafeId('sync');
  try {
    await setDoc(doc(db, 'synchronization_logs', id), {
      orderId: params.orderId,
      orderNumber: params.orderNumber.slice(0, 40),
      action: params.action.slice(0, 80),
      status: params.status.slice(0, 60),
      externalId: params.externalId || null,
      message: (params.message || '').slice(0, 1000),
      actorUid: params.actorUid || '',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `synchronization_logs/${id}`);
  }
}

export async function fetchSyncLogsAdmin(): Promise<SyncLogRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'synchronization_logs'), orderBy('createdAt', 'desc'), limit(100)),
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SyncLogRecord, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'synchronization_logs');
  }
}

export async function fetchBackupsAdmin(): Promise<BackupRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'backups'), orderBy('createdAt', 'desc'), limit(50)),
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BackupRecord, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'backups');
  }
}

export async function createFullBackupSnapshot(params: {
  actorUid: string;
  actorEmail: string;
}): Promise<{ backupId: string; snapshotJson: string; totalRecords: number }> {
  const collectionsToExport = [
    'categories',
    'products',
    'orders',
    'customers',
    'payments',
    'promotions',
    'settings',
    'audit_logs',
    'synchronization_logs',
  ];
  const snapshot: Record<string, unknown[]> = {};
  let totalRecords = 0;

  try {
    for (const colName of collectionsToExport) {
      const snap = await getDocs(query(collection(db, colName), limit(500)));
      snapshot[colName] = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
      totalRecords += snap.docs.length;
    }

    const backupId = makeSafeId('bkp');
    await setDoc(doc(db, 'backups', backupId), {
      type: 'manual',
      collections: collectionsToExport,
      totalRecords,
      createdByUid: params.actorUid,
      createdByEmail: params.actorEmail,
      status: 'completed',
      notes: 'Copia JSON restaurable exportada desde el panel de administración.',
      createdAt: serverTimestamp(),
    });

    return {
      backupId,
      snapshotJson: JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          project: 'Todo En Uno Market España',
          version: 2,
          collections: snapshot,
        },
        null,
        2,
      ),
      totalRecords,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'backups');
  }
}

export async function subscribeNewsletter(email: string): Promise<void> {
  const id = makeSafeId('sub');
  try {
    await setDoc(doc(db, 'newsletter_subscribers', id), {
      email: email.trim().toLowerCase().slice(0, 200),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `newsletter_subscribers/${id}`);
  }
}

export async function saveIntegrationStatus(params: {
  provider: 'dropea';
  configured: boolean;
  spainCoverageVerified: boolean;
  spainCodVerified: boolean;
  spainTariffsVerified: boolean;
  dropeaStoreId?: number | null;
  notes: string;
}): Promise<void> {
  try {
    await setDoc(doc(db, 'integrations', params.provider), {
      provider: params.provider,
      configured: params.configured,
      spainCoverageVerified: params.spainCoverageVerified,
      spainCodVerified: params.spainCodVerified,
      spainTariffsVerified: params.spainTariffsVerified,
      dropeaStoreId: params.dropeaStoreId ?? null,
      notes: params.notes.slice(0, 1000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `integrations/${params.provider}`);
  }
}

export async function fetchIntegrationsAdmin(): Promise<Record<string, unknown>[]> {
  try {
    const snap = await getDocs(query(collection(db, 'integrations'), limit(20)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'integrations');
  }
}

export async function fetchDropeaConnectionState(): Promise<DropeaConnectionState | null> {
  try {
    const snap = await getDoc(doc(db, 'settings_drafts', 'dropea_connection'));
    if (!snap.exists()) return null;
    const raw = snap.data() as { draft?: Partial<DropeaConnectionState> };
    if (!raw?.draft) return null;
    return raw.draft as DropeaConnectionState;
  } catch {
    return null;
  }
}

export async function saveDropeaConnectionState(state: DropeaConnectionState): Promise<void> {
  try {
    await setDoc(doc(db, 'settings_drafts', 'dropea_connection'), {
      draft: {
        ...state,
        updatedAt: new Date().toISOString(),
      },
      hasUnpublishedEdits: !state.accountAuthorizedByDropea,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings_drafts/dropea_connection');
  }
}

export async function fetchWebhookEventsAdmin(): Promise<WebhookEventRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'webhook_events'), orderBy('createdAt', 'desc'), limit(120)),
    );
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<WebhookEventRecord, 'id'>),
      reconciledToFirestore: true,
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'webhook_events');
  }
}

export async function recordWebhookEventAdmin(ev: WebhookEventRecord): Promise<void> {
  const safeId = ev.eventId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || makeSafeId('wh');
  try {
    const existing = await getDoc(doc(db, 'webhook_events', safeId));
    if (existing.exists()) return;
    await setDoc(doc(db, 'webhook_events', safeId), {
      eventId: ev.eventId.slice(0, 128),
      endpoint: ev.endpoint,
      topic: ev.topic.slice(0, 80),
      market: (ev.market || 'ES').slice(0, 20),
      resourceId: String(ev.resourceId || '').slice(0, 80),
      externalOrderId: ev.externalOrderId ? String(ev.externalOrderId).slice(0, 128) : null,
      rawStatus: ev.rawStatus ? String(ev.rawStatus).slice(0, 80) : null,
      subStatus: ev.subStatus ? String(ev.subStatus).slice(0, 80) : null,
      trackingNumber: ev.trackingNumber ? String(ev.trackingNumber).slice(0, 120) : null,
      trackingUrl: ev.trackingUrl ? String(ev.trackingUrl).slice(0, 500) : null,
      signatureValid: Boolean(ev.signatureValid),
      outcome: ev.outcome,
      details: (ev.details || '').slice(0, 1000),
      eventAt: (ev.eventAt || ev.receivedAt).slice(0, 80),
      receivedAt: ev.receivedAt.slice(0, 80),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `webhook_events/${safeId}`);
  }
}

export async function fetchDropeaIssuesAdmin(): Promise<DropeaIssueRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'dropea_issues'), orderBy('updatedAt', 'desc'), limit(100)),
    );
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<DropeaIssueRecord, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'dropea_issues');
  }
}

export async function upsertDropeaIssueAdmin(issue: DropeaIssueRecord): Promise<void> {
  const safeId = `issue_${issue.issueId}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  try {
    const ref = doc(db, 'dropea_issues', safeId);
    const snap = await getDoc(ref);
    const payload = {
      issueId: Number(issue.issueId),
      orderNumber: issue.orderNumber ? String(issue.orderNumber).slice(0, 40) : null,
      externalOrderId: issue.externalOrderId ? String(issue.externalOrderId).slice(0, 128) : null,
      trackingNumber: issue.trackingNumber ? String(issue.trackingNumber).slice(0, 120) : null,
      carrier: issue.carrier ? String(issue.carrier).slice(0, 80) : null,
      type: String(issue.type || 'GENERAL_INCIDENCE').slice(0, 80),
      status: String(issue.status || 'OPEN').slice(0, 60),
      isActive: Boolean(issue.isActive),
      description: issue.description ? String(issue.description).slice(0, 500) : null,
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `dropea_issues/${safeId}`);
  }
}

export async function fetchSecurityEventsAdmin(): Promise<SecurityEventRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'security_events'), orderBy('createdAt', 'desc'), limit(80)),
    );
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<SecurityEventRecord, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'security_events');
  }
}
