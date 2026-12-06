'use client';

import React from 'react';
import { CheckCircle2, Clock, LogOut, XCircle } from 'lucide-react';
import { useStore } from '@/context/store-context';
import { AuthShell, type AuthRailItem } from '@/components/auth/auth-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { IS_DEMO_MODE } from '@/lib/demo-mode';

const PENDING_RAIL_ITEMS: AuthRailItem[] = [
  {
    code: '01',
    title: 'Profile submitted',
    description: 'Your registration details are on file with management.',
  },
  {
    code: '02',
    title: 'Role & branch assignment',
    description: 'An administrator sets your station permissions before approval.',
  },
  {
    code: '03',
    title: 'Ready for shift',
    description: 'Sign out and sign back in once notified of approval.',
  },
];

export default function PendingPage() {
  const { currentUser, logout } = useStore();
  const isRejected = currentUser?.approval_status === 'rejected';

  return (
    <AuthShell
      routeLabel="Access Review"
      railTitle={isRejected ? 'Access not approved' : 'Awaiting admin review'}
      railDescription={
        isRejected
          ? 'This registration was declined by an administrator. Contact your branch director if this was unexpected.'
          : 'Your staff profile has been received. A director or administrator will verify your details and assign your branch.'
      }
      railItems={PENDING_RAIL_ITEMS}
    >
      <div className="space-y-6">
        <div
          className={`flex h-12 w-12 items-center justify-center rounded-lg border ${
            isRejected
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-amber-200 bg-amber-50 text-amber-700'
          }`}
        >
          {isRejected ? (
            <XCircle className="h-6 w-6" aria-hidden="true" />
          ) : (
            <Clock className="h-6 w-6" aria-hidden="true" />
          )}
        </div>

        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950">
            {isRejected ? 'Access request declined' : 'Waiting for approval'}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            {isRejected
              ? 'Your registration was not approved. Contact an administrator if you believe this is a mistake.'
              : 'Your email is confirmed and your account is waiting for approval. An administrator or director will review your details and assign your station role.'}
          </p>
        </div>

        <ol className="grid grid-cols-2 gap-2" aria-label="Approval progress">
          <li className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-xs font-semibold text-emerald-900">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>Email confirmed</span>
          </li>
          <li
            className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-semibold ${
              isRejected
                ? 'border-red-200 bg-red-50/70 text-red-900'
                : 'border-amber-200 bg-amber-50/70 text-amber-900'
            }`}
          >
            {isRejected ? (
              <XCircle className="h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
            ) : (
              <Clock className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            )}
            <span>{isRejected ? 'Declined' : 'Waiting for approval'}</span>
          </li>
        </ol>

        {currentUser && (
          <div className="space-y-2 rounded-lg border border-slate-200 bg-surface-subtle/60 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-950">
                  {currentUser.full_name}
                </p>
                <p className="truncate text-xs text-slate-600">{currentUser.email}</p>
              </div>
              <Badge variant={isRejected ? 'danger' : 'warning'}>
                {currentUser.approval_status}
              </Badge>
            </div>
            {(currentUser.phone || currentUser.vehicle_plate) && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-200/80 pt-2 font-mono text-xs text-slate-600">
                {currentUser.phone && <span>{currentUser.phone}</span>}
                {currentUser.vehicle_plate && <span>{currentUser.vehicle_plate}</span>}
              </div>
            )}
          </div>
        )}

        {IS_DEMO_MODE && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <strong className="font-semibold">Demo tip:</strong> Use the demo user switcher to try
            approved roles instantly.
          </div>
        )}

        <Button onClick={logout} variant="secondary" size="lg" className="w-full">
          <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
        </Button>
      </div>
    </AuthShell>
  );
}
