import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 lg:bottom-5 left-5 z-50 flex items-center gap-2.5 px-3.5 py-2.5 rounded-[var(--radius-control)] bg-[var(--mg-warning-soft)] border border-[var(--mg-warning-border)] text-[var(--mg-warning)] text-[13px] font-semibold"
      style={{ boxShadow: 'var(--mg-shadow-popover)' }}
    >
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>Mode hors ligne · données locales actives</span>
    </div>
  );
}
