'use client';

import React, { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { clearDemoSessionCookies } from '@/lib/demo-mode';
import { useStore } from '@/context/store-context';
import {
  Flame,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Clock3,
  CalendarClock,
  Package,
  Building2,
  Users,
  ShoppingCart,
  Send,
  Phone,
  Plus,
  ClipboardList,
  Wallet,
} from 'lucide-react';
import { buttonClasses } from '@/components/ui/button';
import { formatKES } from '@/lib/formatters';
import { formatScheduledDeliveryEAT, getOrderScheduledAt } from '@/lib/scheduled-delivery';
import { translations } from '@/lib/i18n';
import { useLocale } from '@/lib/use-locale';
import { LOW_STOCK_CYLINDER_THRESHOLD, toNairobiDateKey } from '@/lib/dashboard/aggregates';

const NAIROBI_TIMEZONE = 'Africa/Nairobi';

const DashboardChartsPanel = dynamic(
  () => import('@/components/charts/dashboard-charts-panel').then((m) => m.DashboardChartsPanel),
  {
    ssr: false,
    loading: () => (
      <section
        aria-busy="true"
        aria-label="Loading performance charts"
        className="rounded-xl border border-slate-200 bg-surface-card p-6 text-center text-sm text-slate-600"
      >
        Loading sales &amp; stock charts…
      </section>
    ),
  }
);

const timeLabel = (value: string) =>
  new Intl.DateTimeFormat('en-KE', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: NAIROBI_TIMEZONE,
  }).format(new Date(value));

const formatNairobiDateLabel = (date: Date, locale: 'en' | 'sw') =>
  new Intl.DateTimeFormat(locale === 'sw' ? 'sw-KE' : 'en-KE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: NAIROBI_TIMEZONE,
  }).format(date);

function StatusPill({ status }: { status: string }) {
  const styles: Record<string, string> = {
    paid: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20',
    pending: 'bg-amber-50 text-amber-800 ring-amber-600/20',
    assigned: 'bg-sky-50 text-sky-800 ring-sky-600/20',
    in_transit: 'bg-blue-50 text-blue-800 ring-blue-600/20',
    delivered: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20',
    cancelled: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  };
  const labels: Record<string, string> = {
    in_transit: 'In transit',
    paid: 'Paid',
    pending: 'Pending',
    assigned: 'Assigned',
    delivered: 'Delivered',
    cancelled: 'Cancelled',
  };

  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide ring-1 ring-inset ${
        styles[status] || 'bg-slate-100 text-slate-700 ring-slate-500/20'
      }`}
    >
      {labels[status] || status.replace('_', ' ')}
    </span>
  );
}

function Panel({
  title,
  action,
  children,
  className = '',
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-surface-card ${className}`}>
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <h2 className="min-w-0 truncate text-sm font-semibold text-slate-900">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function SignedOutRedirect() {
  const router = useRouter();
  useEffect(() => {
    clearDemoSessionCookies();
    router.replace('/login');
  }, [router]);
  return (
    <div role="status" className="flex min-h-[60vh] items-center justify-center gap-2 text-sm text-slate-600">
      <Flame className="h-5 w-5 text-brand-700" aria-hidden="true" /> Opening sign in…
    </div>
  );
}

export default function HomePage() {
  const { currentUser, branches, orders, inventory, products, staffList } = useStore();
  const [locale] = useLocale();
  const t = translations[locale];

  const [selectedBranchId, setSelectedBranchId] = useState<string | 'all'>('all');
  const [nowDate, setNowDate] = useState<Date | null>(null);

  useEffect(() => {
    setNowDate(new Date());
    const interval = window.setInterval(() => setNowDate(new Date()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const todayKey = useMemo(() => (nowDate ? toNairobiDateKey(nowDate) : ''), [nowDate]);
  const dateLabel = useMemo(() => (nowDate ? formatNairobiDateLabel(nowDate, locale) : ''), [nowDate, locale]);

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const branchById = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);

  const todayOrders = useMemo(() => {
    if (!todayKey) return [];
    return orders.filter(
      (order) => order.delivery_status !== 'cancelled' && toNairobiDateKey(order.created_at) === todayKey
    );
  }, [orders, todayKey]);

  const myOrdersToday = useMemo(() => {
    if (!currentUser) return [];
    return todayOrders.filter((order) => order.sales_rep_id === currentUser.id);
  }, [todayOrders, currentUser]);

  const recentMyOrders = useMemo(
    () => [...myOrdersToday].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6),
    [myOrdersToday]
  );

  const scopedOrders = useMemo(
    () => (selectedBranchId === 'all' ? orders : orders.filter((order) => order.branch_id === selectedBranchId)),
    [orders, selectedBranchId]
  );

  const scopedTodayOrders = useMemo(
    () =>
      selectedBranchId === 'all'
        ? todayOrders
        : todayOrders.filter((order) => order.branch_id === selectedBranchId),
    [todayOrders, selectedBranchId]
  );

  const unpaidOrdersToday = useMemo(
    () => scopedTodayOrders.filter((order) => order.payment_status === 'pending'),
    [scopedTodayOrders]
  );

  const deliveredToday = useMemo(() => {
    if (!todayKey) return 0;
    return scopedOrders.filter(
      (order) =>
        order.delivery_status === 'delivered' &&
        order.delivered_at &&
        toNairobiDateKey(order.delivered_at) === todayKey
    ).length;
  }, [scopedOrders, todayKey]);

  const lowStock = useMemo(() => {
    return inventory
      .filter((item) => selectedBranchId === 'all' || item.branch_id === selectedBranchId)
      .map((item) => ({
        ...item,
        product: productById.get(item.product_id),
        branch: branchById.get(item.branch_id),
      }))
      .filter((item) => item.product?.category === 'cylinder' && item.full_units <= LOW_STOCK_CYLINDER_THRESHOLD)
      .sort((a, b) => a.full_units - b.full_units);
  }, [inventory, selectedBranchId, productById, branchById]);

  const activeBranches = useMemo(
    () =>
      branches.filter(
        (branch) => branch.is_active && (selectedBranchId === 'all' || branch.id === selectedBranchId)
      ),
    [branches, selectedBranchId]
  );

  const recentOrders = useMemo(
    () => [...scopedOrders].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6),
    [scopedOrders]
  );

  const pendingApprovals = useMemo(
    () => staffList.filter((staff) => staff.approval_status === 'pending'),
    [staffList]
  );

  const branchSummaryRows = useMemo(() => {
    return activeBranches.map((branch) => {
      const branchTodayOrders = todayOrders.filter((order) => order.branch_id === branch.id);
      const branchPaidSales = branchTodayOrders
        .filter((order) => order.payment_status === 'paid')
        .reduce((sum, order) => sum + order.total_kes, 0);
      const branchInventory = inventory.filter((item) => item.branch_id === branch.id);
      const fullUnits = branchInventory.reduce((sum, item) => sum + item.full_units, 0);
      const emptyUnits = branchInventory.reduce((sum, item) => sum + item.empty_units, 0);
      const branchLowStock = branchInventory.filter((item) => {
        const product = productById.get(item.product_id);
        return product?.category === 'cylinder' && item.full_units <= LOW_STOCK_CYLINDER_THRESHOLD;
      }).length;
      return { branch, branchPaidSales, fullUnits, emptyUnits, branchLowStock };
    });
  }, [activeBranches, todayOrders, inventory, productById]);

  if (!currentUser) {
    // Signed-out (or session lost): go straight to sign-in instead of showing a
    // landing card with no navigation.
    return <SignedOutRedirect />;
  }

  if (currentUser.role === 'sales_rep') {
    const mySalesToday = myOrdersToday
      .filter((order) => order.payment_status === 'paid')
      .reduce((sum, order) => sum + order.total_kes, 0);

    return (
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-5 pb-24 sm:px-6 lg:px-8">
        <section className="relative overflow-hidden rounded-xl border border-slate-800 bg-slate-950 p-5 text-white">
          <div
            aria-hidden="true"
            className="absolute inset-y-0 right-0 w-1/2 bg-gradient-to-l from-brand-500/10 to-transparent"
          />
          <div className="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-300">{t.homeSalesDesk}</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight">{currentUser.full_name.split(' ')[0]}</h1>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-300 tabular-nums">
                <span>
                  Paid today <strong className="text-white">{formatKES(mySalesToday)}</strong>
                </span>
                <span>
                  Receipts <strong className="text-white">{myOrdersToday.length}</strong>
                </span>
              </div>
            </div>
            <Link href="/sales" className={buttonClasses({ variant: 'primary' })}>
              <Plus className="h-4 w-4" aria-hidden="true" /> {t.homeNewSale}
            </Link>
          </div>
        </section>

        <div className="flex flex-wrap gap-2">
          <Link href="/inventory" className={buttonClasses({ variant: 'outline', size: 'sm' })}>
            <Package className="h-4 w-4" aria-hidden="true" />
            {t.navStock}
          </Link>
          <Link href="/reports" className={buttonClasses({ variant: 'outline', size: 'sm' })}>
            <ClipboardList className="h-4 w-4" aria-hidden="true" />
            {t.navReports}
          </Link>
        </div>

        <Panel title={t.homeSalesToday}>
          {recentMyOrders.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-slate-600">{t.homeNoSalesYet}</div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recentMyOrders.map((order) => (
                <li key={order.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{order.customer_name}</p>
                    <p className="text-xs text-slate-600">
                      {order.order_number} · {timeLabel(order.created_at)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-medium text-slate-900 tabular-nums">{formatKES(order.total_kes)}</p>
                    <div className="mt-1 flex justify-end">
                      <StatusPill status={order.payment_status} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    );
  }

  if (currentUser.role === 'rider') {
    const myDeliveries = orders.filter(
      (order) => order.rider_id === currentUser.id || order.rider_ids?.includes(currentUser.id)
    );
    const activeJobs = myDeliveries
      .filter((order) => order.delivery_status === 'assigned' || order.delivery_status === 'in_transit')
      .sort((a, b) =>
        (getOrderScheduledAt(a) || a.assigned_at || a.created_at).localeCompare(
          getOrderScheduledAt(b) || b.assigned_at || b.created_at,
        ),
      );
    const currentJob = activeJobs[0];
    const currentJobScheduledAt = currentJob ? getOrderScheduledAt(currentJob) : null;
    const completedToday = myDeliveries.filter(
      (order) =>
        order.delivery_status === 'delivered' &&
        order.delivered_at &&
        todayKey &&
        toNairobiDateKey(order.delivered_at) === todayKey
    ).length;

    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-5 pb-24 sm:px-6">
        <section className="rounded-xl border border-slate-800 bg-slate-950 p-5 text-white">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-300">Rider</p>
          <h1 className="mt-1 text-xl font-semibold">{currentUser.full_name}</h1>
          <p className="mt-1 text-sm text-slate-300 tabular-nums">
            {currentUser.vehicle_plate || 'No vehicle'} · {activeJobs.length} active · {completedToday} done today
          </p>
        </section>
        {currentJob ? (
          <section className="rounded-lg border border-brand-200 bg-brand-50/40 p-4">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium uppercase tracking-wide text-brand-800">Next delivery</span>
              <StatusPill status={currentJob.delivery_status} />
            </div>
            {currentJobScheduledAt && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-950">
                <CalendarClock className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                Scheduled: {formatScheduledDeliveryEAT(currentJobScheduledAt)} EAT
              </p>
            )}
            <h2 className="mt-2 text-lg font-semibold text-slate-950">{currentJob.customer_name}</h2>
            <p className="mt-1 text-sm text-slate-700">
              {currentJob.delivery_estate || 'Location not provided'}
              {currentJob.delivery_address ? ` · ${currentJob.delivery_address}` : ''}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {currentJob.customer_phone && (
                <a
                  href={`tel:${currentJob.customer_phone}`}
                  className={buttonClasses({ variant: 'outline', size: 'sm' })}
                >
                  <Phone className="h-4 w-4" aria-hidden="true" /> Call
                </a>
              )}
              <Link href="/rider" className={buttonClasses({ variant: 'primary', size: 'sm' })}>
                {t.homeOpenRunSheet} <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </section>
        ) : (
          <section className="rounded-lg border border-dashed border-slate-300 bg-surface-card px-4 py-10 text-center text-sm text-slate-600">
            <CheckCircle2 className="mx-auto mb-2 h-7 w-7 text-emerald-700" aria-hidden="true" />
            No active deliveries.
          </section>
        )}
      </div>
    );
  }

  if (currentUser.approval_status !== 'approved') {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <Clock3 className="mx-auto h-8 w-8 text-amber-600" aria-hidden="true" />
        <h1 className="mt-3 text-lg font-semibold text-slate-900">Account awaiting approval</h1>
      </div>
    );
  }

  const isManager = currentUser.role === 'admin' || currentUser.role === 'director';
  const attentionCount =
    (lowStock.length > 0 ? 1 : 0) +
    (isManager && pendingApprovals.length > 0 ? 1 : 0) +
    (unpaidOrdersToday.length > 0 ? 1 : 0);

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-4 px-4 py-5 pb-24 sm:px-6 lg:px-8">
      <header className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="min-h-[1rem] text-xs font-medium uppercase tracking-wide text-slate-600">
            {dateLabel || '\u00A0'}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-950">{t.homeOverview}</h1>
            <span className="rounded-full bg-surface-subtle px-2.5 py-0.5 text-xs font-medium capitalize text-slate-700">
              {currentUser.role.replace('_', ' ')}
            </span>
          </div>
          <p className="mt-1 hidden text-sm text-slate-600 sm:block">{t.homeSubtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/sales" className={buttonClasses({ variant: 'primary', size: 'sm' })}>
            <Plus className="h-4 w-4" aria-hidden="true" /> {t.homeNewSale}
          </Link>
          <Link href="/operations" className={buttonClasses({ variant: 'outline', size: 'sm' })}>
            <Send className="h-4 w-4" aria-hidden="true" /> {t.homeDispatch}
          </Link>
          <Link href="/inventory" className={buttonClasses({ variant: 'outline', size: 'sm' })}>
            <Package className="h-4 w-4" aria-hidden="true" /> {t.homeInventory}
          </Link>
          {isManager && (
            <Link href="/expenses" className={buttonClasses({ variant: 'outline', size: 'sm' })}>
              <Wallet className="h-4 w-4" aria-hidden="true" /> {t.homeExpenses}
            </Link>
          )}
        </div>
      </header>

      {attentionCount > 0 && (
        <section className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
          <div className="mb-2 flex items-center gap-2 text-amber-950">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <h2 className="text-sm font-semibold">{t.homeAttention}</h2>
          </div>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
            {lowStock.length > 0 && (
              <Link
                href="/inventory"
                className="flex min-h-[44px] items-center justify-between rounded-md border border-amber-200/80 bg-surface-card px-3 py-2 text-sm hover:border-rose-300"
              >
                <span className="flex items-center gap-2 text-slate-700">
                  <Package className="h-4 w-4 text-rose-700" aria-hidden="true" />
                  {t.homeLowStock}
                </span>
                <span className="font-semibold text-rose-700 tabular-nums">{lowStock.length}</span>
              </Link>
            )}
            {isManager && pendingApprovals.length > 0 && (
              <Link
                href="/staff"
                className="flex min-h-[44px] items-center justify-between rounded-md border border-amber-200/80 bg-surface-card px-3 py-2 text-sm hover:border-amber-300"
              >
                <span className="flex items-center gap-2 text-slate-700">
                  <Users className="h-4 w-4 text-amber-700" aria-hidden="true" />
                  {t.homeStaffApprovals}
                </span>
                <span className="font-semibold text-amber-800 tabular-nums">{pendingApprovals.length}</span>
              </Link>
            )}
            {unpaidOrdersToday.length > 0 && (
              <Link
                href="/sales?tab=unpaid"
                className="flex min-h-[44px] items-center justify-between rounded-md border border-amber-200/80 bg-surface-card px-3 py-2 text-sm hover:border-brand-300"
              >
                <span className="flex items-center gap-2 text-slate-700">
                  <Wallet className="h-4 w-4 text-brand-700" aria-hidden="true" />
                  {t.homeUnpaidToday}
                </span>
                <span className="font-semibold text-brand-700 tabular-nums">{unpaidOrdersToday.length}</span>
              </Link>
            )}
          </div>
        </section>
      )}

      <DashboardChartsPanel selectedBranchId={selectedBranchId} onBranchChange={setSelectedBranchId} />

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)]">
        <Panel
          title={t.homeBranches}
          action={
            <Link
              href="/inventory"
              className="inline-flex min-h-[44px] items-center px-2 text-xs font-semibold text-brand-700 hover:text-brand-800 sm:min-h-[32px]"
            >
              {t.homeInventory}
            </Link>
          }
        >
          {branchSummaryRows.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-600">No active branches.</div>
          ) : (
            <div className="w-full overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-surface-subtle text-[11px] uppercase tracking-wide text-slate-600">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium sm:px-4">
                      Branch
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium sm:px-4">
                      Paid today
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium sm:px-4">
                      Full / empty
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium sm:px-4">
                      Low stock (≤{LOW_STOCK_CYLINDER_THRESHOLD})
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {branchSummaryRows.map(({ branch, branchPaidSales, fullUnits, emptyUnits, branchLowStock }) => (
                    <tr key={branch.id} className="hover:bg-slate-50/60">
                      <td className="px-3 py-2.5 sm:px-4">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-700">
                            <Building2 className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-900">{branch.name}</p>
                            <p className="text-xs text-slate-600">
                              {branch.location_estate} · {branch.code}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-medium tabular-nums text-slate-900 sm:px-4">
                        {formatKES(branchPaidSales)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-slate-700 sm:px-4">
                        {fullUnits} / {emptyUnits}
                      </td>
                      <td className="px-3 py-2.5 sm:px-4">
                        <span
                          className={`inline-flex min-w-[2rem] justify-center rounded px-2 py-0.5 text-xs font-medium tabular-nums ${
                            branchLowStock > 0 ? 'bg-rose-50 text-rose-800' : 'bg-emerald-50 text-emerald-800'
                          }`}
                        >
                          {branchLowStock || 'OK'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <div className="min-w-0 space-y-4">
          <Panel
            title={t.homeLowStockTitle}
            action={<span className="text-xs font-medium text-slate-600 tabular-nums">{lowStock.length}</span>}
          >
            {lowStock.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-slate-600">
                <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-emerald-700" aria-hidden="true" />
                No low-stock cylinder alerts.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {lowStock.slice(0, 6).map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">
                        {item.product?.brand}{' '}
                        {item.product?.size_kg ? `${item.product.size_kg}kg` : item.product?.name}
                      </p>
                      <p className="truncate text-xs text-slate-600">{item.branch?.name || 'Unknown branch'}</p>
                    </div>
                    <span className="shrink-0 rounded bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-800 tabular-nums">
                      {item.full_units} full
                    </span>
                  </li>
                ))}
                {lowStock.length > 6 && (
                  <li className="px-4 py-2 text-xs text-slate-600">+{lowStock.length - 6} more</li>
                )}
              </ul>
            )}
          </Panel>

          <Panel
            title={t.homeRecentActivity}
            action={
              <Link
                href="/reports"
                className="inline-flex min-h-[44px] items-center px-2 text-xs font-semibold text-brand-700 hover:text-brand-800 sm:min-h-[32px]"
              >
                {t.navReports}
              </Link>
            }
          >
            {recentOrders.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-slate-600">No orders recorded.</div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {recentOrders.map((order) => {
                  const branchName = branchById.get(order.branch_id)?.name || 'Unknown branch';
                  return (
                    <li key={order.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">{order.customer_name}</p>
                        <p className="truncate text-xs text-slate-600">
                          {order.order_number} · {branchName} · {timeLabel(order.created_at)}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-medium text-slate-900 tabular-nums">{formatKES(order.total_kes)}</p>
                        <div className="mt-1 flex justify-end gap-1">
                          <StatusPill status={order.payment_status} />
                          <StatusPill status={order.delivery_status} />
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-xs text-slate-600">
        <span>
          {t.homeDeliveredToday}:{' '}
          <strong className="font-semibold text-slate-800 tabular-nums">{deliveredToday}</strong>
        </span>
        <div className="hidden flex-wrap gap-1 sm:flex sm:gap-3">
          <Link
            href="/sales"
            className="inline-flex min-h-[44px] items-center gap-1.5 px-2 font-medium text-slate-700 hover:text-brand-700 sm:min-h-[32px]"
          >
            <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" /> {t.homeNewSale}
          </Link>
          <Link
            href="/operations"
            className="inline-flex min-h-[44px] items-center gap-1.5 px-2 font-medium text-slate-700 hover:text-brand-700 sm:min-h-[32px]"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" /> {t.homeDispatch}
          </Link>
          <Link
            href="/inventory"
            className="inline-flex min-h-[44px] items-center gap-1.5 px-2 font-medium text-slate-700 hover:text-brand-700 sm:min-h-[32px]"
          >
            <Package className="h-3.5 w-3.5" aria-hidden="true" /> {t.homeInventory}
          </Link>
        </div>
      </footer>
    </div>
  );
}
