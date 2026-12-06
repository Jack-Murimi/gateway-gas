'use client';

import React from 'react';

export function ChartContainer({
  title,
  subtitle,
  children,
  action,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <section className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-surface-card">
      <div className="flex flex-col gap-2 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-slate-600">{subtitle}</p>}
        </div>
        {action && <div className="min-w-0 max-w-full shrink-0 sm:ml-auto">{action}</div>}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

export function ChartLoading({ height = 260 }: { height?: number }) {
  return (
    <div
      className="flex w-full items-center justify-center"
      style={{ height }}
      role="status"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="flex flex-col items-center gap-2 text-slate-600">
        <div
          aria-hidden="true"
          className="h-6 w-6 animate-spin rounded-full border-2 border-slate-200 border-t-brand-600 motion-reduce:animate-none"
        />
        <span className="text-xs font-medium">Loading chart…</span>
      </div>
    </div>
  );
}

export function ChartEmpty({
  height = 260,
  message = 'No data available for the selected period.',
}: {
  height?: number;
  message?: string;
}) {
  return (
    <div
      className="flex w-full items-center justify-center rounded-md border border-dashed border-slate-200 bg-slate-50/50"
      style={{ height }}
    >
      <p className="px-4 text-center text-sm text-slate-600">{message}</p>
    </div>
  );
}
