'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, RefreshCw, ShieldCheck, X } from 'lucide-react';
import type { Branch, MpesaTransaction, PaymentMethod } from '@/types';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { formatKES } from '@/lib/formatters';
import { rankMpesaCandidates } from '@/lib/mpesa';
import { useToast } from '@/components/ui/toast';
import { PAYMENT_METHODS, fieldClass, labelClass } from './pos-ui';
import { useModalDialog } from './use-modal-dialog';

export interface SettleOrderTarget {
  id: string;
  order_number: string;
  receipt_number?: string | null;
  customer_name: string;
  total_kes: number;
  branch_id: string;
}

interface RawMpesaRow extends Omit<MpesaTransaction, 'trans_amount'> {
  trans_amount: number | string | null;
}

interface Props {
  order: SettleOrderTarget | null;
  branches: Branch[];
  onClose: () => void;
  onSettled: () => Promise<void>;
}

export function PosSettleSheet({ order, branches, onClose, onSettled }: Props) {
  const { showError, showSuccess } = useToast();
  const [method, setMethod] = useState<PaymentMethod>('mpesa');
  const [reference, setReference] = useState('');
  const [mpesaId, setMpesaId] = useState<string | null>(null);
  const [unmatchedMpesa, setUnmatchedMpesa] = useState<MpesaTransaction[]>([]);
  const [loadingMpesa, setLoadingMpesa] = useState(false);
  const [mpesaError, setMpesaError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  useModalDialog(Boolean(order), onClose, sheetRef);

  useEffect(() => {
    if (!order) return;
    setMethod('mpesa');
    setReference('');
    setMpesaId(null);
    setMpesaError('');
  }, [order]);

  const loadUnmatchedMpesa = useCallback(async () => {
    setLoadingMpesa(true);
    setMpesaError('');
    const supabase = createClient();
    const { data, error } = await supabase
      .from('mpesa_transactions')
      .select(
        'id, trans_id, trans_time, trans_amount, business_short_code, bill_ref_number, msisdn, payer_name, branch_id, status, created_at',
      )
      .eq('status', 'unmatched')
      .order('trans_time', { ascending: false })
      .limit(25);
    if (error) {
      setMpesaError(error.message || 'Could not load incoming M-Pesa Till payments.');
    } else if (data) {
      const rows = data as unknown as RawMpesaRow[];
      setUnmatchedMpesa(rows.map((r) => ({ ...r, trans_amount: Number(r.trans_amount || 0) })));
    }
    setLoadingMpesa(false);
  }, []);

  useEffect(() => {
    if (order && method === 'mpesa') {
      void loadUnmatchedMpesa();
    }
  }, [order, method, loadUnmatchedMpesa]);

  const mpesaCandidates = useMemo(
    () =>
      order
        ? rankMpesaCandidates(
            unmatchedMpesa,
            Number(order.total_kes || 0),
            order.branch_id,
            branches.find((b) => b.id === order.branch_id)?.mpesa_shortcode,
          )
        : [],
    [order, unmatchedMpesa, branches],
  );

  if (!order) return null;

  const handleConfirm = async () => {
    setSubmitting(true);
    const normalizedRef = reference.trim().toUpperCase();
    const supabase = createClient();
    const { error } = mpesaId
      ? await supabase.rpc('settle_customer_order', {
          p_order_id: order.id,
          p_payment_method: method,
          p_payment_reference: normalizedRef || null,
          p_mpesa_transaction_id: mpesaId,
        })
      : await supabase.rpc('settle_customer_order', {
          p_order_id: order.id,
          p_payment_method: method,
          p_payment_reference: normalizedRef || null,
        });
    setSubmitting(false);
    if (error) {
      showError(error.message);
      return;
    }
    showSuccess('Payment recorded and receipt marked as paid.');
    onClose();
    await onSettled();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pos-settle-title"
        tabIndex={-1}
        className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-xl outline-none sm:rounded-2xl sm:p-5"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="pos-settle-title" className="text-lg font-bold text-slate-950">
              Settle unpaid receipt
            </h2>
            <p className="truncate text-xs text-slate-600">
              {order.customer_name} · #{order.receipt_number || order.order_number}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close settlement dialog"
            onClick={onClose}
            disabled={submitting}
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mb-3 flex items-center justify-between rounded-xl bg-slate-950 px-4 py-3 text-white">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-300">Amount due</span>
          <span className="text-xl font-bold tabular-nums">{formatKES(order.total_kes)}</span>
        </div>

        <div className="space-y-3">
          <div>
            <span className={labelClass}>Payment method</span>
            <div role="group" aria-label="Settlement payment method" className="flex flex-wrap gap-1.5">
              {PAYMENT_METHODS.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  aria-pressed={method === m.value}
                  onClick={() => {
                    setMethod(m.value);
                    if (m.value !== 'mpesa') setMpesaId(null);
                  }}
                  className={`min-h-[44px] rounded-lg px-3.5 text-xs font-semibold transition md:min-h-[36px] md:px-3 ${
                    method === m.value
                      ? 'bg-orange-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="pos-settle-ref" className={labelClass}>
              Reference {mpesaId ? '· Verified Till' : '(optional)'}
            </label>
            <input
              id="pos-settle-ref"
              autoCapitalize="characters"
              className={`${fieldClass} uppercase ${mpesaId ? 'border-emerald-500 bg-emerald-50/40 font-mono font-semibold' : ''}`}
              value={reference}
              onChange={(e) => {
                setReference(e.target.value);
                setMpesaId(null);
              }}
              placeholder="M-Pesa / Bank / Cheque ref"
            />
          </div>

          {method === 'mpesa' && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-2.5">
              {(() => {
                const branch = branches.find((b) => b.id === order.branch_id);
                if (!branch?.mpesa_shortcode) return null;
                return (
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-white px-2.5 py-1.5 text-xs">
                    <span className="font-semibold text-emerald-900">
                      M-Pesa Buy Goods Till:{' '}
                      <span className="font-mono font-bold text-emerald-950">{branch.mpesa_shortcode}</span>
                    </span>
                    <span className="text-[11px] font-medium text-slate-600">
                      {branch.mpesa_till_name || 'Gateway Gas Enterprises'}
                    </span>
                  </div>
                );
              })()}
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-950">
                  <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  Incoming M-Pesa Till payments ({mpesaCandidates.length})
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
                  <button
                    type="button"
                    onClick={() => void loadUnmatchedMpesa()}
                    className="shrink-0 font-bold underline"
                  >
                    Retry
                  </button>
                </div>
              ) : mpesaCandidates.length === 0 ? (
                <p className="text-xs text-slate-600">
                  No incoming M-Pesa Till payments available yet. You can type the code above.
                </p>
              ) : (
                <div className="max-h-44 space-y-1.5 overflow-y-auto">
                  {mpesaCandidates.slice(0, 6).map((tx) => {
                    const selected = mpesaId === tx.id;
                    return (
                      <button
                        key={tx.id}
                        type="button"
                        onClick={() => {
                          if (selected) {
                            setMpesaId(null);
                          } else {
                            setMpesaId(tx.id);
                            setReference(tx.trans_id);
                          }
                        }}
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

        <div className="mt-4 flex gap-2">
          <Button type="button" variant="outline" className="flex-1" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="success"
            className="flex-1"
            onClick={() => void handleConfirm()}
            isLoading={submitting}
            disabled={submitting}
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Confirm paid ({formatKES(order.total_kes)})
          </Button>
        </div>
      </div>
    </div>
  );
}
