'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Plus, RefreshCw, ShieldCheck, Trash2, X } from 'lucide-react';
import type { MpesaTransaction, PaymentMethod, PaymentStatus } from '@/types';
import { Button } from '@/components/ui/button';
import { formatKES } from '@/lib/formatters';
import { rankMpesaCandidates } from '@/lib/mpesa';
import { createClient } from '@/lib/supabase/client';
import { PAYMENT_METHODS, fieldClass, labelClass } from './pos-ui';
import { useModalDialog } from './use-modal-dialog';

interface PayLine {
  id: string;
  method: PaymentMethod;
  amount: string;
  reference: string;
  mpesaTransactionId?: string | null;
}

interface RawMpesaRow extends Omit<MpesaTransaction, 'trans_amount'> {
  trans_amount: number | string | null;
}

export interface PosPayment {
  method: PaymentMethod;
  status: PaymentStatus;
  reference?: string;
  mpesaTransactionId?: string | null;
  paidKes: number;
  changeKes: number;
}

const refLabel: Record<PaymentMethod, string> = {
  cash: 'Reference',
  mpesa: 'M-Pesa code',
  bank_transfer: 'Bank ref',
  pdq: 'Card ref',
  cheque: 'Cheque no.',
};
const QUICK_CASH_NOTES = [1000, 2000, 5000];
const uid = () => `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

interface Props {
  total: number;
  branchId?: string;
  branchShortcode?: string | null;
  branchTillName?: string | null;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (payment: PosPayment) => void;
}

export function PosPaymentModal({
  total,
  branchId,
  branchShortcode,
  branchTillName,
  isSubmitting,
  onClose,
  onConfirm,
}: Props) {
  const [lines, setLines] = useState<PayLine[]>([
    { id: uid(), method: 'cash', amount: String(total), reference: '', mpesaTransactionId: null },
  ]);
  const [error, setError] = useState('');
  const [unmatchedMpesa, setUnmatchedMpesa] = useState<MpesaTransaction[]>([]);
  const [loadingMpesa, setLoadingMpesa] = useState(false);
  const [mpesaError, setMpesaError] = useState('');
  const modalRef = useRef<HTMLDivElement>(null);

  useModalDialog(true, onClose, modalRef);

  const hasMpesaLine = lines.some((l) => l.method === 'mpesa');

  const loadUnmatchedMpesa = useCallback(async () => {
    setLoadingMpesa(true);
    setMpesaError('');
    const supabase = createClient();
    const { data, error: fetchErr } = await supabase
      .from('mpesa_transactions')
      .select(
        'id, trans_id, trans_time, trans_amount, business_short_code, bill_ref_number, msisdn, payer_name, branch_id, status, created_at',
      )
      .eq('status', 'unmatched')
      .order('trans_time', { ascending: false })
      .limit(25);
    if (fetchErr) {
      setMpesaError(fetchErr.message || 'Could not load incoming M-Pesa Till payments.');
    } else if (data) {
      const rows = data as unknown as RawMpesaRow[];
      setUnmatchedMpesa(rows.map((r) => ({ ...r, trans_amount: Number(r.trans_amount || 0) })));
    }
    setLoadingMpesa(false);
  }, []);

  useEffect(() => {
    if (hasMpesaLine) {
      void loadUnmatchedMpesa();
    }
  }, [hasMpesaLine, loadUnmatchedMpesa]);

  const patch = (id: string, change: Partial<PayLine>) => {
    setError('');
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...change } : l)));
  };

  const paid = lines.reduce((sum, l) => sum + (Number(l.amount) || 0), 0);
  const remaining = Math.max(0, total - paid);
  const change = Math.max(0, paid - total);
  const isPartial = paid > 0 && paid < total;

  const addLine = () =>
    setLines((prev) => [
      ...prev,
      { id: uid(), method: 'mpesa', amount: String(remaining || ''), reference: '', mpesaTransactionId: null },
    ]);

  const claimedMpesaIds = useMemo(
    () => new Set(lines.map((l) => l.mpesaTransactionId).filter(Boolean) as string[]),
    [lines],
  );

  const confirm = () => {
    const rows = lines.map((l) => ({
      ...l,
      amountNum: Number(l.amount) || 0,
      reference: l.reference.trim().toUpperCase(),
    }));
    if (rows.some((l) => l.amountNum <= 0)) {
      setError('Each payment amount must be greater than 0.');
      return;
    }
    const primary = [...rows].sort((a, b) => b.amountNum - a.amountNum)[0];
    const matchedTx = rows.find((l) => l.method === 'mpesa' && l.mpesaTransactionId)?.mpesaTransactionId ?? null;
    const breakdown = rows
      .map((l) => `${l.method.toUpperCase()}:${l.amountNum}${l.reference ? `(${l.reference})` : ''}`)
      .join(' | ');
    const reference =
      rows.length === 1
        ? paid >= total
          ? primary.reference || undefined
          : `PARTIAL ${primary.method.toUpperCase()}:${primary.amountNum}${primary.reference ? `(${primary.reference})` : ''} | BAL:${remaining}`
        : breakdown;

    onConfirm({
      method: primary.method,
      status: paid >= total ? 'paid' : 'pending',
      reference,
      mpesaTransactionId: matchedTx,
      paidKes: paid,
      changeKes: change,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pos-payment-title"
        tabIndex={-1}
        className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-xl outline-none sm:rounded-2xl sm:p-5"
      >
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h2 id="pos-payment-title" className="text-lg font-bold text-slate-950">
              Record payment
            </h2>
            <p className="text-xs text-slate-600">Split across methods if needed.</p>
          </div>
          <button
            type="button"
            aria-label="Close payment modal"
            onClick={onClose}
            disabled={isSubmitting}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-slate-950 px-4 py-3 text-white">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-300">Amount due</p>
            <p className="text-2xl font-bold tabular-nums">{formatKES(total)}</p>
          </div>
          <div className="text-right text-xs">
            <p>
              Paid <strong className="tabular-nums">{formatKES(paid)}</strong>
            </p>
            {change > 0 ? (
              <p className="text-sky-300">
                Change <strong className="tabular-nums">{formatKES(change)}</strong>
              </p>
            ) : (
              <p className={remaining > 0 ? 'text-amber-300' : 'text-emerald-300'}>
                Balance <strong className="tabular-nums">{formatKES(remaining)}</strong>
              </p>
            )}
          </div>
        </div>

        {error && (
          <p role="alert" className="mb-2 flex items-center gap-2 text-xs font-medium text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {error}
          </p>
        )}

        <div className="space-y-2.5">
          {lines.map((line) => {
            const lineAmount = Number(line.amount) || total;
            const otherLinesPaid = lines
              .filter((l) => l.id !== line.id)
              .reduce((sum, l) => sum + (Number(l.amount) || 0), 0);
            const exactForLine = Math.max(0, total - otherLinesPaid);
            const candidates =
              line.method === 'mpesa'
                ? rankMpesaCandidates(unmatchedMpesa, lineAmount, branchId, branchShortcode).filter(
                    (tx) => !claimedMpesaIds.has(tx.id) || tx.id === line.mpesaTransactionId,
                  )
                : [];

            return (
              <div key={line.id} className="rounded-xl border border-slate-200 p-3">
                <div role="group" aria-label="Payment method" className="mb-2.5 flex flex-wrap gap-1.5">
                  {PAYMENT_METHODS.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      aria-pressed={line.method === m.value}
                      onClick={() =>
                        patch(line.id, {
                          method: m.value,
                          mpesaTransactionId: m.value === 'mpesa' ? line.mpesaTransactionId : null,
                        })
                      }
                      className={`min-h-[44px] rounded-lg px-3.5 text-xs font-semibold transition md:min-h-[36px] md:px-3 ${
                        line.method === m.value
                          ? 'bg-orange-700 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {line.method === 'cash' && (
                  <div className="mb-2.5 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => patch(line.id, { amount: String(exactForLine) })}
                      className="min-h-[40px] rounded-md border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100 md:min-h-[32px]"
                    >
                      Exact ({formatKES(exactForLine)})
                    </button>
                    {QUICK_CASH_NOTES.map((note) => (
                      <button
                        key={note}
                        type="button"
                        onClick={() => patch(line.id, { amount: String(note) })}
                        className="min-h-[40px] rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold tabular-nums text-slate-800 hover:bg-slate-50 md:min-h-[32px]"
                      >
                        {note.toLocaleString('en-KE')}
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <div>
                    <label htmlFor={`pay-amount-${line.id}`} className={labelClass}>
                      Amount
                    </label>
                    <input
                      id={`pay-amount-${line.id}`}
                      className={`${fieldClass} font-semibold tabular-nums`}
                      type="number"
                      min="0"
                      step="1"
                      inputMode="decimal"
                      value={line.amount}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => patch(line.id, { amount: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor={`pay-ref-${line.id}`} className={labelClass}>
                      <span className="flex items-center justify-between gap-1">
                        <span>{refLabel[line.method]}</span>
                        {line.mpesaTransactionId && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-emerald-700">
                            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Verified
                          </span>
                        )}
                      </span>
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id={`pay-ref-${line.id}`}
                        autoCapitalize="characters"
                        className={`${fieldClass} uppercase ${
                          line.mpesaTransactionId ? 'border-emerald-500 bg-emerald-50/40 font-mono font-semibold' : ''
                        }`}
                        value={line.reference}
                        onChange={(e) =>
                          patch(line.id, {
                            reference: e.target.value,
                            mpesaTransactionId: null,
                          })
                        }
                        placeholder={line.method === 'cash' ? 'Optional note' : 'M-Pesa / tracking ref (optional)'}
                      />
                      {lines.length > 1 && (
                        <button
                          type="button"
                          aria-label="Remove payment line"
                          onClick={() => setLines((prev) => prev.filter((l) => l.id !== line.id))}
                          className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-red-50 hover:text-red-700 sm:hidden"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Remove payment line"
                    disabled={lines.length === 1}
                    onClick={() => setLines((prev) => prev.filter((l) => l.id !== line.id))}
                    className="hidden h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30 sm:flex"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                {/* Verified M-Pesa Till Receipts Picker */}
                {line.method === 'mpesa' && (
                  <div className="mt-2.5 rounded-lg border border-emerald-200 bg-emerald-50/40 p-2.5">
                    {branchShortcode && (
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-white px-2.5 py-1.5 text-xs">
                        <span className="font-semibold text-emerald-900">
                          M-Pesa Buy Goods Till:{' '}
                          <span className="font-mono font-bold text-emerald-950">{branchShortcode}</span>
                        </span>
                        <span className="text-[11px] font-medium text-slate-600">
                          {branchTillName || 'Gateway Gas Enterprises'}
                        </span>
                      </div>
                    )}
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-950">
                        <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                        Incoming M-Pesa Till payments ({candidates.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => void loadUnmatchedMpesa()}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-emerald-300 bg-white px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${loadingMpesa ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden="true" />
                        Refresh
                      </button>
                    </div>
                    {mpesaError ? (
                      <div role="alert" className="flex items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                        <span className="flex items-center gap-1.5">
                          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          {mpesaError}
                        </span>
                        <button type="button" onClick={() => void loadUnmatchedMpesa()} className="shrink-0 font-bold underline">
                          Retry
                        </button>
                      </div>
                    ) : candidates.length === 0 ? (
                      <p className="text-xs text-slate-600">
                        No incoming M-Pesa Till payments yet. You can type the M-Pesa code manually above.
                      </p>
                    ) : (
                      <div className="max-h-40 space-y-1.5 overflow-y-auto">
                        {candidates.slice(0, 6).map((tx) => {
                          const selected = line.mpesaTransactionId === tx.id;
                          return (
                            <button
                              key={tx.id}
                              type="button"
                              onClick={() =>
                                patch(
                                  line.id,
                                  selected
                                    ? { mpesaTransactionId: null }
                                    : {
                                        mpesaTransactionId: tx.id,
                                        reference: tx.trans_id,
                                        amount: String(tx.trans_amount),
                                      },
                                )
                              }
                              className={`flex min-h-[48px] w-full items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition ${
                                selected
                                  ? 'border-emerald-700 bg-emerald-100 ring-1 ring-emerald-600'
                                  : tx.exactAmount
                                    ? 'border-emerald-300 bg-white hover:bg-emerald-50'
                                    : 'border-slate-200 bg-white hover:bg-slate-50'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  {selected && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />}
                                  <span className="font-mono font-bold text-slate-950">{tx.trans_id}</span>
                                  {tx.exactAmount && (
                                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
                                      Exact match
                                    </span>
                                  )}
                                </div>
                                <p className="truncate text-[11px] text-slate-600">
                                  {tx.payer_name || tx.msisdn || 'Customer'} · Till {tx.business_short_code} ·{' '}
                                  {new Date(tx.trans_time).toLocaleTimeString('en-KE', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </p>
                              </div>
                              <span className="shrink-0 font-bold tabular-nums text-emerald-800">
                                {formatKES(tx.trans_amount)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="outline" size="md" onClick={addLine}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add split payment
          </Button>
          <span className={`text-xs font-medium ${isPartial ? 'text-amber-800' : 'text-slate-600'}`}>
            {isPartial
              ? `Partial payment: ${formatKES(remaining)} will remain unpaid.`
              : remaining > 0
                ? 'Enter payment amount above.'
                : 'Fully covered.'}
          </span>
        </div>

        {isPartial && (
          <div role="status" className="mt-2.5 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <span>
              Saving now records {formatKES(paid)} collected and leaves {formatKES(remaining)} as an unpaid balance.
            </span>
          </div>
        )}

        <div className="mt-4 flex gap-2">
          <Button variant="outline" className="flex-1" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            variant={isPartial ? 'secondary' : 'primary'}
            className="flex-1"
            onClick={confirm}
            isLoading={isSubmitting}
            disabled={isSubmitting || paid <= 0}
          >
            {isPartial ? `Save Unpaid (Bal. ${formatKES(remaining)})` : 'Save sale'}
          </Button>
        </div>
      </div>
    </div>
  );
}
