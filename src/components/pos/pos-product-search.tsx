'use client';

import { useMemo, useState } from 'react';
import { Check, Package, Search, X } from 'lucide-react';
import type { BranchInventory, Product } from '@/types';
import { formatKES, hasEmptyState } from '@/lib/formatters';
import { compareProducts } from '@/lib/product-order';
import { fieldBaseClass } from './pos-ui';

interface Props {
  idPrefix?: string;
  products: Product[];
  inventory: BranchInventory[];
  branchId: string;
  inCart: Set<string>;
  isHistorical?: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onPick: (product: Product) => void;
}

const defaultPrice = (p: Product) =>
  hasEmptyState(p) ? p.refill_price_kes : p.accessory_price_kes || p.complete_price_kes;

export function PosProductSearch({
  idPrefix = 'pos',
  products,
  inventory,
  branchId,
  inCart,
  isHistorical = false,
  inputRef,
  onPick,
}: Props) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const matches = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return products
      .filter(
        (p) =>
          p.is_active &&
          words.every((w) =>
            [p.name, p.brand, p.category, p.size_kg ? `${p.size_kg}kg ${p.size_kg}` : '']
              .join(' ')
              .toLowerCase()
              .includes(w),
          ),
      )
      .sort(compareProducts)
      .slice(0, 8);
  }, [products, query]);

  const stockFor = (productId: string) =>
    inventory.find((r) => r.branch_id === branchId && r.product_id === productId)?.full_units ?? 0;

  const pick = (product: Product) => {
    const stock = stockFor(product.id);
    if (!isHistorical && stock <= 0) return;
    onPick(product);
    setQuery('');
    setOpen(false);
    setActive(0);
    if (typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches) {
      requestAnimationFrame(() => inputRef.current?.focus());
    } else {
      inputRef.current?.blur();
    }
  };

  const showList = open && query.trim().length > 0;

  return (
    <div
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setOpen(false);
        }
      }}
    >
      <label htmlFor={`${idPrefix}-product-search`} className="sr-only">
        Add product
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
        <input
          ref={inputRef}
          id={`${idPrefix}-product-search`}
          role="combobox"
          aria-expanded={showList}
          aria-controls={`${idPrefix}-product-results`}
          aria-activedescendant={showList && matches[active] ? `${idPrefix}-product-${matches[active].id}` : undefined}
          autoComplete="off"
          enterKeyHint="search"
          className={`${fieldBaseClass} pl-10 pr-11`}
          placeholder="Search brand, size or name, e.g. total 13"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
            else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((i) => Math.min(matches.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter' && matches[active]) {
              e.preventDefault();
              pick(matches[active]);
            }
          }}
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            className="absolute right-1 top-1/2 flex min-h-[40px] min-w-[40px] -translate-y-1/2 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 md:h-7 md:w-7 md:min-h-0 md:min-w-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {showList && (
        <ul
          id={`${idPrefix}-product-results`}
          role="listbox"
          className="absolute z-50 mt-1 max-h-[min(22rem,50dvh)] w-full overflow-y-auto rounded-md border border-slate-300 bg-white shadow-xl"
        >
          {matches.length ? (
            matches.map((p, i) => {
              const stock = stockFor(p.id);
              const outOfStock = !isHistorical && stock <= 0;
              return (
                <li key={p.id} role="presentation">
                  <button
                    type="button"
                    role="option"
                    id={`${idPrefix}-product-${p.id}`}
                    aria-selected={i === active}
                    disabled={outOfStock}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => pick(p)}
                    className={`flex min-h-[48px] w-full items-center justify-between gap-3 border-b border-slate-100 px-3 py-2 text-left last:border-0 md:min-h-10 md:py-1.5 ${
                      outOfStock ? 'cursor-not-allowed bg-slate-50 opacity-65' : i === active ? 'bg-orange-50' : ''
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 truncate text-sm font-medium text-slate-950 md:text-[13px]">
                        {p.name}
                        {inCart.has(p.id) && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                            <Check className="h-3 w-3" aria-hidden="true" />
                            In sale
                          </span>
                        )}
                      </span>
                      <span className={`text-xs md:text-[11px] ${outOfStock ? 'font-semibold text-red-700' : 'text-slate-600'}`}>
                        {p.brand}
                        {p.size_kg ? ` · ${p.size_kg}kg` : ''} ·{' '}
                        {isHistorical ? 'Past date' : outOfStock ? 'Out of stock' : `${stock} in stock`}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-950 md:text-[13px]">
                      {formatKES(defaultPrice(p))}
                    </span>
                  </button>
                </li>
              );
            })
          ) : (
            <li className="flex items-center gap-2 p-4 text-sm text-slate-600">
              <Package className="h-4 w-4" aria-hidden="true" />
              No active product matches “{query.trim()}”.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
