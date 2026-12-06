'use client';

import { useEffect } from 'react';

/**
 * Safety net for password-reset emails. If Supabase can't use our redirect URL
 * (e.g. it's missing from the project's Redirect URLs allow-list) it sends the
 * user to the Site URL instead, with the recovery tokens in the hash. Without
 * this the user just sees the sign-in screen; forward them to /reset-password.
 */
export function RecoveryLinkRedirect() {
  useEffect(() => {
    if (window.location.pathname === '/reset-password') return;
    const hash = window.location.hash;
    const query = window.location.search;
    if (/[#&]type=recovery/.test(hash)) {
      window.location.replace(`/reset-password${hash}`);
    } else if (/[?&]type=recovery/.test(query) && /[?&]token_hash=/.test(query)) {
      window.location.replace(`/reset-password${query}`);
    }
  }, []);

  return null;
}
