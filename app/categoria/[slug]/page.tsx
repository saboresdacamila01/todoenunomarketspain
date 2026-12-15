import type { Metadata } from 'next';
import { DEFAULT_CATEGORIES } from '@/lib/constants';
import { CategoryPageView } from '@/components/CategoryPageView';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const cat = DEFAULT_CATEGORIES.find((c) => c.slug === slug || c.id === slug);

  if (!cat) {
    return {
      title: 'Categoría | Todo En Uno Market',
      description: 'Explora las categorías de Todo En Uno Market España en euros (€).',
    };
  }

  return {
    title: `${cat.name} en España`,
    description: `${cat.description || cat.name} Compra online en España con precios en euros (€) y pago contra reembolso.`,
    openGraph: {
      title: `${cat.name} | Todo En Uno Market España`,
      description: cat.description || `${cat.name} disponible en Todo En Uno Market.`,
      images: cat.imageUrl ? [{ url: cat.imageUrl }] : undefined,
    },
  };
}

export default async function CategoryRoutePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <CategoryPageView slug={slug} />;
}
