import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Acceso administrativo | Todo En Uno Market',
  description: 'Área privada de gestión interna.',
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
