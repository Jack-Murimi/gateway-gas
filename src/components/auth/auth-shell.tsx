'use client';

import React from 'react';
import Link from 'next/link';
import { Flame, ArrowRight } from 'lucide-react';

export type AuthRailItem = {
  code: string;
  title: string;
  description: string;
};

export type AuthSwitchLink = {
  prefix?: string;
  label: string;
  href: string;
};

export type AuthShellProps = {
  routeLabel: string;
  railTitle: string;
  railDescription: string;
  railItems: AuthRailItem[];
  railFooterNote?: string;
  switchLink?: AuthSwitchLink;
  brandBadge?: React.ReactNode;
  width?: 'default' | 'wide';
  children: React.ReactNode;
};

export function AuthShell({
  routeLabel,
  railTitle,
  railDescription,
  railItems,
  railFooterNote,
  switchLink,
  brandBadge,
  width = 'default',
  children,
}: AuthShellProps) {
  const sheetMaxWidth = width === 'wide' ? 'sm:max-w-[576px]' : 'sm:max-w-[440px]';

  return (
    <div className="flex min-h-[100dvh] w-full flex-col bg-surface-card sm:bg-surface-canvas lg:flex-row">
      {/* Mobile & Tablet Masthead (< lg) */}
      <header className="border-b border-slate-800 bg-surface-inverse text-white lg:hidden">
        <div className="h-[3px] w-full bg-brand-700" aria-hidden="true" />
        <div className="pt-[env(safe-area-inset-top)]">
          <div className="mx-auto flex min-h-14 max-w-2xl items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-700 text-white">
                <Flame className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 leading-tight">
                <span className="block truncate text-sm font-bold tracking-tight text-white">
                  Gateway Gas
                </span>
                <span className="block truncate font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-slate-400">
                  {routeLabel}
                </span>
              </div>
              {brandBadge && <div className="ml-1 shrink-0">{brandBadge}</div>}
            </div>

            {switchLink && (
              <Link
                href={switchLink.href}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-md px-2 text-xs font-semibold text-brand-300 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <span>{switchLink.label}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Desktop Operational Rail (lg+) */}
      <aside className="relative hidden shrink-0 flex-col justify-between border-r border-slate-800 bg-surface-inverse text-white lg:flex lg:w-[410px] xl:w-[460px]">
        <div className="h-[3px] w-full shrink-0 bg-brand-700" aria-hidden="true" />

        <div className="flex flex-1 flex-col justify-between px-10 pb-8 pt-9 xl:px-12 xl:pt-11">
          <div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-700 text-white">
                  <Flame className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <span className="block text-base font-bold leading-tight tracking-tight text-white">
                    Gateway Gas
                  </span>
                  <span className="mt-0.5 block font-mono text-[11px] font-medium uppercase tracking-[0.15em] text-slate-400">
                    Nairobi LPG Operations
                  </span>
                </div>
              </div>
              {brandBadge}
            </div>

            <div className="mt-12">
              <h2 className="text-[28px] font-semibold leading-[1.18] tracking-[-0.02em] text-white">
                {railTitle}
              </h2>
              <p className="mt-3 max-w-[36ch] text-sm leading-relaxed text-slate-300">
                {railDescription}
              </p>
            </div>

            <dl className="mt-10 divide-y divide-white/10 border-y border-white/10">
              {railItems.map((item) => (
                <div key={item.code} className="flex items-start gap-4 py-4">
                  <dt className="w-8 shrink-0 pt-0.5 font-mono text-xs font-semibold tabular-nums text-brand-400">
                    {item.code}
                  </dt>
                  <dd className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white">{item.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                      {item.description}
                    </p>
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="mt-8 pt-6">
            {railFooterNote && (
              <p className="text-xs leading-relaxed text-slate-400">{railFooterNote}</p>
            )}
            <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-4 font-mono text-[11px] uppercase tracking-[0.12em] text-slate-400">
              <span>EAT · Africa/Nairobi</span>
              <span>Internal Portal</span>
            </div>
          </div>
        </div>
      </aside>

      {/* Right Task Stage */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Desktop Utility Bar */}
        <div className="hidden h-16 shrink-0 items-center justify-between border-b border-slate-200 bg-surface-card px-10 lg:flex xl:px-12">
          <span className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-slate-600">
            Auth / {routeLabel}
          </span>
          {switchLink ? (
            <div className="flex items-center gap-2 text-sm">
              {switchLink.prefix && (
                <span className="text-slate-600">{switchLink.prefix}</span>
              )}
              <Link
                href={switchLink.href}
                className="font-semibold text-brand-700 underline-offset-4 hover:text-brand-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 rounded"
              >
                {switchLink.label}
              </Link>
            </div>
          ) : (
            <span className="font-mono text-xs text-slate-600">Gateway Gas Staff Portal</span>
          )}
        </div>

        {/* Form Content Container */}
        <div className="flex-1 px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-6 sm:flex sm:items-center sm:justify-center sm:px-6 sm:py-10 lg:px-10">
          <div
            className={`w-full ${sheetMaxWidth} sm:rounded-xl sm:border sm:border-slate-200 sm:bg-surface-card sm:p-8`}
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
