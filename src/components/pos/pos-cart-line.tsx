'use client';

import { AlertTriangle, Minus, Plus, RotateCcw, X } from 'lucide-react';
import type { Branch, OrderType, Product } from '@/types';
import { formatKES, hasEmptyState } from '@/lib/formatters';
import { CYLINDER_BRANDS, WATER_BRANDS } from './pos-ui';
import { groupReturns, resizeReturns } from './pos-logic';

export interface PosLine {
  id: string;
  productId: string;
  productName: string;
  category: Product['category'];
  orderType: OrderType;
  outgoingBrand: string;
  cylinderSizeKg: number | null;
  quantity: number;
  unitPrice: number;
  listPrice: number;
  /** One returned-empty brand per unit sold (refill lines only). */
  returns: string[];
  branchId: string;
}

export const listPriceFor = (product: Product, type: OrderType) =>
  Number(
    type === 'refill'
      ? product.refill_price_kes
      : type === 'complete'
        ? product.complete_price_kes
        : product.accessory_price_kes || product.complete_price_kes,
  ) || 0;

export function newLine(product: Product, branchId: string): PosLine {
  const returnable = hasEmptyState(product);
  const orderType: OrderType = returnable ? 'refill' : 'accessory';
  const price = listPriceFor(product, orderType);
  return {
    id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    productId: product.id,
    productName: product.name,
    category: product.category,
    orderType,
    outgoingBrand: product.brand,
    cylinderSizeKg: product.size_kg,
    quantity: 1,
    unitPrice: price,
    listPrice: price,
    returns: returnable ? [product.brand] : [],
    branchId,
  };
}

const COLS = 'md:grid-cols-[minmax(0,1fr)_96px_112px_104px_92px_minmax(0,150px)_36px]';
const cell =
  'min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-2 text-base text-slate-900 outline-none focus:border-orange-600 focus:ring-2 focus:ring-orange-500/20 md:h-8 md:min-h-0 md:px-1.5 md:text-xs';
const tag = 'mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-600 md:hidden';

interface RowProps {
  line: PosLine;
  index: number;
  product?: Product;
  branches: Branch[];
  available: number;
  isHistorical?: boolean;
  onChange: (patch: Partial<PosLine>) => void;
  onRemove: () => void;
}

function PosCartRow({ line, index, product, branches, available, isHistorical = false, onChange, onRemove }: RowProps) {
  const returnable = product ? hasEmptyState(product) : line.orderType === 'refill';
  const edited = line.unitPrice !== line.listPrice;
  const outOfStock = !isHistorical && line.quantity > available;
  const isRefill = line.orderType === 'refill';
  const baseBrands = line.category === 'water' ? WATER_BRANDS : CYLINDER_BRANDS;
  const brandOptions = Array.from(new Set([line.outgoingBrand, ...baseBrands, ...line.returns]));
  const size = line.cylinderSizeKg ? `${line.cylinderSizeKg}kg` : '';

  const setQty = (raw: number) => {
    const quantity = Math.max(1, Math.floor(raw) || 1);
    onChange({ quantity, returns: isRefill ? resizeReturns(line.returns, quantity, line.outgoingBrand) : [] });
  };
  const setType = (orderType: OrderType) => {
    if (!product || orderType === line.orderType) return;
    const price = listPriceFor(product, orderType);
    onChange({
      orderType,
      unitPrice: price,
      listPrice: price,
      returns: orderType === 'refill' ? resizeReturns([], line.quantity, line.outgoingBrand) : [],
    });
  };
  const setReturn = (i: number, brand: string) =>
    onChange({ returns: line.returns.map((b, n) => (n === i ? brand : b)) });
  const summary = groupReturns(line.returns)
    .map((r) => `${r.brand}×${r.quantity}`)
    .join(', ');

  return (
    <li
      className={`grid grid-cols-12 items-end gap-x-2 gap-y-2 px-2.5 py-2.5 md:items-center md:gap-x-1.5 md:gap-y-1.5 md:px-2 md:py-2 ${COLS} ${
        outOfStock ? 'bg-red-50' : 'odd:bg-white even:bg-slate-50/60'
      }`}
    >
      <div className="order-1 col-span-10 min-w-0 md:order-none md:col-span-1">
        <p className="truncate text-sm font-semibold leading-tight text-slate-950 md:text-[13px]">
          <span className="mr-1.5 font-normal tabular-nums text-slate-600">{index}</span>
          {line.productName}
        </p>
        <p
          className={`mt-0.5 flex items-center gap-1 truncate text-xs leading-tight md:text-[11px] ${
            outOfStock ? 'font-semibold text-red-700' : isHistorical ? 'text-sky-800' : 'text-slate-600'
          }`}
        >
          {outOfStock && <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          <span>
            {line.outgoingBrand}
            {size && ` ${size}`} ·{' '}
            {isHistorical ? 'Past date (stock unchanged)' : outOfStock ? `only ${available} in stock` : `${available} in stock`}
          </span>
        </p>
        {branches.length > 1 && (
          <div className="mt-1">
            <select
              aria-label={`Stock location for ${line.productName}`}
              value={line.branchId}
              onChange={(e) => onChange({ branchId: e.target.value })}
              className="min-h-[36px] max-w-full rounded border border-slate-300 bg-white px-2 text-xs font-medium text-slate-700 md:h-6 md:min-h-0 md:px-1.5 md:text-[11px]"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  Stock: {b.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="order-3 col-span-6 sm:col-span-4 md:order-none md:col-span-1">
        <span className={tag}>Type</span>
        {returnable ? (
          <select
            aria-label={`Sale type for ${line.productName}`}
            value={line.orderType}
            onChange={(e) => setType(e.target.value as OrderType)}
            className={cell}
          >
            <option value="refill">Exchange</option>
            <option value="complete">New</option>
          </select>
        ) : (
          <span className="flex min-h-[44px] items-center text-xs font-medium text-slate-600 md:h-8 md:min-h-0">Item</span>
        )}
      </div>

      <div className="order-4 col-span-6 sm:col-span-4 md:order-none md:col-span-1">
        <span className={tag}>Qty</span>
        <div className="flex min-h-[44px] items-center overflow-hidden rounded-md border border-slate-300 bg-white md:h-8 md:min-h-0">
          <button
            type="button"
            aria-label="Decrease quantity"
            onClick={() => setQty(line.quantity - 1)}
            disabled={line.quantity <= 1}
            className="flex h-full w-10 shrink-0 items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-35 md:w-7"
          >
            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <input
            aria-label={`Quantity for ${line.productName}`}
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            value={line.quantity}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setQty(Number(e.target.value))}
            className="h-full min-w-0 flex-1 border-x border-slate-200 text-center text-base font-semibold tabular-nums text-slate-950 outline-none focus:bg-orange-50 md:text-xs"
          />
          <button
            type="button"
            aria-label="Increase quantity"
            onClick={() => setQty(line.quantity + 1)}
            className="flex h-full w-10 shrink-0 items-center justify-center text-slate-700 hover:bg-slate-100 md:w-7"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="order-5 col-span-6 sm:col-span-4 md:order-none md:col-span-1">
        <span className={tag}>Price</span>
        <div className="flex items-center gap-1">
          <input
            aria-label={`Unit price for ${line.productName}`}
            type="number"
            min="0"
            step="1"
            inputMode="decimal"
            value={line.unitPrice}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => onChange({ unitPrice: Math.max(0, Number(e.target.value) || 0) })}
            className={`${cell} min-w-0 flex-1 text-right font-semibold tabular-nums ${
              edited ? 'border-amber-500 bg-amber-50' : ''
            }`}
          />
          {edited && (
            <button
              type="button"
              title={`Reset to list price ${formatKES(line.listPrice)}`}
              aria-label="Reset to list price"
              onClick={() => onChange({ unitPrice: line.listPrice })}
              className="flex min-h-[44px] min-w-[40px] shrink-0 items-center justify-center rounded-md border border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100 md:h-8 md:w-7 md:min-h-0 md:min-w-0"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="order-7 col-span-6 text-right sm:col-span-4 md:order-none md:col-span-1">
        <span className={tag}>Total</span>
        <p className="flex min-h-[44px] items-center justify-end text-sm font-bold tabular-nums text-slate-950 md:h-8 md:min-h-0 md:text-[13px]">
          {formatKES(line.quantity * line.unitPrice)}
        </p>
      </div>

      <div className="order-6 col-span-12 min-w-0 sm:col-span-8 md:order-none md:col-span-1">
        {isRefill ? (
          <>
            <span className={tag}>Empty returned</span>
            {line.quantity === 1 ? (
              <select
                aria-label={`Returned empty for ${line.productName}`}
                value={line.returns[0] ?? line.outgoingBrand}
                onChange={(e) => setReturn(0, e.target.value)}
                className={cell}
              >
                {brandOptions.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            ) : (
              <select
                aria-label="Set all returned empties to one brand"
                value=""
                onChange={(e) => e.target.value && onChange({ returns: line.returns.map(() => e.target.value) })}
                className={cell}
                title={summary}
              >
                <option value="">{summary || 'Set all…'}</option>
                {brandOptions.map((b) => (
                  <option key={b} value={b}>
                    All {b}
                  </option>
                ))}
              </select>
            )}
          </>
        ) : (
          <span className="hidden h-8 items-center text-xs text-slate-500 md:flex">—</span>
        )}
      </div>

      <button
        type="button"
        aria-label={`Remove ${line.productName}`}
        onClick={onRemove}
        className="order-2 col-span-2 flex min-h-[44px] min-w-[44px] items-center justify-center justify-self-end rounded-md text-slate-600 hover:bg-red-100 hover:text-red-700 md:order-none md:col-span-1 md:h-8 md:w-8 md:min-h-0 md:min-w-0"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>

      {isRefill && line.quantity > 1 && (
        <div className="order-8 col-span-12 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2 md:order-none md:col-span-full md:pl-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">Empties</span>
          {line.returns.map((brand, i) => (
            <label key={i} className="flex items-center gap-1">
              <span className="w-4 text-right text-xs font-medium tabular-nums text-slate-600">{i + 1}</span>
              <select
                aria-label={`Returned empty ${i + 1} for ${line.productName}`}
                value={brand}
                onChange={(e) => setReturn(i, e.target.value)}
                className="min-h-[40px] min-w-[112px] rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-900 outline-none focus:border-orange-600 md:h-7 md:min-h-0 md:min-w-0 md:w-[96px] md:px-1 md:text-xs"
              >
                {brandOptions.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
    </li>
  );
}

interface TableProps {
  lines: PosLine[];
  products: Product[];
  branches: Branch[];
  availableFor: (line: PosLine) => number;
  isHistoricalFor?: (line: PosLine) => boolean;
  onChange: (id: string, patch: Partial<PosLine>) => void;
  onRemove: (id: string) => void;
}

export function PosCartTable({ lines, products, branches, availableFor, isHistoricalFor, onChange, onRemove }: TableProps) {
  return (
    <div className="overflow-hidden rounded-md border border-slate-300 bg-white">
      <div
        className={`hidden gap-x-1.5 border-b border-slate-300 bg-slate-100 px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-700 md:grid ${COLS}`}
      >
        <span>Product</span>
        <span>Type</span>
        <span>Qty</span>
        <span className="text-right">Price</span>
        <span className="text-right">Total</span>
        <span>Empty returned</span>
        <span />
      </div>
      <ul className="divide-y divide-slate-200">
        {lines.map((line, i) => (
          <PosCartRow
            key={line.id}
            line={line}
            index={i + 1}
            product={products.find((p) => p.id === line.productId)}
            branches={branches}
            available={availableFor(line)}
            isHistorical={isHistoricalFor ? isHistoricalFor(line) : false}
            onChange={(patch) => onChange(line.id, patch)}
            onRemove={() => onRemove(line.id)}
          />
        ))}
      </ul>
    </div>
  );
}
