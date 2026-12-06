'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { clearDemoSessionCookies } from '@/lib/demo-mode';
import { AuthShell, type AuthRailItem } from '@/components/auth/auth-shell';
import { Button, buttonClasses } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type LinkState = 'checking' | 'ready' | 'invalid';

const RESET_RAIL_ITEMS: AuthRailItem[] = [
  {
    code: '01',
    title: 'Minimum 8 characters',
    description: 'Use a password you do not reuse on personal accounts.',
  },
  {
    code: '02',
    title: 'Single-use recovery link',
    description: 'Each link works once and expires shortly after it is sent.',
  },
  {
    code: '03',
    title: 'Fresh shift sign-in',
    description: 'After saving, sign back in with your updated password.',
  },
];

export default function ResetPasswordPage() {
  const router = useRouter();
  const [linkState, setLinkState] = useState<LinkState>('checking');
  const [linkError, setLinkError] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const hasMinLength = password.length >= 8;
  const passwordsMatch = Boolean(confirmPassword) && password === confirmPassword;

  // Turn the token in the email link into a recovery session. Supports every shape
  // Supabase can send: implicit (#access_token=…), PKCE (?code=…, exchanged by the
  // client on init) and token-hash (?token_hash=…&type=recovery) links.
  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();

    (async () => {
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const query = new URLSearchParams(window.location.search);
      const urlError = hash.get('error_description') || query.get('error_description');

      try {
        if (urlError) throw new Error(urlError.replace(/\+/g, ' '));

        const accessToken = hash.get('access_token');
        const refreshToken = hash.get('refresh_token');
        const tokenHash = query.get('token_hash');

        if (accessToken && refreshToken) {
          const { error: sessionError } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (sessionError) throw sessionError;
        } else if (tokenHash) {
          const { error: otpError } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: 'recovery',
          });
          if (otpError) throw otpError;
        }

        // Remove tokens from the address bar so they aren't left in history.
        if (window.location.hash || window.location.search) {
          window.history.replaceState(window.history.state, '', '/reset-password');
        }

        const { data } = await supabase.auth.getSession();
        if (!data.session) throw new Error('missing session');
        if (!cancelled) setLinkState('ready');
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '';
        setLinkError(
          /expired|invalid/i.test(msg)
            ? 'This reset link is invalid or has expired.'
            : 'This reset link could not be verified.'
        );
        setLinkState('invalid');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setSuccess('');

    if (password.length < 8) {
      setError('Your password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('The passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const supabase = createClient();
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;

      setSuccess('Your password has been updated. Sign in with your new password.');
      await supabase.auth.signOut();
      clearDemoSessionCookies();
      window.setTimeout(() => router.replace('/login'), 1500);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      setError(
        /different from the old/i.test(msg)
          ? 'Choose a password different from your old one.'
          : msg || 'Could not update your password. Request a fresh reset link.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const eyeButton = (shown: boolean, toggle: () => void) => (
    <button
      type="button"
      onClick={toggle}
      aria-label={shown ? 'Hide password' : 'Show password'}
      className="grid h-11 w-11 place-items-center rounded-md text-slate-500 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 sm:h-10 sm:w-10"
    >
      {shown ? (
        <EyeOff className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Eye className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );

  return (
    <AuthShell
      routeLabel="Password Reset"
      railTitle="Set new credentials"
      railDescription="Choose a new password for your Gateway Gas staff account. All active sessions sign out once updated."
      railItems={RESET_RAIL_ITEMS}
      switchLink={{ prefix: 'Back to', label: 'Sign in', href: '/login' }}
    >
      {linkState === 'checking' && (
        <div className="space-y-5" aria-busy="true">
          <div className="space-y-2">
            <div className="h-7 w-44 animate-pulse rounded bg-slate-200" />
            <div className="h-4 w-64 animate-pulse rounded bg-slate-100" />
          </div>
          <div className="space-y-4">
            <div className="h-11 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-11 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-12 animate-pulse rounded-lg bg-slate-200" />
          </div>
          <p role="status" className="text-xs font-medium text-slate-600">
            Verifying your reset link…
          </p>
        </div>
      )}

      {linkState === 'invalid' && (
        <div className="space-y-5">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-950">
              Reset link not valid
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              {linkError} Reset links work once and expire after a short time. Request a fresh link
              from the sign-in screen.
            </p>
          </div>
          <div className="space-y-2.5 pt-1">
            <Link
              href="/login?forgot=1"
              className={buttonClasses({ variant: 'primary', size: 'lg', className: '!flex w-full' })}
            >
              Request a new reset link
            </Link>
            <Link
              href="/login"
              className={buttonClasses({ variant: 'outline', size: 'lg', className: '!flex w-full' })}
            >
              Back to sign in
            </Link>
          </div>
        </div>
      )}

      {linkState === 'ready' && (
        <div className="space-y-5">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-950">
              Set a new password
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Choose a new password for your staff account.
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
          {success && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
              <span>{success}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="New password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              leftIcon={<Lock className="h-4 w-4" aria-hidden="true" />}
              rightElement={eyeButton(showPassword, () => setShowPassword((v) => !v))}
            />
            <Input
              label="Confirm new password"
              type={showConfirmPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Enter the password again"
              leftIcon={<Lock className="h-4 w-4" aria-hidden="true" />}
              rightElement={eyeButton(showConfirmPassword, () => setShowConfirmPassword((v) => !v))}
              error={
                confirmPassword && password !== confirmPassword
                  ? 'Passwords do not match'
                  : undefined
              }
            />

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

            <Button
              type="submit"
              isLoading={isSubmitting}
              disabled={Boolean(success)}
              size="lg"
              className="w-full"
            >
              Update password
            </Button>
          </form>
        </div>
      )}
    </AuthShell>
  );
}
