'use client';

import React, { useState, useEffect } from 'react';
import { WifiOff, Wifi } from 'lucide-react';

export function OfflineBanner() {
  const [isOffline, setIsOffline] = useState(false);
  const [showRestored, setShowRestored] = useState(false);

  useEffect(() => {
    let restoreTimer: ReturnType<typeof setTimeout> | undefined;

    // ponytail: navigator.onLine is sufficient for field 3G/4G disconnects; upgrade to heartbeat ping if captive portals become an issue.
    const handleOnline = () => {
      setIsOffline(false);
      setShowRestored(true);
      if (restoreTimer) clearTimeout(restoreTimer);
      restoreTimer = setTimeout(() => setShowRestored(false), 3000);
    };

    const handleOffline = () => {
      if (restoreTimer) clearTimeout(restoreTimer);
      setIsOffline(true);
      setShowRestored(false);
    };

    if (typeof window !== 'undefined') {
      setIsOffline(!window.navigator.onLine);
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }

    return () => {
      if (restoreTimer) clearTimeout(restoreTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (!isOffline && !showRestored) return null;

  if (showRestored) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="bg-emerald-700 text-white text-xs font-semibold py-2 px-4 text-center flex items-center justify-center gap-2 animate-in slide-in-from-top-1"
      >
        <Wifi className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Connection Restored — Online</span>
      </div>
    );
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="bg-amber-800 text-white text-xs font-semibold py-2 px-4 text-center flex items-center justify-center gap-2 shadow-sm animate-in slide-in-from-top-1"
    >
      <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span>Network Offline — Live POS sales require an internet connection to save.</span>
    </div>
  );
}
