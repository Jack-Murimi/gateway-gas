'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Ban, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatKES } from '@/lib/formatters';
import { fieldClass, labelClass } from './pos-ui';
import { useModalDialog } from './use-modal-dialog';

export interface VoidOrderTarget {
  id: string;
  order_number: string;
  receipt_number?: string | null;
  customer_name: string;
  total_kes: number;
}

interface Props {
  order: VoidOrderTarget | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: (orderId: string, reason: string) => Promise<void>;
}

export function PosVoidSheet({ order, busy, onClose, onConfirm }: Props) {
  const [reason, setReason] = useState('');
  const sheetRef = useRef<HTMLDivElement>(null);

  useModalDialog(Boolean(order), onClose, sheetRef);

  useEffect(() => {
    if (order) setReason('');
  }, [order]);

  if (!order) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onConfirm(order.id, reason.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <form
        ref={sheetRef as unknown as React.RefObject<HTMLFormElement>}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pos-void-title"
        tabIndex={-1}
        onSubmit={(e) => void submit(e)}
        className="w-full max-w-md rounded-t-2xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-xl outline-none sm:rounded-2xl sm:p-5"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="pos-void-title" className="text-lg font-bold text-slate-950">
              Void sale #{order.receipt_number || order.order_number}
            </h2>
            <p className="truncate text-xs text-slate-600">
              {order.customer_name} · {formatKES(order.total_kes)}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close void dialog"
            onClick={onClose}
            disabled={busy}
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-950">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <span>Cancelling this sale will reverse revenue and restore cylinder stock to the branch.</span>
        </div>

        <div>
          <label htmlFor="pos-void-reason" className={labelClass}>
            Reason (optional)
          </label>
          <input
            id="pos-void-reason"
            className={fieldClass}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Wrong cylinder brand, duplicate entry"
          />
        </div>

        <div className="mt-4 flex gap-2">
          <Button type="button" variant="outline" className="flex-1" onClick={onClose} disabled={busy}>
            Keep sale
          </Button>
          <Button type="submit" variant="destructive" className="flex-1" isLoading={busy} disabled={busy}>
            <Ban className="h-4 w-4" aria-hidden="true" />
            Cancel sale
          </Button>
        </div>
      </form>
    </div>
  );
}
