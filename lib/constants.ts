import type {
  CategoryRecord,
  DropeaSyncStatus,
  InternalOrderStatus,
  ProductStatus,
  StoreSettings,
  SupportedCurrency,
} from './types';

export const BOOTSTRAP_SUPER_ADMIN_EMAIL = 'kelvinzinio98@gmail.com';
export const SUPPORT_EMAIL_DEFAULT = 'todoenunomarket1@gmail.com';
export const PRODUCTION_SITE_URL = 'https://todoenunomarket.vercel.app';

export const STAFF_ROLE_LABELS: Record<
  'super_admin' | 'admin' | 'order_manager' | 'product_manager' | 'employee' | 'customer',
  string
> = {
  super_admin: 'Super Administrador',
  admin: 'Administrador',
  order_manager: 'Gestor de pedidos',
  product_manager: 'Gestor de productos',
  employee: 'Operador / Consulta',
  customer: 'Cliente',
};

export const SLUG_REGEX = /^[a-z0-9-]+$/;
export const ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export const FIELD_LIMITS = {
  NAME_MAX: 180,
  SLUG_MAX: 200,
  SKU_MAX: 80,
  DESCRIPTION_MAX: 10000,
  ADDRESS_MAX: 300,
  NOTES_MAX: 500,
} as const;

export const CURRENCY_META: Record<
  SupportedCurrency,
  { code: SupportedCurrency; symbol: string; name: string; countryLabel: string }
> = {
  EUR: { code: 'EUR', symbol: '€', name: 'Euro', countryLabel: 'España (EUR €)' },
  USD: { code: 'USD', symbol: '$', name: 'Dólar estadounidense', countryLabel: 'USD ($)' },
  GBP: { code: 'GBP', symbol: '£', name: 'Libra esterlina', countryLabel: 'GBP (£)' },
  MZN: { code: 'MZN', symbol: 'MT', name: 'Metical mozambiqueño', countryLabel: 'MZN (MT)' },
};

export const DEFAULT_EXCHANGE_RATES: Record<SupportedCurrency, number> = {
  EUR: 1,
  USD: 1.09,
  GBP: 0.85,
  MZN: 69.5,
};

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: 'Todo En Uno Market',
  slogan: 'Compra Inteligente, Todo en un Solo Lugar.',
  logoUrl: '/assets/aistudio/d21b0099-a0d9-4615-ad8f-0ad1525929c6_39a20b0b.png',
  bannerUrl: '/assets/aistudio/d21b0099-a0d9-4615-ad8f-0ad1525929c6_39a20b0b.png',
  mobileBannerUrl: '/assets/aistudio/d21b0099-a0d9-4615-ad8f-0ad1525929c6_39a20b0b.png',
  topAnnouncement: 'Envíos a toda España · PAGO CONTRA REEMBOLSO',
  primaryColor: '#0B1B3A',
  accentColor: '#FF6B00',
  ctaColor: '#16A34A',
  contactEmail: SUPPORT_EMAIL_DEFAULT,
  whatsappUrl: '',
  whatsappEnabled: false,
  whatsappNumber: '',
  defaultCountry: 'España',
  defaultCurrency: 'EUR',
  codEnabled: true,
  dropeaSpainVerified: false,
  shippingInfo:
    'Realizamos envíos a toda España con PAGO CONTRA REEMBOLSO. Pide ahora y paga cómodamente al recibir tu pedido.',
  returnPolicy:
    'Conforme a la normativa española de consumo, dispones de 14 días naturales desde la recepción del pedido para desistir de tu compra, además de gestión de devoluciones por defectos de fabricación o incidencias de transporte conservando el embalaje original.',
  privacyPolicy:
    'Tratamos tus datos personales exclusivamente para gestionar pedidos, entregas en España y atención al cliente, conforme al Reglamento General de Protección de Datos (RGPD) y la LOPDGDD. Puedes ejercer tus derechos escribiendo a todoenunomarket1@gmail.com.',
  cookiesPolicy:
    'Esta tienda utiliza cookies técnicas y almacenamiento local estrictamente necesarios para conservar tu carrito de compras, lista de favoritos, sesión de usuario y preferencia de visualización de divisa.',
  termsAndConditions:
    'Todos los precios publicados se muestran y cobran en euros (€). Las conversiones a otras divisas tienen carácter meramente informativo. El método de pago disponible es el PAGO CONTRA REEMBOLSO en toda España.',
  legalNotice:
    'Titular comercial: Todo En Uno Market · Correo de atención al cliente: todoenunomarket1@gmail.com · Mercado principal: España. Los datos fiscales identificativos completos del titular deben completarse desde el panel administrativo antes del lanzamiento comercial definitivo.',
  socialLinks: {
    facebook: '',
    instagram: '',
    tiktok: '',
    whatsapp: '',
  },
  faqs: [
    {
      question: '¿Cómo funciona el PAGO CONTRA REEMBOLSO en España?',
      answer:
        'Pide ahora y paga cuando recibas tu pedido en el domicilio indicado mediante PAGO CONTRA REEMBOLSO en toda España.',
    },
    {
      question: '¿En qué moneda se muestran y cobran los precios?',
      answer:
        'Todos los precios oficiales y el importe final de compra están expresados en euros (EUR). Si seleccionas otra divisa en la barra superior, el equivalente mostrado es únicamente informativo.',
    },
    {
      question: '¿Cómo puedo hacer seguimiento de mis pedidos?',
      answer:
        'Accede a Mi cuenta y entra en la sección Mis pedidos para consultar en tiempo real el estado de confirmación, preparación y envío.',
    },
    {
      question: '¿Cómo contacto con atención al cliente?',
      answer:
        'Puedes escribirnos directamente a todoenunomarket1@gmail.com o utilizar el canal de WhatsApp cuando esté activo desde nuestro centro de ayuda.',
    },
  ],
};

export const DEFAULT_CATEGORIES: Omit<CategoryRecord, 'createdAt' | 'updatedAt'>[] = [
  {
    id: 'tecnologia-electronica',
    name: 'Tecnología y Electrónica',
    slug: 'tecnologia-y-electronica',
    description: 'Smartphones, sonido, relojes inteligentes y accesorios tecnológicos seleccionados.',
    imageUrl: '/images/brand/cat_electronica.jpg',
    iconKey: 'smartphone',
    subcategories: ['Audio y Auriculares', 'Smartwatches', 'Accesorios Tech', 'Informática'],
    order: 1,
    active: true,
    showOnHomepage: true,
  },
  {
    id: 'hogar-cocina',
    name: 'Hogar y Cocina',
    slug: 'hogar-y-cocina',
    description: 'Pequeños electrodomésticos, menaje, ordenación e iluminación para tu casa.',
    imageUrl: '/images/brand/cat_hogar_cocina.jpg',
    iconKey: 'home',
    subcategories: ['Cocina y Café', 'Ordenación', 'Iluminación', 'Limpieza del Hogar'],
    order: 2,
    active: true,
    showOnHomepage: true,
  },
  {
    id: 'belleza-cuidado-personal',
    name: 'Belleza y Cuidado Personal',
    slug: 'belleza-y-cuidado-personal',
    description: 'Cuidado facial, peluquería, bienestar personal y rutinas diarias.',
    imageUrl: '/images/brand/cat_belleza_personal.jpg',
    iconKey: 'sparkles',
    subcategories: ['Cuidado Facial', 'Moldeado y Cabello', 'Bienestar'],
    order: 3,
    active: true,
    showOnHomepage: true,
  },
  {
    id: 'moda-accesorios',
    name: 'Moda y Accesorios',
    slug: 'moda-y-accesorios',
    description: 'Bolsos, relojería, gafas de sol y complementos versátiles.',
    imageUrl: '/images/brand/cat_moda_accesorios.jpg',
    iconKey: 'watch',
    subcategories: ['Bolsos y Mochilas', 'Relojes', 'Gafas', 'Complementos'],
    order: 4,
    active: true,
    showOnHomepage: true,
  },
  {
    id: 'deportes-fitness',
    name: 'Deportes y Fitness',
    slug: 'deportes-y-fitness',
    description: 'Material de entrenamiento en casa, hidratación y actividad física.',
    imageUrl: '/images/brand/cat_deportes_fitness.jpg',
    iconKey: 'dumbbell',
    subcategories: ['Entrenamiento', 'Hidratación', 'Accesorios Deportivos'],
    order: 5,
    active: true,
    showOnHomepage: true,
  },
  {
    id: 'mascotas',
    name: 'Mascotas',
    slug: 'mascotas',
    description: 'Comederos, juguetes, paseo e higiene pensados para perros y gatos.',
    imageUrl: '/images/brand/cat_mascotas.jpg',
    iconKey: 'paw',
    subcategories: ['Perros', 'Gatos', 'Paseo e Higiene'],
    order: 6,
    active: true,
    showOnHomepage: true,
  },
  {
    id: 'automocion',
    name: 'Automoción',
    slug: 'automocion',
    description: 'Soportes magnéticos, cargadores, limpieza interior y organización para coche.',
    imageUrl: '/images/brand/cat_automocion.jpg',
    iconKey: 'car',
    subcategories: ['Accesorios Coche', 'Carga y Soportes', 'Limpieza Auto'],
    order: 7,
    active: true,
    showOnHomepage: true,
  },
  {
    id: 'viajes-estilo-de-vida',
    name: 'Viajes y Estilo de Vida',
    slug: 'viajes-y-estilo-de-vida',
    description: 'Equipaje de cabina, organizadores, mochilas y artículos prácticos para viajar.',
    imageUrl: '/images/brand/cat_viajes_estilo.jpg',
    iconKey: 'luggage',
    subcategories: ['Equipaje', 'Organizadores de Viaje', 'Estilo Diario'],
    order: 8,
    active: true,
    showOnHomepage: true,
  },
  {
    id: 'ofertas-especiales',
    name: 'Ofertas Especiales',
    slug: 'ofertas-especiales',
    description: 'Artículos seleccionados con descuentos reales y promociones activas.',
    imageUrl: '/images/brand/cat_ofertas_especiales.jpg',
    iconKey: 'tag',
    subcategories: ['Descuentos Activos', 'Destacados en Promoción'],
    order: 9,
    active: true,
    showOnHomepage: true,
  },
];

export const PRODUCT_STATUS_LABELS: Record<ProductStatus, string> = {
  draft: 'Borrador',
  review: 'En revisión',
  published: 'Publicado',
  paused: 'Pausado',
  archived: 'Archivado',
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  pending: 'Pendiente de cobro al recibir',
  paypal_captured_pending_webhook: 'Cobro previo registrado',
  paid_verified: 'Cobro verificado',
  failed: 'Fallido',
  refunded: 'Reembolsado',
};

export const INTERNAL_ORDER_STATUS_LABELS: Record<InternalOrderStatus, string> = {
  new: 'Nuevo',
  pending_confirmation: 'Pendiente de confirmación',
  confirmed: 'Confirmado',
  preparing: 'En preparación',
  shipped: 'Enviado',
  delivered: 'Entregado',
  cancelled: 'Cancelado',
};

export const DROPEA_STATUS_LABELS: Record<DropeaSyncStatus, string> = {
  pending_send: 'Pendiente de envío',
  sending: 'Enviando',
  sent: 'Enviada',
  error: 'Error',
  inconclusive: 'Respuesta inconclusa',
  requires_manual: 'Requiere gestión manual',
  created_manually: 'Creada manualmente',
  pending_dropea_approval: 'Pendiente de aprobación en Dropea',
  approved_in_dropea: 'Aprobada en Dropea',
  rejected: 'Rechazada',
  preparing: 'En preparación',
  shipped_to_customer: 'Enviada al cliente',
  delivered: 'Entregada',
};

export const SPANISH_PROVINCES = [
  'A Coruña',
  'Álava',
  'Albacete',
  'Alicante',
  'Almería',
  'Asturias',
  'Ávila',
  'Badajoz',
  'Barcelona',
  'Burgos',
  'Cáceres',
  'Cádiz',
  'Cantabria',
  'Castellón',
  'Ceuta',
  'Ciudad Real',
  'Córdoba',
  'Cuenca',
  'Girona',
  'Granada',
  'Guadalajara',
  'Guipúzcoa',
  'Huelva',
  'Huesca',
  'Illes Balears',
  'Jaén',
  'La Rioja',
  'Las Palmas',
  'León',
  'Lleida',
  'Lugo',
  'Madrid',
  'Málaga',
  'Melilla',
  'Murcia',
  'Navarra',
  'Ourense',
  'Palencia',
  'Pontevedra',
  'Salamanca',
  'Santa Cruz de Tenerife',
  'Segovia',
  'Sevilla',
  'Soria',
  'Tarragona',
  'Teruel',
  'Toledo',
  'Valencia',
  'Valladolid',
  'Vizcaya',
  'Zamora',
  'Zaragoza',
];
