'use client';

import React, { useMemo } from 'react';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts';
import { formatKES, formatKESCompact } from '@/lib/formatters';
import { ChartBranch, ProductSalesPoint } from '@/lib/dashboard/aggregates';
import { ChartContainer, ChartEmpty, ChartLoading } from './chart-primitives';
import { CHART_TOOLTIP_STYLE, PRODUCT_COLORS } from './chart-theme';
import { useReducedMotion } from './use-reduced-motion';

type Props = {
  data: ProductSalesPoint[];
  branches: ChartBranch[];
  branchId: string | 'all';
  onBranchChange: (value: string | 'all') => void;
  monthLabel: string;
  loading?: boolean;
};

export function ProductSalesDonut({ data, branches, branchId, onBranchChange, monthLabel, loading }: Props) {
  const prefersReducedMotion = useReducedMotion();
  const sorted = useMemo(() => [...data].sort((a, b) => b.total - a.total), [data]);
  const hasData = sorted.some((d) => d.total > 0);
  const total = sorted.reduce((sum, d) => sum + d.total, 0);
  const top = sorted.slice(0, 5);
  const topItem = top[0];

  return (
    <ChartContainer
      title="Sales mix by product / size"
      subtitle={`What sold in ${monthLabel} · Total ${hasData ? formatKES(total) : 'KES 0'}`}
      action={
        <select
          aria-label="Filter product mix by branch"
          value={branchId}
          onChange={(e) => onBranchChange(e.target.value === 'all' ? 'all' : e.target.value)}
          className="min-h-[44px] max-w-full rounded-md border border-slate-200 bg-white pl-2.5 pr-8 text-base text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-600 sm:min-h-[34px] sm:pl-2.5 sm:pr-7 sm:text-xs"
        >
          <option value="all">All branches</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      }
    >
      {loading ? (
        <ChartLoading height={300} />
      ) : !hasData ? (
        <ChartEmpty height={300} message="No paid product sales in this period." />
      ) : (
        <div
          className="grid min-h-[300px] grid-cols-1 gap-4 sm:h-[300px] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:gap-2"
          role="img"
          aria-label={`Product sales mix in ${monthLabel}: total ${formatKES(total)}${topItem ? `, top category ${topItem.name} at ${formatKES(topItem.total)}` : ''}.`}
        >
          <div className="relative h-[220px] min-w-0 sm:h-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={sorted}
                  dataKey="total"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius="58%"
                  outerRadius="85%"
                  paddingAngle={2}
                  isAnimationActive={!prefersReducedMotion}
                >
                  {sorted.map((entry, index) => (
                    <Cell key={entry.name} fill={PRODUCT_COLORS[index % PRODUCT_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={CHART_TOOLTIP_STYLE}
                  formatter={(value, name) => [formatKES(Number(value ?? 0)), String(name ?? '')]}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-xs text-slate-600">Total</span>
              <span className="text-lg font-semibold text-slate-900 tabular-nums">{formatKESCompact(total)}</span>
            </div>
          </div>
          <div className="flex min-h-0 min-w-0 flex-col justify-center px-1">
            <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-slate-600">Top contributors</p>
            <ul className="space-y-2.5 sm:overflow-auto sm:pr-1">
              {top.map((item, index) => {
                const pct = total > 0 ? (item.total / total) * 100 : 0;
                return (
                  <li key={item.name} className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: PRODUCT_COLORS[index % PRODUCT_COLORS.length] }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium text-slate-800">{item.name}</span>
                        <span className="shrink-0 tabular-nums text-slate-700">{pct.toFixed(0)}%</span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: PRODUCT_COLORS[index % PRODUCT_COLORS.length] }}
                        />
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600 tabular-nums">{formatKES(item.total)}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
            {sorted.length > 5 && (
              <p className="mt-2 text-xs text-slate-600">+{sorted.length - 5} more categories in tooltip</p>
            )}
          </div>
        </div>
      )}
    </ChartContainer>
  );
}
