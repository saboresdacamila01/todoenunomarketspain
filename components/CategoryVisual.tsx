'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { Car, Dumbbell, Home, Luggage, PawPrint, Smartphone, Sparkles, Tag, Watch } from 'lucide-react';
import { DEFAULT_CATEGORIES } from '@/lib/constants';
import type { CategoryRecord } from '@/lib/types';

const FALLBACK_ARTWORK: Record<
  string,
  { bg: string; ring: string; accent: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  paw: {
    bg: 'from-amber-50 via-orange-50 to-slate-100',
    ring: 'ring-orange-200/80',
    accent: 'text-[#FF6B00]',
    Icon: PawPrint,
  },
  car: {
    bg: 'from-slate-100 via-blue-50 to-slate-200',
    ring: 'ring-blue-200/80',
    accent: 'text-[#0077FF]',
    Icon: Car,
  },
  luggage: {
    bg: 'from-sky-50 via-slate-50 to-blue-100',
    ring: 'ring-sky-200/80',
    accent: 'text-[#0B1B3A]',
    Icon: Luggage,
  },
  tag: {
    bg: 'from-orange-50 via-amber-50 to-rose-50',
    ring: 'ring-orange-300/80',
    accent: 'text-[#FF6B00]',
    Icon: Tag,
  },
  smartphone: {
    bg: 'from-slate-100 to-blue-50',
    ring: 'ring-blue-200',
    accent: 'text-[#0077FF]',
    Icon: Smartphone,
  },
  home: {
    bg: 'from-stone-100 to-slate-100',
    ring: 'ring-slate-200',
    accent: 'text-[#0B1B3A]',
    Icon: Home,
  },
  sparkles: {
    bg: 'from-amber-50 to-stone-100',
    ring: 'ring-amber-200',
    accent: 'text-amber-700',
    Icon: Sparkles,
  },
  watch: {
    bg: 'from-stone-100 to-neutral-100',
    ring: 'ring-stone-200',
    accent: 'text-[#0B1B3A]',
    Icon: Watch,
  },
  dumbbell: {
    bg: 'from-slate-100 to-slate-200',
    ring: 'ring-slate-300',
    accent: 'text-[#0B1B3A]',
    Icon: Dumbbell,
  },
};

export function CategoryVisual({
  category,
  sizeClass = 'w-20 h-20 sm:w-24 sm:h-24',
}: {
  category: CategoryRecord;
  sizeClass?: string;
}) {
  const [imgError, setImgError] = useState(false);
  const art = FALLBACK_ARTWORK[category.iconKey || 'tag'] || FALLBACK_ARTWORK.tag;
  const IconComp = art.Icon;

  const defaultDef = DEFAULT_CATEGORIES.find((d) => d.id === category.id || d.slug === category.slug);
  const resolvedImageUrl = category.imageUrl || defaultDef?.imageUrl || '';

  return (
    <div
      className={`relative ${sizeClass} rounded-full overflow-hidden bg-gradient-to-br ${art.bg} ring-1 ${art.ring} shadow-sm flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105`}
    >
      {resolvedImageUrl && !imgError ? (
        <Image
          src={resolvedImageUrl}
          alt={category.name}
          fill
          sizes="160px"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="object-cover"
        />
      ) : (
        <div className="relative w-full h-full flex flex-col items-center justify-center p-3">
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white/95 shadow-sm border border-white flex items-center justify-center">
            <IconComp className={`w-6 h-6 sm:w-7 sm:h-7 ${art.accent}`} />
          </div>
        </div>
      )}
    </div>
  );
}
