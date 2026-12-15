'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUp, ExternalLink, Plus, Save, Trash2 } from 'lucide-react';
import { CategoryVisual } from '@/components/CategoryVisual';
import { deleteCategory, saveCategory, slugifyText } from '@/lib/store-service';
import type { CategoryRecord } from '@/lib/types';

export function AdminCategories({
  categories,
  onReload,
}: {
  categories: CategoryRecord[];
  onReload: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<CategoryRecord | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [subInput, setSubInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const startNew = () => {
    setIsNew(true);
    setEditing({
      id: `cat_${Date.now()}`,
      name: '',
      slug: '',
      description: '',
      imageUrl: '',
      iconKey: 'tag',
      subcategories: [],
      order: categories.length + 1,
      active: true,
      showOnHomepage: true,
    });
    setSubInput('');
  };

  const startEdit = (cat: CategoryRecord) => {
    setIsNew(false);
    setEditing({ ...cat, subcategories: cat.subcategories || [] });
    setSubInput((cat.subcategories || []).join(', '));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.name.trim()) return;
    setSaving(true);
    setStatusMsg('');
    try {
      const subs = subInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await saveCategory(
        {
          ...editing,
          slug: slugifyText(editing.slug || editing.name),
          subcategories: subs,
        },
        isNew,
      );
      setEditing(null);
      setStatusMsg('Categoría guardada correctamente.');
      await onReload();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Error al guardar categoría.');
    } finally {
      setSaving(false);
    }
  };

  const handleMove = async (cat: CategoryRecord, delta: number) => {
    await saveCategory({ ...cat, order: Math.max(0, cat.order + delta) }, false);
    await onReload();
  };

  const handleDelete = async (id: string) => {
    await deleteCategory(id);
    await onReload();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-[#0B1B3A]">Categorías y subcategorías</h2>
          <p className="text-sm text-slate-500">
            Administra imágenes únicas, orden, visibilidad en portada y páginas SEO (/categoria/...).
          </p>
        </div>
        <div className="flex flex-wrap gap-2 self-start">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B1B3A]"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#0077FF]" />
            Visualizar tienda
          </Link>
          <button
            type="button"
            onClick={startNew}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nueva categoría
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-[#0B1B3A]">
          {statusMsg}
        </div>
      )}

      {editing && (
        <form
          onSubmit={handleSave}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
        >
          <h3 className="text-base font-bold text-[#0B1B3A]">
            {isNew ? 'Crear categoría' : `Editar: ${editing.name}`}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nombre *</label>
              <input
                required
                value={editing.name}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    name: e.target.value,
                    slug: isNew ? slugifyText(e.target.value) : editing.slug,
                  })
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Slug URL (/categoria/...)
              </label>
              <input
                value={editing.slug}
                onChange={(e) => setEditing({ ...editing, slug: slugifyText(e.target.value) })}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Descripción corta SEO
              </label>
              <input
                value={editing.description || ''}
                onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                URL de imagen circular (ej. /images/brand/cat_electronica.jpg o HTTPS)
              </label>
              <input
                value={editing.imageUrl || ''}
                onChange={(e) => setEditing({ ...editing, imageUrl: e.target.value })}
                placeholder="/images/brand/cat_electronica.jpg"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Icono de respaldo
              </label>
              <select
                value={editing.iconKey || 'tag'}
                onChange={(e) => setEditing({ ...editing, iconKey: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm bg-white"
              >
                <option value="smartphone">Tecnología y Electrónica</option>
                <option value="home">Hogar y Cocina</option>
                <option value="sparkles">Belleza y Cuidado Personal</option>
                <option value="watch">Moda y Accesorios</option>
                <option value="dumbbell">Deportes y Fitness</option>
                <option value="paw">Mascotas</option>
                <option value="car">Automoción</option>
                <option value="luggage">Viajes y Estilo de Vida</option>
                <option value="tag">Ofertas Especiales</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Orden</label>
              <input
                type="number"
                value={editing.order}
                onChange={(e) => setEditing({ ...editing, order: Number(e.target.value) })}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Subcategorías (separadas por coma)
              </label>
              <input
                value={subInput}
                onChange={(e) => setSubInput(e.target.value)}
                placeholder="Audio y Auriculares, Smartwatches, Accesorios Tech"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm"
              />
            </div>
            <div className="sm:col-span-2 flex flex-wrap gap-6 pt-1">
              <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={editing.active}
                  onChange={(e) => setEditing({ ...editing, active: e.target.checked })}
                />
                Categoría activa
              </label>
              <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={editing.showOnHomepage}
                  onChange={(e) => setEditing({ ...editing, showOnHomepage: e.target.checked })}
                />
                Mostrar en portada
              </label>
            </div>
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Guardando...' : 'Guardar categoría'}
            </button>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="px-4 py-2.5 rounded-lg border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {categories.map((cat) => (
          <div
            key={cat.id}
            className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-4"
          >
            <CategoryVisual category={cat} sizeClass="w-16 h-16" />
            <div className="flex-1 min-w-0">
              <h4 className="text-sm font-bold text-[#0B1B3A] truncate">{cat.name}</h4>
              <p className="text-xs text-slate-500">
                Orden {cat.order} · {cat.active ? 'Activa' : 'Inactiva'} ·{' '}
                {cat.showOnHomepage ? 'En Inicio' : 'Oculta en Inicio'}
              </p>
              {cat.subcategories && cat.subcategories.length > 0 && (
                <p className="text-xs text-slate-400 truncate mt-0.5">
                  {cat.subcategories.join(' · ')}
                </p>
              )}
              <div className="flex items-center gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => startEdit(cat)}
                  className="text-xs font-semibold text-[#0077FF] hover:underline cursor-pointer"
                >
                  Editar
                </button>
                <Link
                  href={`/categoria/${cat.slug}`}
                  className="text-xs font-semibold text-slate-600 hover:text-[#0B1B3A]"
                >
                  Ver página
                </Link>
                <button
                  type="button"
                  onClick={() => void handleMove(cat, -1)}
                  aria-label="Subir orden"
                  className="p-1 text-slate-500 hover:text-[#0B1B3A] cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleMove(cat, 1)}
                  aria-label="Bajar orden"
                  className="p-1 text-slate-500 hover:text-[#0B1B3A] cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(cat.id)}
                  aria-label="Eliminar categoría"
                  className="p-1 text-slate-400 hover:text-rose-600 ml-auto cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
