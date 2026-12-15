'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { useStore } from '@/components/providers/StoreProvider';

export function CartDrawer() {
  const {
    cart,
    cartOpen,
    setCartOpen,
    updateCartQuantity,
    removeFromCart,
    cartSubtotalEur,
    formatMoney,
    currency,
  } = useStore();

  if (!cartOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        onClick={() => setCartOpen(false)}
        className="fixed inset-0 bg-[#0B1B3A]/50 backdrop-blur-[1px]"
      />
      <aside className="relative z-10 w-full max-w-md bg-white h-full flex flex-col shadow-2xl border-l border-slate-200">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-[#0B1B3A]" />
            <h2 className="text-base font-bold text-[#0B1B3A]">Tu carrito</h2>
          </div>
          <button
            type="button"
            onClick={() => setCartOpen(false)}
            aria-label="Cerrar carrito"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {cart.length === 0 ? (
            <div className="text-center py-16 px-4">
              <ShoppingBag className="w-12 h-12 text-slate-300 mx-auto mb-3 stroke-[1.5]" />
              <p className="text-sm font-semibold text-[#0B1B3A] mb-1">
                Tu carrito está vacío
              </p>
              <p className="text-xs text-slate-500 mb-5">
                Explora nuestro catálogo y añade tus artículos favoritos para empezar tu pedido.
              </p>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="px-5 py-2.5 rounded-lg bg-[#0B1B3A] text-white text-sm font-semibold hover:bg-[#132954] cursor-pointer"
              >
                Seguir explorando
              </button>
            </div>
          ) : (
            cart.map((item) => (
              <div
                key={`${item.productId}_${item.variant || ''}`}
                className="flex gap-3.5 pb-4 border-b border-slate-100"
              >
                <div className="relative w-20 h-20 rounded-lg bg-slate-100 border border-slate-200 overflow-hidden shrink-0">
                  {item.imageUrl ? (
                    <Image
                      src={item.imageUrl}
                      alt={item.name}
                      fill
                      sizes="80px"
                      referrerPolicy="no-referrer"
                      className="object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-400">
                      <ShoppingBag className="w-6 h-6" />
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <Link
                    href={`/producto/${item.slug}`}
                    onClick={() => setCartOpen(false)}
                    className="text-sm font-semibold text-[#0B1B3A] hover:text-[#0077FF] line-clamp-2"
                  >
                    {item.name}
                  </Link>
                  {item.variant && (
                    <p className="text-xs text-slate-500 mt-0.5">Opción: {item.variant}</p>
                  )}
                  <p className="text-sm font-bold text-[#0B1B3A] font-mono tabular-nums mt-1">
                    {formatMoney(item.unitPriceEur * item.quantity)}
                  </p>

                  <div className="flex items-center justify-between mt-2.5">
                    <div className="inline-flex items-center border border-slate-200 rounded-lg">
                      <button
                        type="button"
                        aria-label="Disminuir cantidad"
                        onClick={() =>
                          updateCartQuantity(item.productId, item.variant, item.quantity - 1)
                        }
                        className="p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-3 text-xs font-semibold font-mono tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label="Aumentar cantidad"
                        onClick={() =>
                          updateCartQuantity(item.productId, item.variant, item.quantity + 1)
                        }
                        className="p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <button
                      type="button"
                      aria-label="Eliminar producto"
                      onClick={() => removeFromCart(item.productId, item.variant)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {cart.length > 0 && (
          <div className="p-5 border-t border-slate-200 bg-slate-50 space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">Subtotal ({currency})</span>
              <span className="text-lg font-extrabold text-[#0B1B3A] font-mono tabular-nums">
                {formatMoney(cartSubtotalEur)}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Precios oficiales en euros (€). Al finalizar la compra confirmarás tu entrega en España
              con{' '}
              <strong className="font-extrabold uppercase tracking-wide text-green-700">
                PAGO CONTRA REEMBOLSO
              </strong>
              .
            </p>
            <Link
              href="/checkout"
              onClick={() => setCartOpen(false)}
              className="w-full inline-flex items-center justify-center px-5 py-3 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-bold transition-colors shadow-sm"
            >
              Finalizar compra
            </Link>
          </div>
        )}
      </aside>
    </div>
  );
}
