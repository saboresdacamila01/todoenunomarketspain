import type { Metadata } from 'next';
import { DM_Sans, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { StoreProvider } from '@/components/providers/StoreProvider';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700', '800'],
  variable: '--font-plus-jakarta',
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-dm-sans',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-jetbrains-mono',
});

const rawSiteUrl =
  process.env.APP_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : '') ||
  'https://todoenunomarket.vercel.app';
const siteUrl = rawSiteUrl.replace(/\/+$/, '');

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: 'Todo En Uno Market — Compra Inteligente, Todo en un Solo Lugar',
    template: '%s | Todo En Uno Market',
  },
  description:
    'Todo En Uno Market España: tecnología, hogar y cocina, belleza, moda, deportes, mascotas, automoción, viajes y ofertas especiales en euros (€) con PAGO CONTRA REEMBOLSO.',
  keywords: [
    'Todo En Uno Market',
    'tienda online España',
    'comprar online España',
    'pago contra reembolso',
    'tecnología y electrónica',
    'hogar y cocina',
    'ofertas especiales',
  ],
  openGraph: {
    title: 'Todo En Uno Market — Compra Inteligente, Todo en un Solo Lugar',
    description:
      'Tu tienda online generalista en España. Compra inteligente con precios claros en euros (€), envíos nacionales y PAGO CONTRA REEMBOLSO.',
    type: 'website',
    locale: 'es_ES',
    siteName: 'Todo En Uno Market',
    images: [
      {
        url: '/assets/aistudio/d21b0099-a0d9-4615-ad8f-0ad1525929c6_39a20b0b.png',
        width: 1280,
        height: 720,
        alt: 'Todo En Uno Market — Compra Inteligente, Todo en un Solo Lugar',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Todo En Uno Market — Compra Inteligente, Todo en un Solo Lugar',
    description:
      'Tu tienda online en España. Envíos nacionales, precios claros en euros (€) y PAGO CONTRA REEMBOLSO.',
    images: ['/assets/aistudio/d21b0099-a0d9-4615-ad8f-0ad1525929c6_39a20b0b.png'],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const organizationLd = {
    '@context': 'https://schema.org',
    '@type': 'Store',
    name: 'Todo En Uno Market',
    description: 'Compra Inteligente, Todo en un Solo Lugar.',
    url: siteUrl,
    currenciesAccepted: 'EUR, USD, GBP',
    areaServed: 'ES',
    email: 'todoenunomarket1@gmail.com',
  };

  return (
    <html
      lang="es-ES"
      className={`${plusJakarta.variable} ${dmSans.variable} ${jetbrainsMono.variable}`}
    >
      <body suppressHydrationWarning className="min-h-screen antialiased selection:bg-[#0077FF]/20">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationLd) }}
        />
        <ErrorBoundary>
          <StoreProvider>{children}</StoreProvider>
        </ErrorBoundary>
      </body>
    </html>
  );
}
