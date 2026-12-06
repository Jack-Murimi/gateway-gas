import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { normalizeKenyanPhone } from '@/lib/formatters';

const PHONE_LIKE = /^\+?[0-9\s-]{9,15}$/;

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const identifier = typeof body?.identifier === 'string' ? body.identifier.trim() : '';

  if (!identifier || identifier.length > 254) {
    return NextResponse.json(
      { error: 'Please provide your work email or phone number.' },
      { status: 400 }
    );
  }

  let email = identifier.toLowerCase();

  if (PHONE_LIKE.test(identifier)) {
    const admin = createAdminClient();
    const { data } = await admin
      .from('profiles')
      .select('email')
      .eq('phone', normalizeKenyanPhone(identifier))
      .maybeSingle();

    // Don't reveal whether a phone number exists.
    if (!data?.email) {
      return NextResponse.json({ ok: true });
    }
    email = data.email.toLowerCase();
  }

  const origin = new URL(req.url).origin;
  const emailRedirectTo = `${origin}/auth/callback?next=${encodeURIComponent('/login?confirmed=1')}`;

  const supabase = await createClient();
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo },
  });

  if (error) {
    if (error.status === 429) {
      return NextResponse.json(
        { error: 'Please wait a moment before requesting another confirmation email.' },
        { status: 429 }
      );
    }
    if (error.status && error.status >= 500) {
      return NextResponse.json(
        { error: 'Email service is temporarily unavailable. Try again shortly.' },
        { status: 502 }
      );
    }
  }

  return NextResponse.json({ ok: true });
}
