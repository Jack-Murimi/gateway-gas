'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CreditCard, MessageCircle, Pencil, Phone, RefreshCw, Search, X } from 'lucide-react';
import type { Branch, Order } from '@/types';
import { createClient } from '@/lib/supabase/client';
import { useStore } from '@/context/store-context';
import { useToast } from '@/components/ui/toast';
import { formatKES, normalizeKenyanPhone } from '@/lib/formatters';
import { getAgingBucket, getInvoiceAgeDays, summarizeReceivablesAging, type AgingBucket } from '@/lib/finance';
import { Skeleton } from '@/components/ui/skeleton';
import { PosEditSaleModal } from './pos-edit-sale-modal';
import { PosSettleSheet, type SettleOrderTarget } from './pos-settle-sheet';

interface UnpaidOrderRow extends Order {
  branch_ref?:
    | { name: string; mpesa_shortcode?: string | null; mpesa_till_name?: string | null }
    | { name: string; mpesa_shortcode?: string | null; mpesa_till_name?: string | null }[]
    | null;
}

const pick = <T,>(v: T | T[] | null | undefined): T | undefined => (Array.isArray(v) ? v[0] : v ?? undefined);

function buildUnpaidWhatsAppUrl(order: UnpaidOrderRow, waDigits: string, branches: Branch[]): string {
  const receipt = order.receipt_number || order.order_number;
  const deliveredDate = new Date(order.delivered_at || order.created_at).toLocaleDateString('en-KE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const itemsSummary = (order.items || [])
    .map((it) => `${it.quantity}× ${it.outgoing_brand}${it.cylinder_size_kg ? ` ${it.cylinder_size_kg}kg` : ''}`)
    .join(', ');

  const refBranch = pick(order.branch_ref);
  const fallbackBranch = branches.find((b) => b.id === order.branch_id);
  const tillNumber = refBranch?.mpesa_shortcode || fallbackBranch?.mpesa_shortcode || null;
  const tillName = refBranch?.mpesa_till_name || fallbackBranch?.mpesa_till_name || 'Gateway Gas Enterprises';

  const lines = [
    'Hello, this is Gateway Gas.',
    `Kind reminder regarding your unpaid receipt #${receipt} delivered on ${deliveredDate}${itemsSummary ? ` (${itemsSummary})` : ''} for ${formatKES(order.total_kes)}.`,
  ];

  if (tillNumber) {
    lines.push(`Pay via M-Pesa Buy Goods — Till No: ${tillNumber} (${tillName}).`);
  }

  lines.push('Kindly arrange payment at your earliest convenience. Thank you for your continued business!');

  return `https://wa.me/${waDigits}?text=${encodeURIComponent(lines.join('\n'))}`;
}

const BUCKET_META: Array<{ id: AgingBucket; label: string; cls: string }> = [
  { id: '0-7', label: '0–7 days', cls: 'text-slate-900' },
  { id: '8-14', label: '8–14 days', cls: 'text-sky-800' },
  { id: '15-30', label: '15–30 days', cls: 'text-amber-800' },
  { id: '30+', label: '30+ days overdue', cls: 'text-rose-700' },
];

interface Props {
  branches: Branch[];
  onMutated: () => Promise<void>;
}

export function UnpaidInvoicesPanel({ branches, onMutated }: Props) {
  const { currentUser } = useStore();
  const { showError } = useToast();
  const canEdit = Boolean(currentUser && ['admin', 'director'].includes(currentUser.role));
  const canSeeReceivablesTotals = canEdit;
  const [orders, setOrders] = useState<UnpaidOrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [branchFilter, setBranchFilter] = useState('all');
  const [bucketFilter, setBucketFilter] = useState<'all' | AgingBucket>('all');
  const [search, setSearch] = useState('');
  const [editingOrder, setEditingOrder] = useState<UnpaidOrderRow | null>(null);
  const [settlingOrder, setSettlingOrder] = useState<SettleOrderTarget | null>(null);

  const loadUnpaid = useCallback(async () => {
    setLoading(true);
    const supabase = createClient();
    let q = supabase
      .from('orders')
      .select('*, items:order_items(*), branch_ref:branches(name, mpesa_shortcode, mpesa_till_name)')
      .neq('delivery_status', 'cancelled')
      .neq('payment_status', 'paid')
      .order('created_at', { ascending: true })
      .limit(500);

    if (branchFilter !== 'all') q = q.eq('branch_id', branchFilter);

    const { data, error } = await q;
    if (error) {
      showError(`Could not load unpaid invoices: ${error.message}`);
      setOrders([]);
    } else {
      setOrders((data as unknown as UnpaidOrderRow[]) || []);
    }
    setLoading(false);
  }, [branchFilter, showError]);

  useEffect(() => {
    void loadUnpaid();
  }, [loadUnpaid]);

  const aging = useMemo(() => summarizeReceivablesAging(orders), [orders]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      const days = getInvoiceAgeDays(o.created_at);
      if (bucketFilter !== 'all' && getAgingBucket(days) !== bucketFilter) return false;
      if (!q) return true;
      return [o.customer_name, o.customer_phone, o.receipt_number, o.order_number, o.lpo_number]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [orders, bucketFilter, search]);

  return (
    <div className="space-y-2.5">
      {/* Aging Summary Strip (horizontal scroll on mobile, 5-col grid on lg+) */}
      <section aria-label="Invoice aging buckets" className="flex gap-2 overflow-x-auto pb-1 lg:grid lg:grid-cols-5 lg:pb-0">
        <button
          type="button"
          onClick={() => setBucketFilter('all')}
          className={`min-w-[164px] shrink-0 rounded-md border p-3 text-left transition lg:min-w-0 ${
            bucketFilter === 'all' ? 'border-orange-600 bg-orange-50/70 ring-1 ring-orange-500' : 'border-slate-300 bg-white hover:bg-slate-50'
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
            {canSeeReceivablesTotals ? 'Total Receivables' : 'Unpaid Receipts'}
          </p>
          {canSeeReceivablesTotals ? (
            <>
              <p className="mt-1 text-lg font-bold tabular-nums text-slate-950">{formatKES(aging.totalKes)}</p>
              <p className="text-xs text-slate-600">{aging.totalCount} open invoices</p>
            </>
          ) : (
            <>
              <p className="mt-1 text-lg font-bold tabular-nums text-slate-950">{aging.totalCount}</p>
              <p className="text-xs text-slate-600">
                total unpaid receipt{aging.totalCount === 1 ? '' : 's'}
              </p>
            </>
          )}
        </button>

        {BUCKET_META.map((b) => {
          const data = aging.buckets[b.id];
          const active = bucketFilter === b.id;
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => setBucketFilter(active ? 'all' : b.id)}
              className={`min-w-[164px] shrink-0 rounded-md border p-3 text-left transition lg:min-w-0 ${
                active ? 'border-orange-600 bg-orange-50/70 ring-1 ring-orange-500' : 'border-slate-300 bg-white hover:bg-slate-50'
              }`}
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">{b.label}</p>
              {canSeeReceivablesTotals ? (
                <>
                  <p className={`mt-1 text-lg font-bold tabular-nums ${b.cls}`}>{formatKES(data.total_kes)}</p>
                  <p className="text-xs text-slate-600">
                    {data.count} invoice{data.count === 1 ? '' : 's'}
                  </p>
                </>
              ) : (
                <>
                  <p className={`mt-1 text-lg font-bold tabular-nums ${b.cls}`}>{data.count}</p>
                  <p className="text-xs text-slate-600">
                    receipt{data.count === 1 ? '' : 's'}
                  </p>
                </>
              )}
            </button>
          );
        })}
      </section>

      {/* Filter Bar */}
      <section className="flex flex-wrap items-center gap-1.5 rounded-md border border-slate-300 bg-white p-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
          <input
            aria-label="Search unpaid invoices"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer, phone, receipt # or LPO…"
            className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white pl-8 pr-10 text-base text-slate-900 outline-none focus:border-orange-600 md:h-9 md:min-h-0 md:text-xs"
          />
          {search && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearch('')}
              className="absolute right-1 top-1/2 grid min-h-[36px] min-w-[36px] -translate-y-1/2 place-items-center rounded text-slate-600 hover:bg-slate-100 md:h-7 md:w-7 md:min-h-0 md:min-w-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
        <select
          aria-label="Filter by branch"
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          className="min-h-[44px] rounded-md border border-slate-300 bg-white pl-2.5 pr-8 text-base font-semibold text-slate-800 outline-none md:h-9 md:min-h-0 md:text-xs"
        >
          <option value="all">All branches</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-label="Refresh unpaid invoices"
          onClick={() => void loadUnpaid()}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 md:h-9 md:min-h-0"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden="true" /> Refresh
        </button>
      </section>

      {/* Mobile Cards (< md) */}
      <section className="space-y-2 md:hidden" aria-label="Unpaid invoices list">
        {loading &&
          Array.from({ length: 4 }).map((_, i) => (
            <div key={`usk-${i}`} className="space-y-2 rounded-md border border-slate-300 bg-white p-3">
              <Skeleton className="h-4 w-36 rounded" />
              <Skeleton className="h-4 w-48 rounded" />
              <Skeleton className="h-10 w-full rounded" />
            </div>
          ))}

        {!loading &&
          filtered.map((order) => {
            const days = getInvoiceAgeDays(order.created_at);
            const branchName = pick(order.branch_ref)?.name || '—';
            const waDigits = order.customer_phone ? normalizeKenyanPhone(order.customer_phone).replace(/\D/g, '') : '';
            const ageBadge =
              days > 30
                ? 'bg-rose-100 text-rose-800'
                : days > 14
                  ? 'bg-amber-100 text-amber-900'
                  : 'bg-slate-100 text-slate-700';

            return (
              <article key={order.id} className="rounded-md border border-slate-300 bg-white p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${ageBadge}`}>
                        {days}d old
                      </span>
                      <span className="font-mono text-sm font-bold text-slate-950">
                        #{order.receipt_number || order.order_number}
                      </span>
                      {order.lpo_number && (
                        <span className="text-[11px] font-semibold text-indigo-700">LPO: {order.lpo_number}</span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {new Date(order.created_at).toLocaleDateString('en-KE', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}{' '}
                      · {branchName}
                    </p>
                  </div>
                  <p className="shrink-0 text-base font-bold tabular-nums text-rose-700">{formatKES(order.total_kes)}</p>
                </div>

                <div className="mt-2 border-t border-slate-200 pt-2 text-xs">
                  <p className="font-semibold text-slate-950">
                    {order.customer_id ? (
                      <Link href={`/customers/${order.customer_id}`} className="hover:text-orange-700 hover:underline">
                        {order.customer_name}
                      </Link>
                    ) : (
                      order.customer_name
                    )}
                  </p>
                  {order.customer_phone && <p className="text-slate-600">{order.customer_phone}</p>}
                  <div className="mt-1 space-y-0.5 text-slate-700">
                    {(order.items || []).map((it) => (
                      <p key={it.id}>
                        <strong>{it.quantity}×</strong> {it.outgoing_brand}
                        {it.cylinder_size_kg ? ` ${it.cylinder_size_kg}kg` : ''}
                      </p>
                    ))}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  {order.customer_phone && (
                    <a
                      href={`tel:${order.customer_phone}`}
                      aria-label={`Call ${order.customer_name}`}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                    >
                      <Phone className="h-4 w-4" aria-hidden="true" />
                      Call
                    </a>
                  )}
                  {waDigits && (
                    <a
                      href={buildUnpaidWhatsAppUrl(order, waDigits, branches)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`WhatsApp ${order.customer_name}`}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                    >
                      <MessageCircle className="h-4 w-4" aria-hidden="true" />
                      WhatsApp
                    </a>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => setEditingOrder(order)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      Edit
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSettlingOrder(order)}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-md bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <CreditCard className="h-4 w-4" aria-hidden="true" />
                    Settle
                  </button>
                </div>
              </article>
            );
          })}

        {!loading && filtered.length === 0 && (
          <div className="rounded-md border border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-600">
            No unpaid invoices matching your filter.
          </div>
        )}
      </section>

      {/* Desktop Table (>= md) */}
      <section className="hidden overflow-hidden rounded-md border border-slate-300 bg-white md:block">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-300 bg-slate-100 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                <th className="px-2.5 py-2">Age / Date</th>
                <th className="px-2 py-2">Receipt / LPO</th>
                <th className="px-2 py-2">Customer</th>
                <th className="px-2 py-2">Branch</th>
                <th className="px-2 py-2">Items</th>
                <th className="px-2 py-2 text-right">Amount Due</th>
                <th className="px-2.5 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading &&
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={`sk-${i}`}>
                    <td className="px-2.5 py-2"><Skeleton className="h-3.5 w-20 rounded" /></td>
                    <td className="px-2 py-2"><Skeleton className="h-3.5 w-24 rounded" /></td>
                    <td className="px-2 py-2"><Skeleton className="h-3.5 w-32 rounded" /></td>
                    <td className="px-2 py-2"><Skeleton className="h-3.5 w-16 rounded" /></td>
                    <td className="px-2 py-2"><Skeleton className="h-3.5 w-40 rounded" /></td>
                    <td className="px-2 py-2"><Skeleton className="ml-auto h-3.5 w-16 rounded" /></td>
                    <td className="px-2.5 py-2"><Skeleton className="ml-auto h-6 w-24 rounded" /></td>
                  </tr>
                ))}

              {!loading &&
                filtered.map((order) => {
                  const days = getInvoiceAgeDays(order.created_at);
                  const branchName = pick(order.branch_ref)?.name || '—';
                  const waDigits = order.customer_phone
                    ? normalizeKenyanPhone(order.customer_phone).replace(/\D/g, '')
                    : '';
                  const ageBadge =
                    days > 30
                      ? 'bg-rose-100 text-rose-800'
                      : days > 14
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-slate-100 text-slate-700';

                  return (
                    <tr key={order.id} className="odd:bg-white even:bg-slate-50/40">
                      <td className="whitespace-nowrap px-2.5 py-2">
                        <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${ageBadge}`}>
                          {days}d old
                        </span>
                        <div className="mt-0.5 text-[11px] tabular-nums text-slate-600">
                          {new Date(order.created_at).toLocaleDateString('en-KE', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2">
                        <div className="font-mono font-bold text-slate-900">
                          {order.receipt_number || order.order_number}
                        </div>
                        {order.lpo_number && (
                          <div className="text-[11px] font-semibold text-indigo-700">LPO: {order.lpo_number}</div>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        {order.customer_id ? (
                          <Link
                            href={`/customers/${order.customer_id}`}
                            className="font-semibold text-slate-900 hover:text-orange-700 hover:underline"
                          >
                            {order.customer_name}
                          </Link>
                        ) : (
                          <span className="font-semibold text-slate-900">{order.customer_name}</span>
                        )}
                        <div className="text-[11px] text-slate-600">{order.customer_phone}</div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 font-medium text-slate-700">{branchName}</td>
                      <td className="px-2 py-2">
                        {(order.items || []).map((it) => (
                          <div key={it.id} className="text-slate-700">
                            <strong>{it.quantity}×</strong> {it.outgoing_brand}
                            {it.cylinder_size_kg ? ` ${it.cylinder_size_kg}kg` : ''}
                          </div>
                        ))}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right font-bold tabular-nums text-rose-700">
                        {formatKES(order.total_kes)}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          {order.customer_phone && (
                            <a
                              href={`tel:${order.customer_phone}`}
                              aria-label={`Call ${order.customer_name}`}
                              title="Call customer"
                              className="grid h-8 w-8 place-items-center rounded border border-slate-300 bg-white text-emerald-700 hover:bg-emerald-50"
                            >
                              <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                          )}
                          {waDigits && (
                            <a
                              href={buildUnpaidWhatsAppUrl(order, waDigits, branches)}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`WhatsApp ${order.customer_name}`}
                              title="WhatsApp customer"
                              className="grid h-8 w-8 place-items-center rounded border border-slate-300 bg-white text-emerald-700 hover:bg-emerald-50"
                            >
                              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              aria-label="Edit invoice"
                              onClick={() => setEditingOrder(order)}
                              title="Edit invoice"
                              className="inline-flex h-8 items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSettlingOrder(order)}
                            className="inline-flex h-8 items-center gap-1 rounded bg-emerald-700 px-2.5 text-xs font-semibold text-white hover:bg-emerald-800"
                          >
                            <CreditCard className="h-3.5 w-3.5" aria-hidden="true" /> Settle
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}

              {!loading && filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-10 text-center text-slate-600">
                    No unpaid invoices matching your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <PosEditSaleModal
        order={editingOrder}
        onClose={() => setEditingOrder(null)}
        onSaved={async () => {
          await Promise.all([loadUnpaid(), onMutated()]);
        }}
      />

      <PosSettleSheet
        order={settlingOrder}
        branches={branches}
        onClose={() => setSettlingOrder(null)}
        onSettled={async () => {
          await Promise.all([loadUnpaid(), onMutated()]);
        }}
      />
    </div>
  );
}
