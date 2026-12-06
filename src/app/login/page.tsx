import { Suspense } from 'react';
import { LoginContent } from './LoginContent';

function LoginSkeleton() {
  return (
    <div
      className="flex min-h-[100dvh] w-full flex-col bg-surface-card sm:bg-surface-canvas lg:flex-row"
      aria-busy="true"
    >
      <div className="border-b border-slate-800 bg-surface-inverse lg:hidden">
        <div className="h-[3px] w-full bg-brand-700" />
        <div className="flex h-14 items-center justify-between px-4 sm:px-6">
          <div className="h-8 w-36 animate-pulse rounded-lg bg-slate-800" />
          <div className="h-5 w-24 animate-pulse rounded bg-slate-800" />
        </div>
      </div>

      <aside className="hidden shrink-0 flex-col border-r border-slate-800 bg-surface-inverse lg:flex lg:w-[410px] xl:w-[460px]">
        <div className="h-[3px] w-full bg-brand-700" />
        <div className="space-y-8 p-10 xl:p-12">
          <div className="h-10 w-44 animate-pulse rounded-lg bg-slate-800" />
          <div className="space-y-3 pt-4">
            <div className="h-8 w-56 animate-pulse rounded bg-slate-800" />
            <div className="h-4 w-72 animate-pulse rounded bg-slate-800/80" />
          </div>
          <div className="space-y-4 border-y border-white/10 py-6">
            <div className="h-12 w-full animate-pulse rounded bg-slate-800/60" />
            <div className="h-12 w-full animate-pulse rounded bg-slate-800/60" />
            <div className="h-12 w-full animate-pulse rounded bg-slate-800/60" />
          </div>
        </div>
      </aside>

      <div className="flex flex-1 flex-col">
        <div className="hidden h-16 border-b border-slate-200 bg-surface-card lg:block" />
        <div className="flex-1 px-5 pt-6 sm:flex sm:items-center sm:justify-center sm:px-6 sm:py-10">
          <div className="w-full space-y-5 sm:max-w-[440px] sm:rounded-xl sm:border sm:border-slate-200 sm:bg-surface-card sm:p-8">
            <div className="h-7 w-28 animate-pulse rounded bg-slate-200" />
            <div className="h-4 w-56 animate-pulse rounded bg-slate-100" />
            <div className="h-11 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-11 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-12 animate-pulse rounded-lg bg-slate-200" />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<LoginSkeleton />}>
      <LoginContent />
    </Suspense>
  );
}
