'use client';

import React, { useCallback, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { useStore } from '@/context/store-context';
import { IS_DEMO_MODE, setDemoSessionCookies } from '@/lib/demo-mode';
import type { StaffProfile } from '@/types';
import { Badge } from '@/components/ui/badge';
import { AuthShell, type AuthRailItem } from '@/components/auth/auth-shell';
import { SignInForm } from './SignInForm';
import { ForgotPasswordForm } from './ForgotPasswordForm';
import { DemoAccounts } from './DemoAccounts';
import { getPostLoginPath, safeInternalPath } from './helpers';

const SIGNIN_RAIL_ITEMS: AuthRailItem[] = [
  {
    code: 'POS',
    title: 'Counter POS & M-Pesa',
    description: 'Cylinder refills, brand exchanges, and end-of-shift Z-reports.',
  },
  {
    code: 'DLV',
    title: 'Rider Dispatch',
    description: 'Assigned estate run-sheets, customer calls, and delivery confirmation.',
  },
  {
    code: 'STK',
    title: 'Multi-Branch Stock',
    description: 'Live full and empty cylinder counts across Nairobi stations.',
  },
];

const RECOVERY_RAIL_ITEMS: AuthRailItem[] = [
  {
    code: '01',
    title: 'Works on any device',
    description: 'Open the email link from Gmail, Outlook, or your phone browser.',
  },
  {
    code: '02',
    title: 'Short validity window',
    description: 'Links expire quickly and can only be used once.',
  },
  {
    code: '03',
    title: 'Phone-only accounts',
    description: 'Ask your branch supervisor if your profile has no work email.',
  },
];

export function LoginContent() {
  const searchParams = useSearchParams();
  const redirectTarget = safeInternalPath(searchParams.get('redirect'));
  const { setCurrentUser, staffList, refreshLiveData } = useStore();

  const linkError = searchParams.get('error');
  const emailConfirmed = searchParams.get('confirmed') === '1';
  const [view, setView] = useState<'signin' | 'reset'>(searchParams.get('forgot') ? 'reset' : 'signin');
  const [resetPrefill, setResetPrefill] = useState('');

  const goNext = useCallback(
    (user: StaffProfile) => {
      window.location.replace(getPostLoginPath(user, redirectTarget));
    },
    [redirectTarget]
  );

  const handleSignedIn = useCallback(
    (user: StaffProfile) => {
      setCurrentUser(user);
      localStorage.setItem('gwg_user', JSON.stringify(user));
      setDemoSessionCookies(user.id, user.role, user.approval_status);
      if (user.approval_status === 'approved') {
        void refreshLiveData();
      }
      goNext(user);
    },
    [setCurrentUser, refreshLiveData, goNext]
  );

  const handleDemoSelect = useCallback(
    (user: StaffProfile) => {
      setCurrentUser(user);
      localStorage.setItem('gwg_user', JSON.stringify(user));
      localStorage.setItem('gwg_demo_user_id', user.id);
      setDemoSessionCookies(user.id, user.role, user.approval_status);
      goNext(user);
    },
    [setCurrentUser, goNext]
  );

  const isSignIn = view === 'signin';

  return (
    <AuthShell
      routeLabel={isSignIn ? 'Staff Sign-In' : 'Account Recovery'}
      railTitle={isSignIn ? 'Branch shift access' : 'Reset your password'}
      railDescription={
        isSignIn
          ? 'Sign in to open counter POS cashiering, manage rider deliveries, or reconcile branch cylinder stock.'
          : 'We send a single-use recovery link directly to your registered work email address.'
      }
      railItems={isSignIn ? SIGNIN_RAIL_ITEMS : RECOVERY_RAIL_ITEMS}
      railFooterNote={
        isSignIn
          ? 'Signed in with a phone number and locked out? Ask your branch supervisor to reset access.'
          : undefined
      }
      switchLink={
        isSignIn
          ? { prefix: 'New staff member?', label: 'Request access', href: '/signup' }
          : undefined
      }
      brandBadge={IS_DEMO_MODE ? <Badge variant="warning">Demo</Badge> : undefined}
    >
      <div className="space-y-6">
        {emailConfirmed && !linkError && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>
              Your email has been confirmed. Sign in below to continue or check your approval
              status.
            </span>
          </div>
        )}

        {linkError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
            <span>{linkError}</span>
          </div>
        )}

        {isSignIn ? (
          <SignInForm
            onSignedIn={handleSignedIn}
            onForgot={(id) => {
              setResetPrefill(id.includes('@') ? id.trim() : '');
              setView('reset');
            }}
          />
        ) : (
          <ForgotPasswordForm defaultEmail={resetPrefill} onBack={() => setView('signin')} />
        )}

        {IS_DEMO_MODE && isSignIn && (
          <DemoAccounts staffList={staffList} onSelect={handleDemoSelect} />
        )}

        {isSignIn && (
          <div className="flex flex-wrap items-center justify-center gap-x-1.5 border-t border-slate-100 pt-4 text-sm lg:hidden">
            <span className="text-slate-600">New staff member?</span>
            <Link
              href="/signup"
              className="inline-flex min-h-[44px] items-center whitespace-nowrap rounded-md px-1 font-semibold text-brand-700 hover:text-brand-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              Request station access →
            </Link>
          </div>
        )}
      </div>
    </AuthShell>
  );
}
