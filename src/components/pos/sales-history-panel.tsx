'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Ban, CalendarClock, CreditCard, Download, MessageCircle, Pencil, Printer, RefreshCw, Search, SlidersHorizontal, X } from 'lucide-react';
import type { Branch, Order, PaymentMethod, StaffProfile } from '@/types';
import { createClient } from '@/lib/supabase/client';
import { useStore } from '@/context/store-context';
import { useToast } from '@/components/ui/toast';
import { formatKES } from '@/lib/formatters';
import { buildSalesCsv } from '@/lib/finance';
import {
  buildDeliveryWhatsAppUrl,
  formatScheduledDeliveryEAT,
  getOrderScheduledAt,
  stripScheduledTag,
} from '@/lib/scheduled-delivery';
import { PAYMENT_METHODS } from './pos-ui';
import { Skeleton } from '@/components/ui/skeleton';
import { PosEditSaleModal } from './pos-edit-sale-modal';
import { PosSettleSheet, type SettleOrderTarget } from './pos-settle-sheet';
import { PosVoidSheet, type VoidOrderTarget } from './pos-void-sheet';

type DatePreset = 'today' | 'yesterday' | 'last_7' | 'this_month' | 'custom';
type StatusFilter = 'all' | 'paid' | 'unpaid' | 'cancelled';

interface DetailedSalesOrder extends Order {
  branch_ref?: { name: string; code?: string } | { name: string; code?: string }[] | null;
  rep_ref?: { full_name: string } | { full_name: string }[] | null;
}

const pick = <T,>(v: T | T[] | null | undefined): T | undefined => (Array.isArray(v) ? v[0] : v ?? undefined);
const todayISO = () => new Date().toLocaleDateString('en-CA');
const offsetDaysISO = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toLocaleDateString('en-CA');
};
const monthStartISO = () => `${todayISO().slice(0, 7)}-01`;

interface Props {
  branches: Branch[];
  currentUser: StaffProfile;
  onCancelOrder: (orderId: string, reason?: string) => Promise<void>;
  onMutated: () => Promise<void>;
}

export function SalesHistoryPanel({ branches, currentUser, onCancelOrder, onMutated }: Props) {
  const { staffList, markDeliveryNotified } = useStore();
  const { showError, showSuccess } = useToast();
  const canVoid = ['admin', 'director', 'operator'].includes(currentUser.role);
  const canEdit = ['admin', 'director'].includes(currentUser.role);

  const [preset, setPreset] = useState<DatePreset>('today');
  const [customStart, setCustomStart] = useState(todayISO);
  const [customEnd, setCustomEnd] = useState(todayISO);
  const [branchFilter, setBranchFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [search, setSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const [orders, setOrders] = useState<DetailedSalesOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingOrder, setEditingOrder] = useState<DetailedSalesOrder | null>(null);
  const [settlingOrder, setSettlingOrder] = useState<SettleOrderTarget | null>(null);
  const [voidingOrder, setVoidingOrder] = useState<VoidOrderTarget | null>(null);
  const [printOrder, setPrintOrder] = useState<DetailedSalesOrder | null>(null);

  const dateRange = useMemo(() => {
    const today = todayISO();
    if (preset === 'today') return { start: today, end: today };
    if (preset === 'yesterday') {
      const y = offsetDaysISO(1);
      return { start: y, end: y };
    }
    if (preset === 'last_7') return { start: offsetDaysISO(6), end: today };
    if (preset === 'this_month') return { start: monthStartISO(), end: today };
    return { start: customStart || today, end: customEnd || today };
  }, [preset, customStart, customEnd]);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    const supabase = createClient();
    let q = supabase
      .from('orders')
      .select('*, items:order_items(*), branch_ref:branches(name,code), rep_ref:profiles!orders_sales_rep_id_fkey(full_name)')
      .gte('created_at', `${dateRange.start}T00:00:00+03:00`)
      .lte('created_at', `${dateRange.end}T23:59:59.999+03:00`)
      .order('created_at', { ascending: false })
      .limit(500);

    if (branchFilter !== 'all') q = q.eq('branch_id', branchFilter);
    if (methodFilter !== 'all') q = q.eq('payment_method', methodFilter);
    if (statusFilter === 'cancelled') q = q.eq('delivery_status', 'cancelled');
    else if (statusFilter === 'paid') q = q.neq('delivery_status', 'cancelled').eq('payment_status', 'paid');
    else if (statusFilter === 'unpaid') q = q.neq('delivery_status', 'cancelled').neq('payment_status', 'paid');

    const { data, error } = await q;
    if (error) {
      showError(`Could not load sales history: ${error.message}`);
      setOrders([]);
    } else {
      setOrders((data as unknown as DetailedSalesOrder[]) || []);
    }
    setLoading(false);
  }, [dateRange.start, dateRange.end, branchFilter, methodFilter, statusFilter, showError]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter((o) => {
      const branchName = pick(o.branch_ref)?.name || '';
      const repName = pick(o.rep_ref)?.full_name || '';
      return [
        o.receipt_number,
        o.order_number,
        o.customer_name,
        o.customer_phone,
        o.lpo_number,
        o.payment_reference,
        o.sale_comment,
        branchName,
        repName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [orders, search]);

  const stats = useMemo(() => {
    let billed = 0;
    let collected = 0;
    let unpaid = 0;
    let activeCount = 0;
    for (const o of filteredOrders) {
      if (o.delivery_status === 'cancelled') continue;
      activeCount += 1;
      const amt = Number(o.total_kes || 0);
      billed += amt;
      if (o.payment_status === 'paid') collected += amt;
      else unpaid += amt;
    }
    return { billed, collected, unpaid, activeCount };
  }, [filteredOrders]);

  const handleConfirmVoid = async (orderId: string, reason: string) => {
    if (!canVoid) return;
    setBusyId(orderId);
    try {
      await onCancelOrder(orderId, reason);
      showSuccess('Sale cancelled and stock restored.');
      setVoidingOrder(null);
      await loadOrders();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to cancel sale.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePrint = (order: DetailedSalesOrder) => {
    setPrintOrder(order);
    window.setTimeout(() => window.print(), 150);
  };

  const handleExportCsv = () => {
    if (!filteredOrders.length) {
      showError('No sales matching the current filter to export.');
      return;
    }
    const csv = buildSalesCsv(
      filteredOrders.map((o) => ({
        ...o,
        branch_name: pick(o.branch_ref)?.name || '',
        sales_rep_name: pick(o.rep_ref)?.full_name || '',
      })),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gateway-gas-sales-${dateRange.start}-to-${dateRange.end}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showSuccess(`Exported ${filteredOrders.length} sales to CSV.`);
  };

  const activeFilterCount =
    (branchFilter !== 'all' ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0) +
    (methodFilter !== 'all' ? 1 : 0) +
    (preset === 'custom' ? 1 : 0);

  return (
    <>
      {printOrder && (
        <div className="fixed inset-0 z-[9999] hidden bg-white p-4 font-mono text-xs text-black print:block">
          <div className="mx-auto max-w-[320px] space-y-2 border-b border-dashed pb-4">
            <div className="text-center">
              <div className="text-sm font-bold">GATEWAY GAS NAIROBI</div>
              <div className="text-[10px]">CUSTOMER SALES RECEIPT</div>
              <div className="text-[10px]">================================</div>
            </div>
            <div>
              <div>Branch: {pick(printOrder.branch_ref)?.name || 'Station'}</div>
              <div>Receipt #: {printOrder.receipt_number || printOrder.order_number}</div>
              <div>Ticket #: {printOrder.order_number}</div>
              <div>Date: {new Date(printOrder.created_at).toLocaleString('en-KE')}</div>
              <div>Customer: {printOrder.customer_name}</div>
              {printOrder.customer_phone && <div>Phone: {printOrder.customer_phone}</div>}
              {printOrder.lpo_number && <div>LPO #: {printOrder.lpo_number}</div>}
            </div>
            <div className="space-y-1 border-t border-dashed pt-2">
              {(printOrder.items || []).map((it) => (
                <div key={it.id} className="flex justify-between gap-2">
                  <span>
                    {it.quantity}x {it.outgoing_brand}
                    {it.cylinder_size_kg ? ` ${it.cylinder_size_kg}kg` : ''} ({it.order_type})
                  </span>
                  <span>{formatKES(it.subtotal_kes)}</span>
                </div>
              ))}
            </div>
            <div className="space-y-1 border-t border-dashed pt-2">
              <div className="flex justify-between font-bold">
                <span>TOTAL:</span>
                <span>{formatKES(printOrder.total_kes)}</span>
              </div>
              <div>
                Status:{' '}
                {printOrder.delivery_status === 'cancelled'
                  ? 'CANCELLED'
                  : printOrder.payment_status === 'paid'
                    ? `PAID (${printOrder.payment_method.toUpperCase()})`
                    : 'UNPAID INVOICE'}
              </div>
              {printOrder.payment_reference && <div>Ref: {printOrder.payment_reference}</div>}
            </div>
            <div className="pt-3 text-center text-[10px]">Thank you for choosing Gateway Gas</div>
          </div>
        </div>
      )}

      <div className="space-y-2.5 print:hidden">
        {/* 3-card KPI Strip */}
        <section className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="rounded-md border border-slate-300 bg-white p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">Billed Sales</p>
            <p className="mt-1 text-lg font-bold tabular-nums text-slate-950">{formatKES(stats.billed)}</p>
            <p className="text-xs text-slate-600">{stats.activeCount} active tickets</p>
          </div>
          <div className="rounded-md border border-slate-300 bg-white p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">Collected (Paid)</p>
            <p className="mt-1 text-lg font-bold tabular-nums text-emerald-700">{formatKES(stats.collected)}</p>
            <p className="text-xs text-slate-600">Cash, M-Pesa &amp; Bank</p>
          </div>
          <div className="rounded-md border border-slate-300 bg-white p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-rose-800">Unpaid in Period</p>
            <p className="mt-1 text-lg font-bold tabular-nums text-rose-700">{formatKES(stats.unpaid)}</p>
            <p className="text-xs text-slate-600">Pending settlement</p>
          </div>
        </section>

        {/* Filter Bar */}
        <section className="space-y-2 rounded-md border border-slate-300 bg-white p-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
              <input
                aria-label="Search sales history"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Receipt #, ticket, customer, phone…"
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white pl-10 pr-10 text-base text-slate-900 outline-none focus:border-orange-600 md:h-9 md:min-h-0 md:text-xs"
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
              aria-label="Date range"
              value={preset}
              onChange={(e) => setPreset(e.target.value as DatePreset)}
              className="min-h-[44px] rounded-md border border-slate-300 bg-white px-2.5 text-base font-semibold text-slate-800 outline-none md:h-9 md:min-h-0 md:text-xs"
            >
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="last_7">Last 7 days</option>
              <option value="this_month">This month</option>
              <option value="custom">Custom range</option>
            </select>

            <button
              type="button"
              aria-expanded={showFilters}
              onClick={() => setShowFilters((v) => !v)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 md:hidden"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              Filters
              {activeFilterCount > 0 && (
                <span className="rounded-full bg-orange-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {activeFilterCount}
                </span>
              )}
            </button>

            <button
              type="button"
              aria-label="Refresh sales history"
              onClick={() => void loadOrders()}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 md:h-9 md:min-h-0 md:min-w-0"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden="true" />
            </button>
          </div>

          <div
            className={`${
              showFilters || preset === 'custom' ? 'flex flex-wrap items-center gap-1.5 pt-1' : 'hidden'
            } md:flex md:flex-wrap md:items-center md:gap-1.5`}
          >
            {preset === 'custom' && (
              <>
                <input
                  type="date"
                  aria-label="Start date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="min-h-[44px] rounded-md border border-slate-300 bg-white px-2.5 text-base text-slate-800 outline-none md:h-9 md:min-h-0 md:text-xs"
                />
                <input
                  type="date"
                  aria-label="End date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="min-h-[44px] rounded-md border border-slate-300 bg-white px-2.5 text-base text-slate-800 outline-none md:h-9 md:min-h-0 md:text-xs"
                />
              </>
            )}

            <select
              aria-label="Filter by branch"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="min-h-[44px] rounded-md border border-slate-300 bg-white px-2.5 text-base font-semibold text-slate-800 outline-none md:h-9 md:min-h-0 md:text-xs"
            >
              <option value="all">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              className="min-h-[44px] rounded-md border border-slate-300 bg-white px-2.5 text-base font-semibold text-slate-800 outline-none md:h-9 md:min-h-0 md:text-xs"
            >
              <option value="all">All statuses</option>
              <option value="paid">Paid</option>
              <option value="unpaid">Unpaid</option>
              <option value="cancelled">Cancelled</option>
            </select>

            <select
              aria-label="Filter by payment method"
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value as 'all' | PaymentMethod)}
              className="min-h-[44px] rounded-md border border-slate-300 bg-white px-2.5 text-base font-semibold text-slate-800 outline-none md:h-9 md:min-h-0 md:text-xs"
            >
              <option value="all">All methods</option>
              {PAYMENT_METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 md:h-9 md:min-h-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> CSV
            </button>
          </div>
        </section>

        {/* Mobile Stacked Cards (< md) */}
        <section className="space-y-2 md:hidden" aria-label="Sales receipts list">
          {loading &&
            Array.from({ length: 4 }).map((_, i) => (
              <div key={`msk-${i}`} className="space-y-2 rounded-md border border-slate-300 bg-white p-3">
                <Skeleton className="h-4 w-36 rounded" />
                <Skeleton className="h-4 w-48 rounded" />
                <Skeleton className="h-9 w-full rounded" />
              </div>
            ))}

          {!loading &&
            filteredOrders.map((order) => {
              const branchName = pick(order.branch_ref)?.name || '—';
              const cancelled = order.delivery_status === 'cancelled';
              const unpaid = !cancelled && order.payment_status !== 'paid';
              const isPendingDelivery = !cancelled && order.delivery_status !== 'delivered';
              const scheduledAt = isPendingDelivery ? getOrderScheduledAt(order) : null;
              const assigneeId = order.rider_id || order.rider_ids?.[0] || '';
              const assignee = assigneeId ? staffList.find((s) => s.id === assigneeId) : undefined;
              const notifyUrl = isPendingDelivery
                ? buildDeliveryWhatsAppUrl(assignee?.phone, {
                    assigneeName: assignee?.full_name || 'Rider',
                    scheduledDeliveryAt: scheduledAt,
                    receiptNumber: order.receipt_number,
                    orderNumber: order.order_number,
                    customerName: order.customer_name,
                    customerPhone: order.customer_phone,
                    deliveryEstate: order.delivery_estate,
                    deliveryAddress: order.delivery_address,
                    branchName: branchName === '—' ? null : branchName,
                    items: (order.items || []).map((it) => ({
                      name: `${it.outgoing_brand}${it.cylinder_size_kg ? ` ${it.cylinder_size_kg}kg` : ''}`,
                      quantity: it.quantity,
                      orderType: it.order_type,
                    })),
                    totalKes: Number(order.total_kes || 0),
                    paymentStatus: order.payment_status,
                    paymentMethod: order.payment_method,
                    comment: stripScheduledTag(order.sale_comment),
                  })
                : null;

              return (
                <article
                  key={order.id}
                  className={`rounded-md border p-3 ${
                    cancelled
                      ? 'border-slate-200 bg-slate-50 text-slate-500'
                      : unpaid
                        ? 'border-rose-200 bg-rose-50/40'
                        : 'border-slate-300 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`font-mono text-sm font-bold text-slate-950 ${cancelled ? 'line-through' : ''}`}>
                          #{order.receipt_number || order.order_number}
                        </span>
                        {cancelled ? (
                          <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                            Cancelled
                          </span>
                        ) : unpaid ? (
                          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-semibold text-rose-800">
                            Unpaid
                          </span>
                        ) : (
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold uppercase text-emerald-800">
                            Paid · {order.payment_method}
                          </span>
                        )}
                      </div>
                      {isPendingDelivery && (
                        <div className="mt-1 inline-flex flex-wrap items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">
                          <CalendarClock className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>
                            {scheduledAt ? `${formatScheduledDeliveryEAT(scheduledAt)} EAT` : 'Pending delivery'}
                            {assignee ? ` · ${assignee.full_name}` : ''}
                          </span>
                        </div>
                      )}
                      <p className="mt-0.5 text-xs text-slate-600">
                        {new Date(order.created_at).toLocaleString('en-KE', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}{' '}
                        · {branchName}
                      </p>
                    </div>
                    <p className={`shrink-0 text-base font-bold tabular-nums text-slate-950 ${cancelled ? 'line-through' : ''}`}>
                      {formatKES(order.total_kes)}
                    </p>
                  </div>

                  <div className="mt-2 border-t border-slate-200/80 pt-2 text-xs">
                    <p className="font-semibold text-slate-900">
                      {order.customer_id ? (
                        <Link href={`/customers/${order.customer_id}`} className="hover:text-orange-700 hover:underline">
                          {order.customer_name}
                        </Link>
                      ) : (
                        order.customer_name
                      )}{' '}
                      <span className="font-normal text-slate-600">
                        ({order.is_pos_walkin ? 'Walk-in' : `Delivery · ${order.delivery_estate || ''}`})
                      </span>
                    </p>
                    <div className="mt-1 space-y-0.5 text-slate-700">
                      {(order.items || []).map((it) => (
                        <p key={it.id}>
                          <strong>{it.quantity}×</strong> {it.outgoing_brand}
                          {it.cylinder_size_kg ? ` ${it.cylinder_size_kg}kg` : ''} ({it.order_type})
                        </p>
                      ))}
                    </div>
                    {order.payment_reference && (
                      <p className="mt-1 truncate font-mono text-[11px] text-slate-600">Ref: {order.payment_reference}</p>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handlePrint(order)}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      <Printer className="h-4 w-4" aria-hidden="true" />
                      Print
                    </button>
                    {notifyUrl && (
                      <a
                        href={notifyUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => void markDeliveryNotified(order.id)}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        <MessageCircle className="h-4 w-4" aria-hidden="true" />
                        Notify
                      </a>
                    )}
                    {canEdit && !cancelled && (
                      <button
                        type="button"
                        disabled={busyId === order.id}
                        onClick={() => setEditingOrder(order)}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                        Edit
                      </button>
                    )}
                    {unpaid && (
                      <button
                        type="button"
                        disabled={busyId === order.id}
                        onClick={() => setSettlingOrder(order)}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-md bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                      >
                        <CreditCard className="h-4 w-4" aria-hidden="true" />
                        Settle
                      </button>
                    )}
                    {canVoid && !cancelled && (
                      <button
                        type="button"
                        disabled={busyId === order.id}
                        onClick={() => setVoidingOrder(order)}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                      >
                        <Ban className="h-4 w-4" aria-hidden="true" />
                        Void
                      </button>
                    )}
                  </div>
                </article>
              );
            })}

          {!loading && filteredOrders.length === 0 && (
            <div className="rounded-md border border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-600">
              No sales found for the selected filters.
            </div>
          )}
        </section>

        {/* Desktop Table (>= md) */}
        <section className="hidden overflow-hidden rounded-md border border-slate-300 bg-white md:block">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-300 bg-slate-100 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                  <th className="px-2.5 py-2">When</th>
                  <th className="px-2 py-2">Receipt / Ticket</th>
                  <th className="px-2 py-2">Customer</th>
                  <th className="px-2 py-2">Branch</th>
                  <th className="px-2 py-2">Items</th>
                  <th className="px-2 py-2">Payment</th>
                  <th className="px-2 py-2 text-right">Total</th>
                  <th className="px-2.5 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loading &&
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={`sk-${i}`}>
                      <td className="px-2.5 py-2"><Skeleton className="h-3.5 w-24 rounded" /></td>
                      <td className="px-2 py-2"><Skeleton className="h-3.5 w-24 rounded" /></td>
                      <td className="px-2 py-2"><Skeleton className="h-3.5 w-32 rounded" /></td>
                      <td className="px-2 py-2"><Skeleton className="h-3.5 w-16 rounded" /></td>
                      <td className="px-2 py-2"><Skeleton className="h-3.5 w-40 rounded" /></td>
                      <td className="px-2 py-2"><Skeleton className="h-4 w-20 rounded" /></td>
                      <td className="px-2 py-2"><Skeleton className="ml-auto h-3.5 w-16 rounded" /></td>
                      <td className="px-2.5 py-2"><Skeleton className="ml-auto h-6 w-24 rounded" /></td>
                    </tr>
                  ))}

                {!loading &&
                  filteredOrders.map((order) => {
                    const branchName = pick(order.branch_ref)?.name || '—';
                    const cancelled = order.delivery_status === 'cancelled';
                    const unpaid = !cancelled && order.payment_status !== 'paid';
                    const isPendingDelivery = !cancelled && order.delivery_status !== 'delivered';
                    const scheduledAt = isPendingDelivery ? getOrderScheduledAt(order) : null;
                    const assigneeId = order.rider_id || order.rider_ids?.[0] || '';
                    const assignee = assigneeId ? staffList.find((s) => s.id === assigneeId) : undefined;
                    const notifyUrl = isPendingDelivery
                      ? buildDeliveryWhatsAppUrl(assignee?.phone, {
                          assigneeName: assignee?.full_name || 'Rider',
                          scheduledDeliveryAt: scheduledAt,
                          receiptNumber: order.receipt_number,
                          orderNumber: order.order_number,
                          customerName: order.customer_name,
                          customerPhone: order.customer_phone,
                          deliveryEstate: order.delivery_estate,
                          deliveryAddress: order.delivery_address,
                          branchName: branchName === '—' ? null : branchName,
                          items: (order.items || []).map((it) => ({
                            name: `${it.outgoing_brand}${it.cylinder_size_kg ? ` ${it.cylinder_size_kg}kg` : ''}`,
                            quantity: it.quantity,
                            orderType: it.order_type,
                          })),
                          totalKes: Number(order.total_kes || 0),
                          paymentStatus: order.payment_status,
                          paymentMethod: order.payment_method,
                          comment: stripScheduledTag(order.sale_comment),
                        })
                      : null;

                    return (
                      <tr
                        key={order.id}
                        className={
                          cancelled
                            ? 'bg-slate-50/80 text-slate-500 line-through'
                            : unpaid
                              ? 'bg-rose-50/35'
                              : 'odd:bg-white even:bg-slate-50/40'
                        }
                      >
                        <td className="whitespace-nowrap px-2.5 py-2 tabular-nums text-slate-700">
                          {new Date(order.created_at).toLocaleString('en-KE', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2">
                          <div className="font-mono font-bold text-slate-900">
                            {order.receipt_number || order.order_number}
                          </div>
                          {order.receipt_number && (
                            <div className="text-[11px] text-slate-600">{order.order_number}</div>
                          )}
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
                          <div className="text-[11px] text-slate-600">
                            {order.is_pos_walkin ? 'Walk-in' : `Delivery · ${order.delivery_estate || ''}`}
                          </div>
                          {isPendingDelivery && (
                            <div className="mt-0.5 inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                              <CalendarClock className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>
                                {scheduledAt ? `${formatScheduledDeliveryEAT(scheduledAt)} EAT` : 'Pending delivery'}
                                {assignee ? ` · ${assignee.full_name}` : ''}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 font-medium text-slate-700">{branchName}</td>
                        <td className="px-2 py-2">
                          {(order.items || []).map((it) => (
                            <div key={it.id} className="text-slate-800">
                              <strong>{it.quantity}×</strong> {it.outgoing_brand}
                              {it.cylinder_size_kg ? ` ${it.cylinder_size_kg}kg` : ''}{' '}
                              <span className="text-[11px] uppercase text-slate-600">({it.order_type})</span>
                            </div>
                          ))}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2">
                          {cancelled ? (
                            <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                              Cancelled
                            </span>
                          ) : unpaid ? (
                            <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-semibold text-rose-800">
                              Unpaid
                            </span>
                          ) : (
                            <div>
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold uppercase text-emerald-800">
                                Paid · {order.payment_method}
                              </span>
                              {order.payment_reference && (
                                <div
                                  className="mt-0.5 max-w-[140px] truncate font-mono text-[11px] text-slate-600"
                                  title={order.payment_reference}
                                >
                                  {order.payment_reference}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right font-bold tabular-nums text-slate-950">
                          {formatKES(order.total_kes)}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              aria-label="Print receipt"
                              onClick={() => handlePrint(order)}
                              title="Print receipt"
                              className="grid h-8 w-8 place-items-center rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                            >
                              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            {notifyUrl && (
                              <a
                                href={notifyUrl}
                                target="_blank"
                                rel="noreferrer"
                                onClick={() => void markDeliveryNotified(order.id)}
                                title={`Notify ${assignee?.full_name || 'delivery person'} via WhatsApp`}
                                className="inline-flex h-8 items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                              >
                                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" /> Notify
                              </a>
                            )}
                            {canEdit && !cancelled && (
                              <button
                                type="button"
                                aria-label="Edit sale"
                                disabled={busyId === order.id}
                                onClick={() => setEditingOrder(order)}
                                title="Edit sale"
                                className="inline-flex h-8 items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
                              </button>
                            )}
                            {unpaid && (
                              <button
                                type="button"
                                disabled={busyId === order.id}
                                onClick={() => setSettlingOrder(order)}
                                className="inline-flex h-8 items-center gap-1 rounded bg-emerald-700 px-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                              >
                                <CreditCard className="h-3.5 w-3.5" aria-hidden="true" /> Settle
                              </button>
                            )}
                            {canVoid && !cancelled && (
                              <button
                                type="button"
                                aria-label="Void sale"
                                disabled={busyId === order.id}
                                onClick={() => setVoidingOrder(order)}
                                title="Cancel sale & restore stock"
                                className="inline-flex h-8 items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                              >
                                <Ban className="h-3.5 w-3.5" aria-hidden="true" /> Void
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                {!loading && filteredOrders.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-3 py-10 text-center text-slate-600">
                      No sales found for the selected filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <PosEditSaleModal
        order={editingOrder}
        onClose={() => setEditingOrder(null)}
        onSaved={async () => {
          await Promise.all([loadOrders(), onMutated()]);
        }}
      />

      <PosSettleSheet
        order={settlingOrder}
        branches={branches}
        onClose={() => setSettlingOrder(null)}
        onSettled={async () => {
          await Promise.all([loadOrders(), onMutated()]);
        }}
      />

      <PosVoidSheet
        order={voidingOrder}
        busy={Boolean(voidingOrder && busyId === voidingOrder.id)}
        onClose={() => setVoidingOrder(null)}
        onConfirm={handleConfirmVoid}
      />
    </>
  );
}
