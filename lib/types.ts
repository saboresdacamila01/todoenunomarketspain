export type StaffRole =
  | 'super_admin'
  | 'admin'
  | 'order_manager'
  | 'product_manager'
  | 'employee';

export type UserRole = StaffRole | 'customer';

export type SupportedCurrency = 'EUR' | 'USD' | 'GBP' | 'MZN';

export type ProductStatus =
  | 'draft'
  | 'review'
  | 'published'
  | 'paused'
  | 'archived';

export type PaymentMethod = 'cod';

export type PaymentStatus =
  | 'pending'
  | 'paid_verified'
  | 'failed'
  | 'refunded';

export type InternalOrderStatus =
  | 'new'
  | 'pending_confirmation'
  | 'confirmed'
  | 'preparing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export type DropeaSyncStatus =
  | 'pending_send'
  | 'sending'
  | 'sent'
  | 'error'
  | 'inconclusive'
  | 'requires_manual'
  | 'created_manually'
  | 'pending_dropea_approval'
  | 'approved_in_dropea'
  | 'rejected'
  | 'preparing'
  | 'shipped_to_customer'
  | 'delivered';

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface UserPrivateInfo {
  uid: string;
  email: string;
  phone?: string;
  country?: string;
  state?: string;
  city?: string;
  postalCode?: string;
  address?: string;
  deliveryReference?: string;
  updatedAt: unknown;
}

export interface CustomerRecord {
  uid: string;
  fullName: string;
  email: string;
  phone?: string;
  country: string;
  state?: string;
  city?: string;
  postalCode?: string;
  address?: string;
  deliveryReference?: string;
  ordersCount?: number;
  totalSpentEur?: number;
  totalSpentMxn?: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface AdminUserRecord {
  uid: string;
  email: string;
  displayName: string;
  role: StaffRole;
  active: boolean;
  createdBy?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface StaffInviteRecord {
  id: string;
  email: string;
  displayName: string;
  role: Exclude<StaffRole, 'super_admin'>;
  active: boolean;
  invitedByUid: string;
  invitedByEmail: string;
  claimedUid?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CategoryRecord {
  id: string;
  name: string;
  slug: string;
  description?: string;
  imageUrl?: string;
  iconKey?: string;
  subcategories?: string[];
  order: number;
  active: boolean;
  showOnHomepage: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProductVariant {
  id: string;
  dropeaVariantId?: number | null;
  name: string;
  sku?: string;
  priceEur?: number;
  priceMxn?: number;
  supplierPriceEur?: number;
  recommendedSalePriceEur?: number;
  stock?: number;
  imageUrl?: string;
  options?: Record<string, string>;
  weight?: number;
  ean?: string;
}

export interface ProductSyncMeta {
  dropeaStoreId?: number | null;
  lastSyncAt?: string | null;
  lastSyncStatus?: 'synced' | 'changes_detected' | 'error';
  lastSyncError?: string | null;
  lastSupplierPriceEur?: number | null;
  lastStock?: number | null;
}

export interface ProductSpec {
  label: string;
  value: string;
}

export interface ProductFaq {
  question: string;
  answer: string;
}

export interface ProductRecord {
  id: string;
  internalId: string;
  dropeaId?: string;
  sku: string;
  name: string;
  slug: string;
  categoryId: string;
  categoryName?: string;
  subcategory?: string;
  description?: string;
  priceEur: number;
  promoPriceEur?: number | null;
  priceMxn?: number;
  promoPriceMxn?: number | null;
  images?: string[];
  videos?: string[];
  variants?: ProductVariant[];
  benefits?: string[];
  specifications?: ProductSpec[];
  faqs?: ProductFaq[];
  stock?: number | null;
  status: ProductStatus;
  featured?: boolean;
  bestSeller?: boolean;
  isNew?: boolean;
  recommended?: boolean;
  isOffer?: boolean;
  shippingInfo?: string;
  warranty?: string;
  seoTitle?: string;
  seoDescription?: string;
  salesCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProductAdminMeta {
  productId: string;
  supplierPriceEur?: number | null;
  recommendedSalePriceEur?: number | null;
  estimatedMarginEur?: number | null;
  supplierPriceMxn?: number | null;
  estimatedMarginMxn?: number | null;
  dropeaSourceUrl?: string;
  dropeaLogisticsNote?: string;
  hasUnpublishedEdits: boolean;
  draftPayload?: (Partial<ProductRecord> & {
    _syncMetaOnly?: boolean;
    syncMeta?: ProductSyncMeta;
  }) | null;
  syncMeta?: ProductSyncMeta | null;
  updatedAt?: unknown;
}

export interface DropeaCategoryItem {
  categoryId: number;
  name: string;
  parentId: number | null;
}

export interface DropeaDomainVerification {
  status: string;
  txtRecordName: string | null;
  txtRecordValue: string | null;
  lastCheckResult: string | null;
  autoCheckUntil: string | null;
}

export interface DropeaShopRecord {
  id: number;
  name: string;
  domain: string;
  email: string | null;
  storeType: string;
  status: string;
  active: boolean;
  domainVerification: DropeaDomainVerification | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface DropeaConnectionState {
  storeName: string;
  storeEmail: string;
  storeUrl: string;
  storeType: 'GENERIC';
  dropeaStoreId: number | null;
  registrationStatus: string;
  emailVerified: boolean | null;
  domainVerificationStatus: string;
  txtRecordName: string | null;
  txtRecordValue: string | null;
  lastDomainCheckResult: string | null;
  autoCheckUntil: string | null;
  apiAuthorized: boolean;
  accountAuthorizedByDropea: boolean;
  accountBlockReason: string;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  updatedAt?: string;
}

export interface CustomerSnapshot {
  fullName: string;
  email: string;
  phone: string;
  country: string;
  state: string;
  city: string;
  postalCode: string;
  address: string;
  deliveryReference?: string;
}

export interface OrderItemSnapshot {
  productId: string;
  dropeaId?: string;
  dropeaVariantId?: number | null;
  sku: string;
  name: string;
  variant?: string;
  quantity: number;
  unitPriceEur: number;
  lineTotalEur: number;
  unitPriceMxn?: number;
  lineTotalMxn?: number;
  imageUrl?: string;
}

export interface OrderHistoryEvent {
  timestamp: string;
  actor: string;
  note: string;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  userId: string;
  customerSnapshot: CustomerSnapshot;
  items: OrderItemSnapshot[];
  subtotalEur?: number;
  discountEur?: number;
  shippingEur?: number;
  totalEur: number;
  totalMxn?: number;
  displayCurrency?: SupportedCurrency;
  chargedCurrency?: string;
  chargedAmount?: number;
  paymentMethod: PaymentMethod | string;
  paymentStatus: PaymentStatus | string;
  internalStatus: InternalOrderStatus;
  dropeaStatus: DropeaSyncStatus;
  externalDropeaId?: string | null;
  dropeaRawStatus?: string | null;
  dropeaSubStatus?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  manualNotes?: string | null;
  manualCreatedAt?: string | null;
  lastTransmitAttemptAt?: string | null;
  lastErrorMessage?: string | null;
  promoCode?: string | null;
  history?: OrderHistoryEvent[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PaymentRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  userId: string;
  method: PaymentMethod | string;
  amountEur: number;
  amountMxn?: number;
  chargedCurrency?: string;
  chargedAmount?: number;
  status: PaymentStatus | string;
  webhookVerified: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PromotionRecord {
  id: string;
  title: string;
  code: string;
  discountType: 'percentage' | 'fixed_eur' | 'fixed_mxn';
  discountValue: number;
  minOrderEur?: number;
  minOrderMxn?: number;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoreSettings {
  storeName: string;
  slogan: string;
  logoUrl?: string;
  bannerUrl?: string;
  mobileBannerUrl?: string;
  topAnnouncement?: string;
  primaryColor?: string;
  accentColor?: string;
  ctaColor?: string;
  contactEmail?: string;
  whatsappUrl?: string;
  whatsappEnabled?: boolean;
  whatsappNumber?: string;
  defaultCountry?: string;
  defaultCurrency: SupportedCurrency;
  codEnabled: boolean;
  dropeaSpainVerified?: boolean;
  shippingInfo?: string;
  returnPolicy?: string;
  privacyPolicy?: string;
  cookiesPolicy?: string;
  termsAndConditions?: string;
  legalNotice?: string;
  socialLinks?: {
    facebook?: string;
    instagram?: string;
    tiktok?: string;
    whatsapp?: string;
  };
  faqs?: ProductFaq[];
  updatedAt?: unknown;
}

export interface ExchangeRatesRecord {
  base: 'EUR';
  rates: Record<SupportedCurrency, number>;
  source: string;
  updatedAt: string;
}

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole?: string;
  action: string;
  targetCollection: string;
  targetId?: string;
  details?: string;
  createdAt?: unknown;
}

export interface SyncLogRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  action: string;
  status: string;
  externalId?: string | null;
  message?: string;
  actorUid?: string;
  createdAt?: unknown;
}

export interface BackupRecord {
  id: string;
  type: 'manual' | 'scheduled';
  collections: string[];
  totalRecords: number;
  createdByUid: string;
  createdByEmail?: string;
  status: 'completed' | 'failed';
  notes?: string;
  createdAt?: unknown;
}

export interface WebhookEventRecord {
  id: string;
  eventId: string;
  endpoint: 'orders' | 'issues';
  topic: string;
  market: string;
  resourceId: number | string;
  externalOrderId?: string | null;
  rawStatus?: string | null;
  subStatus?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  signatureValid: boolean;
  outcome: 'processed' | 'duplicate' | 'rejected' | 'ignored';
  details?: string;
  eventAt?: string;
  receivedAt: string;
  reconciledToFirestore?: boolean;
}

export interface DropeaIssueRecord {
  id: string;
  issueId: number;
  externalOrderId?: string | null;
  orderId?: string | null;
  orderNumber?: string | null;
  trackingNumber?: string | null;
  carrier?: string | null;
  type: string;
  status: string;
  isActive: boolean;
  description?: string | null;
  allowedOptions?: string[];
  updatedAt?: unknown;
  createdAt?: unknown;
}

export interface CartItem {
  productId: string;
  slug: string;
  name: string;
  sku: string;
  dropeaId?: string;
  dropeaVariantId?: number | null;
  variant?: string;
  unitPriceEur: number;
  quantity: number;
  imageUrl?: string;
}

export interface AdminRecoveryCodeMetadata {
  uid: string;
  codeId: string;
  algorithm: 'scrypt-v1';
  active: boolean;
  createdByUid: string;
  lastRotatedReason?: string | null;
  generatedAt: string | null;
  usedAt?: string | null;
  invalidatedAt?: string | null;
}

export interface SecurityEventRecord {
  id: string;
  eventType:
    | 'login_success'
    | 'login_failed'
    | 'rate_limit_locked'
    | 'password_reset_requested'
    | 'emergency_code_generated'
    | 'emergency_code_invalidated'
    | 'emergency_recovery_success'
    | 'emergency_recovery_failed'
    | 'bootstrap_super_admin'
    | 'bootstrap_blocked';
  emailMasked: string;
  targetUid?: string | null;
  actorUid?: string | null;
  outcome: 'success' | 'blocked' | 'failed';
  details: string;
  source: 'server' | 'client';
  createdAt?: unknown;
}

export interface AdminSecurityCapabilities {
  iamAvailable: boolean;
  firestoreAdmin: boolean;
  authAdmin: boolean;
  source: 'service_account_env' | 'adc' | 'none';
  diagnosticReason: string;
  bootstrapTokenConfigured: boolean;
}

