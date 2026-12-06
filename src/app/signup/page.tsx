'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Bike,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  MailCheck,
  Package,
  Phone,
  ShoppingCart,
  User,
} from 'lucide-react';
import { useStore } from '@/context/store-context';
import { AuthShell, type AuthRailItem } from '@/components/auth/auth-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { normalizeKenyanPhone } from '@/lib/formatters';

const SIGNUP_RAIL_ITEMS: AuthRailItem[] = [
  {
    code: '01',
    title: 'Submit details & confirm email',
    description: 'Enter your details, then click the confirmation link sent to your inbox.',
  },
  {
    code: '02',
    title: 'Admin review & branch assignment',
    description: 'A director or administrator verifies your profile and assigns your station.',
  },
  {
    code: '03',
    title: 'Sign in for shift',
    description: 'Once confirmed and approved, sign in with your email or phone and password.',
  },
];

const ROLE_OPTIONS: Array<{
  value: 'sales_rep' | 'rider' | 'operator';
  label: string;
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
}> = [
  { value: 'sales_rep', label: 'Sales POS', icon: ShoppingCart },
  { value: 'rider', label: 'Rider', icon: Bike },
  { value: 'operator', label: 'Operator', icon: Package },
];

export default function SignupPage() {
  const router = useRouter();
  const { signupStaff } = useStore();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [roleHint, setRoleHint] = useState<'sales_rep' | 'rider' | 'operator'>('sales_rep');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [needsEmailConfirmation, setNeedsEmailConfirmation] = useState(true);
  const [submittedPhone, setSubmittedPhone] = useState('');
  const [resending, setResending] = useState(false);
  const [resendNotice, setResendNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const hasMinLength = password.length >= 8;
  const passwordsMatch = Boolean(confirmPassword) && password === confirmPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!fullName || !email || !phone || !password) {
      setError('Please fill in all required registration fields.');
      return;
    }

    if (roleHint === 'rider' && !vehiclePlate.trim()) {
      setError('Motorbike registration plate is required for riders (e.g. KMDX 412M).');
      return;
    }

    if (password.length < 8) {
      setError('Your password must be at least 8 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setError('The passwords do not match.');
      return;
    }

    const cleanPhone = normalizeKenyanPhone(phone);

    setSubmitting(true);
    const result = await signupStaff(
      email,
      password,
      fullName,
      cleanPhone,
      roleHint === 'rider' ? vehiclePlate.toUpperCase() : undefined
    );
    setSubmitting(false);

    if (result.success) {
      setSubmittedPhone(cleanPhone);
      setNeedsEmailConfirmation(result.needsEmailConfirmation ?? true);
      setIsSuccess(true);
    } else {
      setError(result.message);
    }
  };

  const handleResendConfirmation = async () => {
    if (resending || !email) return;
    setResending(true);
    setResendNotice(null);
    try {
      const res = await fetch('/api/auth/resend-confirmation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: email.trim() }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setResendNotice({
          tone: 'err',
          text: body.error ?? 'Could not resend confirmation email. Try again shortly.',
        });
      } else {
        setResendNotice({
          tone: 'ok',
          text: 'Confirmation email resent. Check your inbox and spam folder.',
        });
      }
    } catch {
      setResendNotice({
        tone: 'err',
        text: "Can't reach the server. Check your connection and try again.",
      });
    } finally {
      setResending(false);
    }
  };

  const shellProps = {
    routeLabel: 'Access Request',
    railTitle: 'Request station access',
    railDescription:
      'Create your staff profile once. Access to POS, stock, and dispatch unlocks after administrator review.',
    railItems: SIGNUP_RAIL_ITEMS,
    railFooterNote: 'Already have an approved account? Sign in directly from the staff portal.',
    switchLink: { prefix: 'Already have access?', label: 'Sign in', href: '/login' },
    width: 'wide' as const,
  };

  if (isSuccess) {
    return (
      <AuthShell {...shellProps}>
        <div className="space-y-6">
          <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700">
            {needsEmailConfirmation ? (
              <MailCheck className="h-6 w-6" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            )}
          </div>

          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-950">
              {needsEmailConfirmation
                ? 'Check your email to confirm your account'
                : 'Access request submitted'}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              {needsEmailConfirmation ? (
                <>
                  We sent a confirmation link to{' '}
                  <strong className="font-semibold text-slate-950">{email}</strong>. Open your
                  email (and check your spam folder) and click the link to verify your account
                  before signing in.
                </>
              ) : (
                <>
                  The profile for <strong className="font-semibold text-slate-950">{fullName}</strong>{' '}
                  is pending review by an administrator or director.
                </>
              )}
            </p>
          </div>

          <div className="space-y-1.5 rounded-lg border border-slate-200 bg-surface-subtle/60 p-4 text-sm">
            <p className="font-semibold text-slate-950">{fullName}</p>
            <p className="text-xs text-slate-600">{email}</p>
            {submittedPhone && (
              <p className="font-mono text-xs text-slate-600">{submittedPhone}</p>
            )}
          </div>

          <div className="space-y-2 rounded-lg border border-slate-200 bg-surface-card p-4 text-sm text-slate-700">
            <p className="font-semibold text-slate-950">What happens next</p>
            <ol className="list-decimal space-y-1 pl-4 text-xs leading-relaxed text-slate-600">
              {needsEmailConfirmation && (
                <li>
                  Confirm your email address using the link sent to{' '}
                  <span className="font-medium text-slate-800">{email}</span>.
                </li>
              )}
              <li>An administrator reviews your staff profile and assigns your station branch.</li>
              <li>
                Once {needsEmailConfirmation ? 'confirmed and approved' : 'approved'}, sign in with
                your email or phone and password.
              </li>
            </ol>
          </div>

          {resendNotice && (
            <div
              role="status"
              className={`rounded-lg border p-3 text-xs font-medium ${
                resendNotice.tone === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-red-200 bg-red-50 text-red-800'
              }`}
            >
              {resendNotice.text}
            </div>
          )}

          {needsEmailConfirmation ? (
            <div className="space-y-2.5">
              <Button onClick={() => router.push('/login')} size="lg" className="w-full">
                Go to sign in
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                isLoading={resending}
                onClick={handleResendConfirmation}
                className="w-full"
              >
                Resend confirmation email
              </Button>
            </div>
          ) : (
            <Button onClick={() => router.push('/pending')} size="lg" className="w-full">
              View approval status
            </Button>
          )}
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell {...shellProps}>
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Request access</h1>
          <p className="mt-1 text-sm text-slate-600">
            Submit your staff details for administrator approval.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-4">
            <Input
              label="Full name"
              autoComplete="name"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Sarah Moraa"
              leftIcon={<User className="h-4 w-4" aria-hidden="true" />}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="Work email"
                type="email"
                autoComplete="email"
                autoCapitalize="none"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@gatewaygas.co.ke"
                leftIcon={<Mail className="h-4 w-4" aria-hidden="true" />}
              />

              <Input
                label="Mobile phone"
                type="tel"
                autoComplete="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0712 345 678"
                helperText="Formatted to +254"
                leftIcon={<Phone className="h-4 w-4" aria-hidden="true" />}
              />
            </div>
          </div>

          <fieldset className="space-y-2 text-left">
            <legend className="block text-sm font-medium text-slate-700">Requested role</legend>
            <div role="radiogroup" aria-label="Requested role" className="grid grid-cols-3 gap-2">
              {ROLE_OPTIONS.map((option) => {
                const Icon = option.icon;
                const selected = roleHint === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setRoleHint(option.value)}
                    className={`flex min-h-[64px] flex-col items-center justify-center gap-1.5 rounded-lg border px-2 py-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-1 ${
                      selected
                        ? 'border-brand-700 bg-brand-50 text-brand-900 ring-1 ring-brand-700'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 ${selected ? 'text-brand-700' : 'text-slate-500'}`}
                      aria-hidden="true"
                    />
                    <span className="whitespace-nowrap">{option.label}</span>
                  </button>
                );
              })}
            </div>

            {roleHint === 'rider' && (
              <div className="pt-2">
                <Input
                  label="Motorbike number plate"
                  required
                  value={vehiclePlate}
                  onChange={(e) => setVehiclePlate(e.target.value.toUpperCase())}
                  placeholder="KMDX 412M"
                  helperText="Used for dispatch and delivery identification"
                  className="font-mono uppercase tracking-wider"
                />
              </div>
            )}

            <p className="text-xs text-slate-600">
              Your final role and branch are assigned by an administrator on approval.
            </p>
          </fieldset>

          <div className="space-y-2.5 border-t border-slate-100 pt-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="Password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min. 8 characters"
                leftIcon={<Lock className="h-4 w-4" aria-hidden="true" />}
                rightElement={
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide passwords' : 'Show passwords'}
                    className="grid h-11 w-11 place-items-center rounded-md text-slate-500 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 sm:h-10 sm:w-10"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                }
              />

              <Input
                label="Confirm password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat password"
                leftIcon={<Lock className="h-4 w-4" aria-hidden="true" />}
                error={confirmPassword && password !== confirmPassword ? 'Passwords do not match' : undefined}
              />
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span
                className={`inline-flex items-center gap-1.5 font-medium ${
                  hasMinLength ? 'text-emerald-700' : 'text-slate-600'
                }`}
              >
                <Check
                  className={`h-3.5 w-3.5 ${hasMinLength ? 'text-emerald-700' : 'text-slate-400'}`}
                  aria-hidden="true"
                />
                8+ characters
              </span>
              <span
                className={`inline-flex items-center gap-1.5 font-medium ${
                  passwordsMatch ? 'text-emerald-700' : 'text-slate-600'
                }`}
              >
                <Check
                  className={`h-3.5 w-3.5 ${passwordsMatch ? 'text-emerald-700' : 'text-slate-400'}`}
                  aria-hidden="true"
                />
                Passwords match
              </span>
            </div>
          </div>

          <Button type="submit" isLoading={submitting} size="lg" className="w-full">
            Submit access request
          </Button>
        </form>

        <div className="flex flex-wrap items-center justify-center gap-x-1.5 border-t border-slate-100 pt-4 text-sm lg:hidden">
          <span className="text-slate-600">Already have access?</span>
          <Link
            href="/login"
            className="inline-flex min-h-[44px] items-center whitespace-nowrap rounded-md px-1 font-semibold text-brand-700 hover:text-brand-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
          >
            Sign in →
          </Link>
        </div>
      </div>
    </AuthShell>
  );
}
