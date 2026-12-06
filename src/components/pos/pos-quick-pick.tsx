'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { BranchInventory, Product } from '@/types';
import { formatKES, hasEmptyState } from '@/lib/formatters';
import { compareProducts } from '@/lib/product-order';

interface Props {
  products: Product[];
  inventory: BranchInventory[];
  branchId: string;
  cartQtyByProduct: Map<string, number>;
  isHistorical?: boolean;
  onPick: (product: Product) => void;
}

const defaultPrice = (p: Product) =>
  hasEmptyState(p) ? p.refill_price_kes : p.accessory_price_kes || p.complete_price_kes;

export function PosQuickPick({
  products,
  inventory,
  branchId,
  cartQtyByProduct,
  isHistorical = false,
  onPick,
}: Props) {
  const [chip, setChip] = useState<string>('all');
  const [expanded, setExpanded] = useState(false);

  const activeProducts = useMemo(() => products.filter((p) => p.is_active), [products]);

  const stockMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of inventory) {
      if (row.branch_id === branchId) {
        map.set(row.product_id, row.full_units ?? 0);
      }
    }
    return map;
  }, [inventory, branchId]);

  const chips = useMemo(() => {
    const cylinderSizes = Array.from(
      new Set(
        activeProducts
          .filter((p) => p.category === 'cylinder' && p.size_kg !== null && p.size_kg > 0)
          .map((p) => Number(p.size_kg)),
      ),
    ).sort((a, b) => a - b);

    const hasOther = activeProducts.some(
      (p) => p.category !== 'cylinder' || p.size_kg === null || p.size_kg <= 0,
    );

    const result: Array<{ id: string; label: string }> = [{ id: 'all', label: 'All' }];
    for (const size of cylinderSizes) {
      result.push({ id: `size-${size}`, label: `${size}kg` });
    }
    if (hasOther) {
      result.push({ id: 'other', label: 'Other' });
    }
    return result;
  }, [activeProducts]);

  const activeChip = chips.some((c) => c.id === chip) ? chip : 'all';

  const filteredProducts = useMemo(() => {
    const list = activeProducts.filter((p) => {
      if (activeChip === 'all') return true;
      if (activeChip === 'other') {
        return p.category !== 'cylinder' || p.size_kg === null || p.size_kg <= 0;
      }
      const targetSize = Number(activeChip.replace('size-', ''));
      return p.category === 'cylinder' && p.size_kg === targetSize;
    });

    return [...list].sort((a, b) => {
      const aStock = stockMap.get(a.id) ?? 0;
      const bStock = stockMap.get(b.id) ?? 0;
      const aAvail = isHistorical || aStock > 0 ? 0 : 1;
      const bAvail = isHistorical || bStock > 0 ? 0 : 1;
      if (aAvail !== bAvail) return aAvail - bAvail;
      return compareProducts(a, b);
    });
  }, [activeProducts, activeChip, stockMap, isHistorical]);

  if (activeProducts.length === 0) return null;

  const visibleProducts = expanded ? filteredProducts : filteredProducts.slice(0, 8);
  const hasMore = filteredProducts.length > 8;

  return (
    <div className="mt-2 rounded-md border border-slate-300 bg-white p-2">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div role="group" aria-label="Filter quick pick by cylinder size" className="flex flex-1 gap-1.5 overflow-x-auto pb-0.5">
          {chips.map((c) => {
            const selected = activeChip === c.id;
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  setChip(c.id);
                  setExpanded(false);
                }}
                className={`inline-flex min-h-[40px] shrink-0 items-center rounded-md border px-3 text-xs font-semibold transition md:min-h-[32px] md:px-2.5 ${
                  selected
                    ? 'border-orange-700 bg-orange-700 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>
        {hasMore && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 md:min-h-[32px]"
          >
            {expanded ? (
              <>
                Less <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              </>
            ) : (
              <>
                All ({filteredProducts.length}) <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </>
            )}
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-4">
        {visibleProducts.map((p) => {
          const stock = stockMap.get(p.id) ?? 0;
          const inCartQty = cartQtyByProduct.get(p.id) ?? 0;
          const outOfStock = !isHistorical && stock <= 0;
          const title = p.category === 'cylinder' && p.size_kg ? `${p.brand} ${p.size_kg}kg` : p.name;

          return (
            <button
              key={p.id}
              type="button"
              disabled={outOfStock}
              onClick={() => onPick(p)}
              className={`flex min-h-[58px] flex-col justify-between rounded-md border px-2.5 py-2 text-left transition ${
                outOfStock
                  ? 'cursor-not-allowed border-slate-200 bg-slate-50 opacity-65'
                  : inCartQty > 0
                    ? 'border-orange-600 bg-orange-50/70 hover:bg-orange-50 active:bg-orange-100'
                    : 'border-slate-300 bg-white hover:border-orange-400 hover:bg-orange-50/30 active:bg-slate-100'
              }`}
            >
              <div className="flex items-start justify-between gap-1.5">
                <span className="line-clamp-1 text-xs font-bold text-slate-950">{title}</span>
                {inCartQty > 0 && (
                  <span className="shrink-0 rounded bg-emerald-700 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-white">
                    ×{inCartQty}
                  </span>
                )}
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-1">
                <span className={`text-[11px] font-medium ${outOfStock ? 'text-red-700' : 'text-slate-600'}`}>
                  {isHistorical ? 'Past date' : outOfStock ? 'Out of stock' : `${stock} left`}
                </span>
                <span className="text-xs font-bold tabular-nums text-slate-900">
                  {formatKES(defaultPrice(p))}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
