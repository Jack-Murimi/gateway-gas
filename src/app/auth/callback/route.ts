import { createServerClient } from '@supabase/ssr';
import type { EmailOtpType } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';

const ALLOWED_OTP_TYPES = new Set<EmailOtpType>(['recovery', 'signup', 'email', 'magiclink']);

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const tokenHash = requestUrl.searchParams.get('token_hash');
  const rawType = requestUrl.searchParams.get('type');
  const otpType = rawType && ALLOWED_OTP_TYPES.has(rawType as EmailOtpType)
    ? (rawType as EmailOtpType)
    : null;
  const requestedNext = requestUrl.searchParams.get('next');
  const isRecovery = otpType === 'recovery' || Boolean(requestedNext?.startsWith('/reset-password'));
  const defaultNext = isRecovery ? '/reset-password' : '/login?confirmed=1';
  const nextPath =
    requestedNext && requestedNext.startsWith('/') && !requestedNext.startsWith('//')
      ? requestedNext
      : defaultNext;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const redirectWithError = (message: string) => {
    const errorUrl = new URL('/login', request.url);
    errorUrl.searchParams.set('error', message);
    return NextResponse.redirect(errorUrl);
  };

  if (!supabaseUrl || !supabaseKey) {
    return redirectWithError('Authentication is not configured. Please contact the administrator.');
  }

  if (!code && !(tokenHash && otpType)) {
    return redirectWithError(
      isRecovery
        ? 'The password reset link is invalid or incomplete. Request a fresh link.'
        : 'The email confirmation link is invalid or incomplete. Try signing in to request a new link.'
    );
  }

  const response = NextResponse.redirect(new URL(nextPath, request.url));
  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options?: any }[]) {
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  const { error } = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : await supabase.auth.verifyOtp({ token_hash: tokenHash!, type: otpType! });

  if (error) {
    return redirectWithError(
      isRecovery
        ? 'That password reset link is invalid or has expired. Request a fresh one.'
        : 'That confirmation link is invalid or has expired. Try signing in to resend a new confirmation email.'
    );
  }

  return response;
}
