'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowRight, Eye, EyeOff, Lock, Mail, MailWarning, Phone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { StaffProfile } from '@/types';
import { useLockout } from './useLockout';
import { IDENTIFIER_STORAGE_KEY, PHONE_LIKE_REGEX } from './helpers';

type Props = {
  onSignedIn: (user: StaffProfile) => void;
  onForgot: (currentIdentifier: string) => void;
};

export function SignInForm({ onSignedIn, onForgot }: Props) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const { isLocked, registerFailure, reset, remaining } = useLockout();
  const identifierRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  // Restore last identifier and focus where user needs to type next.
  useEffect(() => {
    const saved = localStorage.getItem(IDENTIFIER_STORAGE_KEY);
    if (saved) {
      setIdentifier(saved);
      passwordRef.current?.focus();
    } else {
      identifierRef.current?.focus();
    }
  }, []);

  const looksLikePhone = PHONE_LIKE_REGEX.test(identifier.trim());

  // Static banner during lockout — no per-second screen-reader chatter.
  const bannerMessage = isLocked
    ? 'Too many failed attempts. Please wait a moment before trying again.'
    : error;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked || isSubmitting) return;

    const trimmed = identifier.trim();
    if (!trimmed || !password) {
      setError('Enter your work email or phone, and your password.');
      (trimmed ? passwordRef : identifierRef).current?.focus();
      return;
    }

    setError('');
    setErrorCode(null);
    setResendMessage(null);
    setIsSubmitting(true);
    let succeeded = false;

    try {
      const res = await fetch('/api/auth/sign-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: trimmed, password }),
      });
      const body = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 401) {
          const locked = registerFailure();
          setError(locked ? '' : body.error ?? 'Incorrect email/phone or password.');
          setPassword('');
          passwordRef.current?.focus();
        } else {
          setErrorCode(typeof body.code === 'string' ? body.code : null);
          setError(body.error ?? 'Something went wrong. Please try again.');
          if (body.code !== 'email_not_confirmed') {
            setPassword('');
            passwordRef.current?.focus();
          }
        }
        return;
      }

      if (remember) localStorage.setItem(IDENTIFIER_STORAGE_KEY, trimmed);
      else localStorage.removeItem(IDENTIFIER_STORAGE_KEY);

      reset();
      succeeded = true;
      onSignedIn(body.profile as StaffProfile);
    } catch {
      setError("Can't reach the server. Check your connection and try again.");
    } finally {
      if (!succeeded) setIsSubmitting(false);
    }
  };

  const handleResendConfirmation = async () => {
    const trimmed = identifier.trim();
    if (!trimmed || isResending) return;
    setIsResending(true);
    setResendMessage(null);
    try {
      const res = await fetch('/api/auth/resend-confirmation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: trimmed }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setResendMessage({
          tone: 'err',
          text: body.error ?? 'Could not resend confirmation email. Try again shortly.',
        });
      } else {
        setResendMessage({
          tone: 'ok',
          text: 'Confirmation email resent. Check your inbox and spam folder.',
        });
      }
    } catch {
      setResendMessage({
        tone: 'err',
        text: "Can't reach the server. Check your connection and try again.",
      });
    } finally {
      setIsResending(false);
    }
  };

  const isUnconfirmedEmail = !isLocked && errorCode === 'email_not_confirmed';

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Sign in</h1>
        <p className="mt-1 text-sm text-slate-600">
          Enter your work email or Kenyan phone number.
        </p>
      </div>

      {bannerMessage && (
        <div
          id="login-error"
          role="alert"
          className={`flex items-start gap-2.5 rounded-lg border p-3.5 text-sm ${
            isUnconfirmedEmail
              ? 'border-amber-200 bg-amber-50 text-amber-950'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          {isUnconfirmedEmail ? (
            <MailWarning className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
          )}
          <div className="space-y-2">
            <p>{bannerMessage}</p>
            {isUnconfirmedEmail && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={handleResendConfirmation}
                  disabled={isResending}
                  className="inline-flex items-center text-xs font-semibold text-amber-900 underline underline-offset-2 hover:text-amber-950 disabled:opacity-60"
                >
                  {isResending ? 'Sending confirmation email…' : 'Resend confirmation email'}
                </button>
                {resendMessage && (
                  <p
                    role="status"
                    className={`text-xs font-medium ${
                      resendMessage.tone === 'ok' ? 'text-emerald-800' : 'text-red-800'
                    }`}
                  >
                    {resendMessage.text}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          ref={identifierRef}
          label="Work email or phone"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          placeholder="Email or 0712 345 678"
          helperText={
            looksLikePhone
              ? "We'll sign you in with the account linked to this number."
              : undefined
          }
          leftIcon={
            looksLikePhone ? (
              <Phone className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Mail className="h-4 w-4" aria-hidden="true" />
            )
          }
          aria-describedby={bannerMessage ? 'login-error' : undefined}
        />

        <div>
          <Input
            ref={passwordRef}
            id="password"
            label="Password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyUp={(e) => setCapsLock(e.getModifierState('CapsLock'))}
            onBlur={() => setCapsLock(false)}
            leftIcon={<Lock className="h-4 w-4" aria-hidden="true" />}
            aria-describedby={bannerMessage ? 'login-error' : undefined}
            labelAction={
              <button
                type="button"
                onClick={() => onForgot(identifier)}
                className="-my-2 inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap rounded px-1 text-sm font-semibold text-brand-700 hover:text-brand-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 sm:my-0 sm:min-h-0"
              >
                Forgot password?
              </button>
            }
            rightElement={
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                aria-controls="password"
                className="grid h-11 w-11 place-items-center rounded-md text-slate-500 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 sm:h-10 sm:w-10"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            }
          />
          {capsLock && (
            <p role="status" className="mt-1.5 text-xs font-medium text-amber-800">
              Caps Lock is on
            </p>
          )}
        </div>

        <label className="inline-flex min-h-[44px] cursor-pointer select-none items-center gap-2.5 text-sm text-slate-700 sm:min-h-[32px]">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 accent-brand-700 focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-1"
          />
          Remember me on this device
        </label>

        <Button
          type="submit"
          isLoading={isSubmitting}
          disabled={isLocked}
          size="lg"
          className="w-full"
        >
          {isLocked ? (
            `Try again in ${remaining}s`
          ) : (
            <>
              Sign in <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </>
          )}
        </Button>
      </form>
    </div>
  );
}
