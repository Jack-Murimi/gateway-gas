'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { TrendingUp, Trophy, Package, AlertTriangle, Layers } from 'lucide-react';
import { useStore } from '@/context/store-context';
import { IS_DEMO_MODE } from '@/lib/demo-mode';
import {
  buildDashboardChartPayload,
  DashboardChartPayload,
  LOW_STOCK_CYLINDER_THRESHOLD,
} from '@/lib/dashboard/aggregates';
import { formatKES } from '@/lib/formatters';
import { SalesTrendChart } from './sales-trend-chart';
import { BranchSalesChart } from './branch-sales-chart';
import { ProductSalesDonut } from './product-sales-donut';
import { StockLevelChart } from './stock-level-chart';

type Props = {
  selectedBranchId?: string | 'all';
  onBranchChange?: (branchId: string | 'all') => void;
};

export function DashboardChartsPanel({ selectedBranchId, onBranchChange }: Props) {
  const { branches: storeBranches, products: storeProducts, inventory: storeInventory, orders: storeOrders } = useStore();
  const [livePayload, setLivePayload] = useState<DashboardChartPayload | null>(null);
  const [loading, setLoading] = useState(!IS_DEMO_MODE);
  const [error, setError] = useState<string | null>(null);

  const [trendGranularity, setTrendGranularity] = useState<'day' | 'month'>('day');
  const [internalBranch, setInternalBranch] = useState<string | 'all'>('all');
  const globalBranch = selectedBranchId ?? internalBranch;
  const [trendBranch, setTrendBranch] = useState<string | 'all'>(globalBranch);
  const [productBranch, setProductBranch] = useState<string | 'all'>(globalBranch);

  useEffect(() => {
    setTrendBranch(globalBranch);
    setProductBranch(globalBranch);
  }, [globalBranch]);

  useEffect(() => {
    if (IS_DEMO_MODE) {
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const res = await fetch('/api/dashboard/charts');
        if (!res.ok) throw new Error('Failed to load chart data');
        const json = (await res.json()) as DashboardChartPayload;
        if (!cancelled) setLivePayload(json);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Failed to load charts');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const demoPayload = useMemo(() => {
    if (!IS_DEMO_MODE) return null;
    const activeBranches = storeBranches.filter((b) => b.is_active);
    const activeProducts = storeProducts.filter((p) => p.is_active);
    return buildDashboardChartPayload(activeBranches, activeProducts, storeInventory, storeOrders);
  }, [storeBranches, storeProducts, storeInventory, storeOrders]);

  const payload = IS_DEMO_MODE ? demoPayload : livePayload;
  const branches = payload?.branches ?? [];
  const selectedBranchName =
    globalBranch === 'all'
      ? 'All branches'
      : branches.find((b) => b.id === globalBranch)?.name || 'Selected branch';

  const handleGlobalBranchChange = (next: string | 'all') => {
    if (onBranchChange) {
      onBranchChange(next);
    } else {
      setInternalBranch(next);
    }
    setTrendBranch(next);
    setProductBranch(next);
  };

  // Branch is a filter and a grouping dimension on every chart.
  const trendData = useMemo(() => {
    const base = trendGranularity === 'day' ? payload?.salesTrendDay ?? [] : payload?.salesTrendMonth ?? [];
    if (trendBranch === 'all') return base;
    return base.map((p) => ({ ...p, total: Number(p[trendBranch] || 0) }));
  }, [payload, trendGranularity, trendBranch]);

  const branchSalesData = useMemo(() => {
    const base = payload?.salesByBranch ?? [];
    if (globalBranch === 'all') return base;
    return base.filter((b) => b.branchId === globalBranch);
  }, [payload, globalBranch]);

  const productData = useMemo(() => {
    const map = payload?.salesByProductByBranch;
    if (!map) return [];
    return map[productBranch] ?? map.all ?? [];
  }, [payload, productBranch]);

  const globalProductData = useMemo(() => {
    const map = payload?.salesByProductByBranch;
    if (!map) return [];
    return map[globalBranch] ?? map.all ?? [];
  }, [payload, globalBranch]);

  const stockData = useMemo(() => {
    const base = payload?.stockLevels ?? [];
    if (globalBranch === 'all') return base;
    return base.filter((s) => s.branchId === globalBranch);
  }, [payload, globalBranch]);

  const glance = useMemo(() => {
    const allBranchesSales = (payload?.salesByBranch ?? []).reduce((sum, b) => sum + b.total, 0);
    const monthSales = branchSalesData.reduce((sum, b) => sum + b.total, 0);
    const byBranchSorted = [...branchSalesData].sort((a, b) => b.total - a.total);
    const candidateTopBranch = byBranchSorted[0];
    const topBranch =
      globalBranch === 'all'
        ? candidateTopBranch && candidateTopBranch.total > 0
          ? candidateTopBranch
          : undefined
        : candidateTopBranch;
    const topProduct = [...globalProductData].sort((a, b) => b.total - a.total)[0];
    const totalStock = stockData.reduce((sum, s) => sum + s.fullUnits, 0);
    const lowStockSkuCount = payload?.lowStockSkuCountByBranch?.[globalBranch] ?? 0;
    const branchSharePct =
      globalBranch !== 'all' && allBranchesSales > 0 ? ((monthSales / allBranchesSales) * 100).toFixed(0) : null;

    return {
      monthSales,
      topBranch,
      topProduct,
      totalStock,
      lowStockSkuCount,
      branchSharePct,
    };
  }, [payload, branchSalesData, globalProductData, stockData, globalBranch]);

  if (error) {
    return (
      <section className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-6 text-center text-sm text-rose-800">
        {error}
      </section>
    );
  }

  return (
    <section className="min-w-0 space-y-4">
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-surface-card">
        <div className="flex flex-col gap-3 border-b border-slate-100 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-800 px-4 py-4 text-white sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight">Sales &amp; stock performance</h2>
            <p className="mt-1 text-sm text-slate-300">
              {selectedBranchName} · {payload?.monthLabel ?? 'Current month'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-medium text-slate-200" htmlFor="global-branch-filter">
              Branch focus
            </label>
            <select
              id="global-branch-filter"
              value={globalBranch}
              onChange={(e) => handleGlobalBranchChange(e.target.value === 'all' ? 'all' : e.target.value)}
              className="min-h-[44px] min-w-0 max-w-full rounded-md border border-slate-600 bg-slate-800 pl-3 pr-8 text-base text-white focus:outline-none focus:ring-2 focus:ring-brand-500 sm:min-h-[36px] sm:pl-2.5 sm:pr-8 sm:text-xs"
            >
              <option value="all">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-px bg-slate-200 lg:grid-cols-5">
          <div className="min-w-0 bg-surface-card p-3.5 sm:p-4">
            <div className="flex items-center gap-2 text-slate-600">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-emerald-700">
                <TrendingUp className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="truncate text-[11px] font-medium uppercase tracking-wide">Month sales</span>
            </div>
            <p className="mt-2 truncate text-lg font-semibold tracking-tight text-slate-950 tabular-nums sm:text-xl">
              {loading ? '—' : formatKES(glance.monthSales)}
            </p>
            <p className="mt-0.5 truncate text-xs text-slate-600">
              Paid · {selectedBranchName}
            </p>
          </div>

          <div className="min-w-0 bg-surface-card p-3.5 sm:p-4">
            <div className="flex items-center gap-2 text-slate-600">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-700">
                <Trophy className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="truncate text-[11px] font-medium uppercase tracking-wide">
                {globalBranch === 'all' ? 'Top branch' : 'Focused branch'}
              </span>
            </div>
            <p className="mt-2 truncate text-lg font-semibold tracking-tight text-slate-950">
              {loading ? '—' : glance.topBranch?.branchName || 'No sales yet'}
            </p>
            <p className="mt-0.5 truncate text-xs text-slate-600 tabular-nums">
              {loading || !glance.topBranch
                ? '—'
                : globalBranch === 'all'
                  ? `${formatKES(glance.topBranch.total)} this month`
                  : glance.branchSharePct !== null
                    ? `${glance.branchSharePct}% of total sales`
                    : `${formatKES(glance.topBranch.total)} this month`}
            </p>
          </div>

          <div className="min-w-0 bg-surface-card p-3.5 sm:p-4">
            <div className="flex items-center gap-2 text-slate-600">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-700">
                <Layers className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="truncate text-[11px] font-medium uppercase tracking-wide">Top product</span>
            </div>
            <p className="mt-2 truncate text-lg font-semibold tracking-tight text-slate-950">
              {loading ? '—' : glance.topProduct?.name || 'No sales yet'}
            </p>
            <p className="mt-0.5 truncate text-xs text-slate-600 tabular-nums">
              {loading || !glance.topProduct ? '—' : `${formatKES(glance.topProduct.total)} this month`}
            </p>
          </div>

          <div className="min-w-0 bg-surface-card p-3.5 sm:p-4">
            <div className="flex items-center gap-2 text-slate-600">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-700">
                <Package className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="truncate text-[11px] font-medium uppercase tracking-wide">Stock on hand</span>
            </div>
            <p className="mt-2 truncate text-lg font-semibold tracking-tight text-slate-950 tabular-nums sm:text-xl">
              {loading ? '—' : glance.totalStock.toLocaleString('en-KE')}
            </p>
            <p className="mt-0.5 truncate text-xs text-slate-600">Full units · {selectedBranchName}</p>
          </div>

          <div className="col-span-2 min-w-0 bg-surface-card p-3.5 sm:p-4 lg:col-span-1">
            <div className="flex items-center gap-2 text-slate-600">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
                  glance.lowStockSkuCount > 0 ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'
                }`}
              >
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="truncate text-[11px] font-medium uppercase tracking-wide">Low-stock cylinders</span>
            </div>
            <p
              className={`mt-2 truncate text-lg font-semibold tracking-tight tabular-nums sm:text-xl ${
                glance.lowStockSkuCount > 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {loading
                ? '—'
                : glance.lowStockSkuCount > 0
                  ? `${glance.lowStockSkuCount} SKU${glance.lowStockSkuCount === 1 ? '' : 's'} low`
                  : 'All healthy'}
            </p>
            <p className="mt-0.5 text-xs text-slate-600">
              {loading
                ? '—'
                : `Cylinder SKUs ≤${LOW_STOCK_CYLINDER_THRESHOLD} full · ${selectedBranchName}`}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <SalesTrendChart
          data={trendData}
          branches={branches}
          branchId={trendBranch}
          granularity={trendGranularity}
          onBranchChange={setTrendBranch}
          onGranularityChange={setTrendGranularity}
          loading={loading}
        />
        <BranchSalesChart
          data={branchSalesData}
          monthLabel={payload?.monthLabel ?? 'Current month'}
          loading={loading}
        />
        <ProductSalesDonut
          data={productData}
          branches={branches}
          branchId={productBranch}
          onBranchChange={setProductBranch}
          monthLabel={payload?.monthLabel ?? 'Current month'}
          loading={loading}
        />
        <StockLevelChart data={stockData} loading={loading} />
      </div>
    </section>
  );
}
