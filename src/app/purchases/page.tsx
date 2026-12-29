'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft, ArrowUpRight, Building2, CalendarDays, Check, ChevronDown,
  CircleDollarSign, Clock, FileText, Plus, Search, Truck, Wallet, X,
} from 'lucide-react';
import { useStore } from '@/context/store-context';
import { useToast } from '@/components/ui/toast';
import { formatKES, hasEmptyState } from '@/lib/formatters';
import { formatCutoffLabel, isDateBeforeStockCutoff } from '@/lib/stock-cutoff';
import type { Product } from '@/types';
import { createClient } from '@/lib/supabase/client';
import { Skeleton } from '@/components/ui/skeleton';
import { applyInvoiceLinePatch, computeLinePostedTotal, formatCostDecimal } from '@/lib/purchase-line';
import { PurchaseInvoiceItems, type InvoiceLineDraft } from './purchase-invoice-items';

type Tab = 'overview' | 'suppliers' | 'invoices' | 'new-invoice' | 'payments' | 'adjustments';
type Supplier = {
  id: string; supplier_code: string; name: string; contact_person: string | null;
  phone: string | null; email: string | null; kra_pin: string | null; address: string | null;
  opening_balance_kes: number; opening_balance_date: string | null; notes: string | null; is_active: boolean;
};
type InvoiceItem = {
  id: string; product_id: string | null; description: string; quantity: number;
  unit_cost_kes: number; line_total_kes: number; track_stock: boolean;
};
type Invoice = {
  id: string; supplier_id: string; branch_id: string; invoice_number: string;
  invoice_date: string; due_date: string | null; subtotal_kes: number; tax_kes: number;
  total_kes: number; status: string; notes: string | null; posted_at: string;
  supplier?: { name: string; supplier_code: string } | null;
  branch?: { name: string } | null; items?: InvoiceItem[];
};
type Allocation = { id: string; invoice_id: string | null; amount_kes: number; invoice?: { invoice_number: string } | null };
type SupplierPayment = {
  id: string; supplier_id: string; payment_date: string; amount_kes: number;
  payment_method: string; reference: string | null; notes: string | null;
  supplier?: { name: string } | null; allocations?: Allocation[]; reversal?: PaymentReversal | null;
};
type SupplierCreditNote = { id: string; supplier_id: string; invoice_id: string; credit_note_number: string; credit_note_date: string; amount_kes: number; reason: string; supplier?: { name: string } | null; invoice?: { invoice_number: string } | null };
type PaymentReversal = { id: string; supplier_id: string; payment_id: string; reversal_date: string; reason: string };
type PaymentAllocationDraft = { key: string; invoice_id: string; amount_kes: string };

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' });
const newKey = () => Math.random().toString(36).slice(2, 10);
const emptyLine = (): InvoiceLineDraft => ({ key: newKey(), product_id: '', description: '', quantity: '1', unit_cost_kes: '', line_total_kes: '', cost_mode: 'unit', track_stock: false, stock_mode: 'none' });
const emptyAllocation = (): PaymentAllocationDraft => ({ key: newKey(), invoice_id: '', amount_kes: '' });
const canUse = (role?: string) => role === 'admin' || role === 'director' || role === 'operator';

function Field({ label, children, className = '' }: { label: string; children: React.ReactNode; className?: string }) {
  return <label className={`block min-w-0 ${className}`}><span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</span>{children}</label>;
}
const inputBaseClass = 'h-8 w-full rounded border border-slate-300 bg-white text-[13px] text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/30 disabled:bg-slate-100';
const inputClass = `${inputBaseClass} px-2`;
const textareaClass = 'w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-[13px] text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-orange-500 focus:ring-1 focus:ring-orange-500/30 disabled:bg-slate-100';
const buttonClass = 'inline-flex h-8 items-center justify-center gap-1.5 rounded bg-orange-600 px-3 text-xs font-semibold text-white transition hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50';
const secondaryClass = 'inline-flex h-8 items-center justify-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50';

function money(value: number | string | null | undefined) {
  return formatKES(Number(value || 0));
}
function dateLabel(value?: string | null) {
  if (!value) return '—';
  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString('en-KE', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function PurchasesPage() {
  const { currentUser, branches, products, inventory, refreshLiveData } = useStore();
  const { showError, showSuccess } = useToast();
  const [tab, setTab] = useState<Tab>('overview');
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<SupplierPayment[]>([]);
  const [creditNotes, setCreditNotes] = useState<SupplierCreditNote[]>([]);
  const [reversalTarget, setReversalTarget] = useState<SupplierPayment | null>(null);
  const [reversalForm, setReversalForm] = useState({ reversal_date: today(), reason: '' });
  const [creditForm, setCreditForm] = useState({ invoice_id: '', credit_note_number: '', credit_note_date: today(), amount_kes: '', reason: '' });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [supplierSearch, setSupplierSearch] = useState('');
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [overviewDay, setOverviewDay] = useState('');
  const [invoiceDay, setInvoiceDay] = useState('');
  const [invoiceSupplierFilter, setInvoiceSupplierFilter] = useState('all');
  const [paymentDay, setPaymentDay] = useState('');
  const [editingSupplier, setEditingSupplier] = useState<string | null>(null);
  const [supplierForm, setSupplierForm] = useState({
    supplier_code: '', name: '', contact_person: '', phone: '', email: '',
    kra_pin: '', address: '', opening_balance_kes: '0', opening_balance_date: today(), notes: '',
  });
  const [invoiceForm, setInvoiceForm] = useState({
    supplier_id: '', branch_id: '', invoice_number: '', invoice_date: today(),
    due_date: '', tax_kes: '0', notes: '',
  });
  const [lines, setLines] = useState<InvoiceLineDraft[]>([]);
  const [productCosts, setProductCosts] = useState<Map<string, number>>(new Map());
  const [paymentForm, setPaymentForm] = useState({
    supplier_id: '', payment_date: today(), payment_method: 'mpesa',
    reference: '', notes: '',
  });
  const [allocations, setAllocations] = useState<PaymentAllocationDraft[]>([emptyAllocation()]);

  const loadData = useCallback(async () => {
    if (!currentUser || !canUse(currentUser.role)) return;
    setLoading(true);
    setLoadError(null);
    const errors: string[] = [];
    const supabase = createClient();
    const [s, i, p, c, pc] = await Promise.all([
      supabase.from('suppliers').select('*').order('name'),
      supabase.from('supplier_invoices')
        .select('*, supplier:suppliers(name,supplier_code), branch:branches(name), items:supplier_invoice_items(*)')
        .order('invoice_date', { ascending: false }).limit(500),
      supabase.from('supplier_payments')
        .select('*, supplier:suppliers(name), allocations:supplier_payment_allocations(*, invoice:supplier_invoices(invoice_number)), reversal:supplier_payment_reversals(*)')
        .order('payment_date', { ascending: false }).limit(500),
      supabase.from('supplier_credit_notes').select('*, supplier:suppliers(name), invoice:supplier_invoices(invoice_number)').order('credit_note_date', { ascending: false }).limit(500),
      supabase.from('product_costs').select('product_id,refill_cost_kes,unit_cost_kes,complete_cost_kes'),
    ]);
    if (s.error) {
      const msg = `Could not load suppliers: ${s.error.message}`;
      errors.push(msg);
      showError(msg);
    } else setSuppliers((s.data || []).map((row: any) => ({ ...row, opening_balance_kes: Number(row.opening_balance_kes || 0) })));
    if (i.error) {
      const msg = `Could not load supplier invoices: ${i.error.message}`;
      errors.push(msg);
      showError(msg);
    } else setInvoices((i.data || []).map((row: any) => {
      const items = (row.items || []).map((line: any) => ({ ...line, quantity: Number(line.quantity), unit_cost_kes: Number(line.unit_cost_kes), line_total_kes: Number(line.line_total_kes) }));
      const itemsSubtotal = items.reduce((sum: number, line: InvoiceItem) => sum + Number(line.line_total_kes || 0), 0);
      const rawSubtotal = Number(row.subtotal_kes || 0);
      const tax = Number(row.tax_kes || 0);
      const subtotal = rawSubtotal === 0 && itemsSubtotal > 0 ? Number(itemsSubtotal.toFixed(2)) : rawSubtotal;
      const rawTotal = Number(row.total_kes || 0);
      const total = rawTotal === 0 && subtotal + tax > 0 ? Number((subtotal + tax).toFixed(2)) : rawTotal;
      return { ...row, invoice_date: String(row.invoice_date || '').slice(0, 10), subtotal_kes: subtotal, tax_kes: tax, total_kes: total, items };
    }));
    if (p.error) {
      const msg = `Could not load supplier payments: ${p.error.message}`;
      errors.push(msg);
      showError(msg);
    } else setPayments((p.data || []).map((row: any) => ({ ...row, payment_date: String(row.payment_date || '').slice(0, 10), reversal: Array.isArray(row.reversal) ? (row.reversal[0] || null) : row.reversal, amount_kes: Number(row.amount_kes), allocations: (row.allocations || []).map((a: any) => ({ ...a, amount_kes: Number(a.amount_kes) })) })));
    if (c.error) {
      const msg = `Could not load supplier credit notes: ${c.error.message}`;
      errors.push(msg);
      showError(msg);
    } else setCreditNotes((c.data || []).map((row: any) => ({ ...row, credit_note_date: String(row.credit_note_date || '').slice(0, 10), amount_kes: Number(row.amount_kes) })));
    if (pc.data) setProductCosts(new Map((pc.data as any[]).map(r => [r.product_id, Number(r.refill_cost_kes ?? r.unit_cost_kes ?? r.complete_cost_kes ?? 0)])));
    setLoadError(errors.length ? errors.join(' ') : null);
    setLoading(false);
  }, [currentUser, showError]);

  useEffect(() => { void loadData(); }, [loadData]);

  useEffect(() => {
    const active = branches.filter(b => b.is_active !== false);
    if (!active.length) return;
    setInvoiceForm(prev => {
      if (prev.branch_id && active.some(b => b.id === prev.branch_id)) return prev;
      const defaultId = active.find(b => b.id === currentUser?.branch_id)?.id || active[0].id;
      return { ...prev, branch_id: defaultId };
    });
  }, [branches, currentUser?.branch_id]);

  const invoicePaid = useMemo(() => {
    const map = new Map<string, number>();
    payments.filter(payment => !payment.reversal).forEach(payment => (payment.allocations || []).forEach(a => {
      if (a.invoice_id) map.set(a.invoice_id, (map.get(a.invoice_id) || 0) + a.amount_kes);
    }));
    return map;
  }, [payments]);
  const invoiceCredited = useMemo(() => {
    const map = new Map<string, number>();
    creditNotes.forEach(note => map.set(note.invoice_id, (map.get(note.invoice_id) || 0) + note.amount_kes));
    return map;
  }, [creditNotes]);
  const openingPaid = useMemo(() => {
    const map = new Map<string, number>();
    payments.filter(payment => !payment.reversal).forEach(payment => (payment.allocations || []).forEach(a => {
      if (!a.invoice_id) map.set(payment.supplier_id, (map.get(payment.supplier_id) || 0) + a.amount_kes);
    }));
    return map;
  }, [payments]);
  const supplierBalances = useMemo(() => {
    const map = new Map<string, number>();
    suppliers.forEach(s => map.set(s.id, Math.max(0, s.opening_balance_kes - (openingPaid.get(s.id) || 0))));
    invoices.filter(i => i.status === 'posted').forEach(i => map.set(i.supplier_id, (map.get(i.supplier_id) || 0) + Math.max(0, i.total_kes - (invoicePaid.get(i.id) || 0) - (invoiceCredited.get(i.id) || 0))));
    return map;
  }, [suppliers, invoices, invoicePaid, openingPaid, invoiceCredited]);
  const totalPayable = Array.from(supplierBalances.values()).reduce((a, b) => a + b, 0);
  const outstandingInvoices = invoices.filter(i => i.status === 'posted' && i.total_kes - (invoicePaid.get(i.id) || 0) - (invoiceCredited.get(i.id) || 0) > 0.009);
  const selectedSupplier = suppliers.find(s => s.id === paymentForm.supplier_id);
  const supplierOpenInvoices = outstandingInvoices.filter(i => i.supplier_id === paymentForm.supplier_id);
  const openingRemaining = selectedSupplier ? Math.max(0, selectedSupplier.opening_balance_kes - (openingPaid.get(selectedSupplier.id) || 0)) : 0;
  const overviewInvoices = overviewDay ? invoices.filter(i => i.invoice_date === overviewDay) : invoices;
  const overviewTotal = overviewInvoices.reduce((sum, i) => sum + i.total_kes, 0);
  const filteredSuppliers = suppliers.filter(s => `${s.name} ${s.supplier_code} ${s.phone || ''} ${s.contact_person || ''}`.toLowerCase().includes(supplierSearch.toLowerCase()));
  const filteredInvoices = invoices.filter(i => {
    const q = invoiceSearch.toLowerCase();
    return !q || `${i.invoice_number} ${i.supplier?.name || ''} ${i.branch?.name || ''}`.toLowerCase().includes(q);
  });
  const visibleInvoices = filteredInvoices.filter(i => (!invoiceDay || i.invoice_date === invoiceDay) && (invoiceSupplierFilter === 'all' || i.supplier_id === invoiceSupplierFilter));
  const visibleInvoicesTotal = visibleInvoices.reduce((sum, i) => sum + i.total_kes, 0);
  const visiblePayments = paymentDay ? payments.filter(p => p.payment_date === paymentDay) : payments;
  const hasInvoiceFilters = Boolean(invoiceDay || invoiceSupplierFilter !== 'all' || invoiceSearch.trim());

  const setSupplierField = (key: string, value: string) => setSupplierForm(prev => ({ ...prev, [key]: value }));
  const startNewSupplier = () => {
    setEditingSupplier(null);
    setSupplierForm({ supplier_code: '', name: '', contact_person: '', phone: '', email: '', kra_pin: '', address: '', opening_balance_kes: '0', opening_balance_date: today(), notes: '' });
    setTab('suppliers');
  };
  const toggleSupplierStatus = async (s: Supplier) => {
    const supabase = createClient();
    const { error } = await supabase.from('suppliers').update({ is_active: !s.is_active, updated_at: new Date().toISOString() }).eq('id', s.id);
    if (error) return showError(error.message);
    showSuccess(s.is_active ? 'Supplier deactivated. Existing balances remain available for payment.' : 'Supplier reactivated.');
    await loadData();
  };
  const editSupplier = (s: Supplier) => {
    setEditingSupplier(s.id);
    setSupplierForm({
      supplier_code: s.supplier_code, name: s.name, contact_person: s.contact_person || '',
      phone: s.phone || '', email: s.email || '', kra_pin: s.kra_pin || '', address: s.address || '',
      opening_balance_kes: String(s.opening_balance_kes), opening_balance_date: s.opening_balance_date || today(), notes: s.notes || '',
    });
  };
  const saveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierForm.name.trim()) return showError('Enter the supplier name.');
    setSaving(true);
    const supabase = createClient();
    const payload = {
      supplier_code: supplierForm.supplier_code.trim() || `SUP-${Date.now().toString().slice(-6)}`,
      name: supplierForm.name.trim(), contact_person: supplierForm.contact_person.trim() || null,
      phone: supplierForm.phone.trim() || null, email: supplierForm.email.trim() || null,
      kra_pin: supplierForm.kra_pin.trim() || null, address: supplierForm.address.trim() || null,
      ...(editingSupplier ? {} : { opening_balance_kes: Number(supplierForm.opening_balance_kes || 0), opening_balance_date: supplierForm.opening_balance_date || null }),
      notes: supplierForm.notes.trim() || null,
      updated_at: new Date().toISOString(),
    };
    const result = editingSupplier
      ? await supabase.from('suppliers').update(payload).eq('id', editingSupplier)
      : await supabase.from('suppliers').insert({ ...payload, created_by: currentUser?.id });
    setSaving(false);
    if (result.error) return showError(result.error.message);
    showSuccess(editingSupplier ? 'Supplier updated.' : 'Supplier added.');
    setEditingSupplier(null);
    setSupplierForm({ supplier_code: '', name: '', contact_person: '', phone: '', email: '', kra_pin: '', address: '', opening_balance_kes: '0', opening_balance_date: today(), notes: '' });
    await loadData();
  };

  const updateLine = (key: string, patch: Partial<InvoiceLineDraft>) => setLines(prev => prev.map(line => line.key === key ? applyInvoiceLinePatch(line, patch) : line));
  const selectedInvoiceBranch = useMemo(
    () => branches.find(b => b.id === invoiceForm.branch_id),
    [branches, invoiceForm.branch_id],
  );
  const isInvoicePreCutoff = isDateBeforeStockCutoff(invoiceForm.invoice_date, selectedInvoiceBranch?.stock_cutoff_at);
  const invoiceSubtotal = lines.reduce((sum, line) => sum + computeLinePostedTotal(line), 0);
  const invoiceTotal = invoiceSubtotal + Math.max(0, Number(invoiceForm.tax_kes || 0));
  const postInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoiceForm.supplier_id || !invoiceForm.branch_id || !invoiceForm.invoice_number.trim()) return showError('Select a supplier and branch, and enter the supplier invoice number.');
    if (!lines.length || lines.some(line => !line.description.trim() || Number(line.quantity) <= 0 || line.unit_cost_kes === '' || Number(line.unit_cost_kes) < 0)) return showError('Complete every invoice line before posting.');

    // Strict client check before hitting DB: cannot refill more empty containers than currently in branch (skipped for pre-cutover historical invoices)
    if (!isInvoicePreCutoff) {
      const refillTotals = new Map<string, number>();
      for (const line of lines) {
        if (line.track_stock && line.stock_mode === 'refill' && line.product_id) {
          refillTotals.set(line.product_id, (refillTotals.get(line.product_id) || 0) + Number(line.quantity));
        }
      }
      for (const [productId, requested] of refillTotals) {
        const inv = inventory.find(r => r.branch_id === invoiceForm.branch_id && r.product_id === productId);
        const avail = inv?.empty_units ?? 0;
        if (requested > avail) {
          const prodName = products.find(p => p.id === productId)?.name || 'Selected product';
          return showError(`Cannot refill ${requested} × ${prodName}: branch only has ${avail} empty containers available.`);
        }
      }
    }

    setSaving(true);
    const supabase = createClient();
    const { data, error } = await supabase.rpc('post_supplier_invoice', {
      p_invoice: {
        supplier_id: invoiceForm.supplier_id, branch_id: invoiceForm.branch_id,
        invoice_number: invoiceForm.invoice_number.trim(), invoice_date: invoiceForm.invoice_date,
        due_date: invoiceForm.due_date || null, tax_kes: Number(invoiceForm.tax_kes || 0), notes: invoiceForm.notes.trim() || null,
      },
      p_items: lines.map(line => ({
        product_id: line.product_id || null, description: line.description.trim(),
        quantity: Number(line.quantity), unit_cost_kes: Number(Number(line.unit_cost_kes).toFixed(2)),
        track_stock: isInvoicePreCutoff ? false : line.track_stock,
        stock_mode: isInvoicePreCutoff ? 'none' : (line.track_stock ? line.stock_mode : 'none'),
      })),
    });
    setSaving(false);
    if (error) return showError(error.message);
    showSuccess('Supplier invoice posted and recorded.');
    setInvoiceForm({ supplier_id: '', branch_id: '', invoice_number: '', invoice_date: today(), due_date: '', tax_kes: '0', notes: '' });
    setLines([]);
    await Promise.all([loadData(), refreshLiveData()]);
    setInvoiceDay('');
    setInvoiceSupplierFilter('all');
    setInvoiceSearch('');
    setTab('invoices');
  };

  const postCreditNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creditForm.invoice_id || !creditForm.credit_note_number.trim() || !creditForm.reason.trim() || Number(creditForm.amount_kes) <= 0) return showError('Complete the invoice, credit note number, amount and reason.');
    const invoice = invoices.find(i => i.id === creditForm.invoice_id);
    const remaining = invoice ? invoice.total_kes - (invoicePaid.get(invoice.id) || 0) - (invoiceCredited.get(invoice.id) || 0) : 0;
    if (Number(creditForm.amount_kes) > remaining + 0.009) return showError('Credit note cannot exceed the unpaid invoice balance.');
    setSaving(true);
    const { error } = await createClient().rpc('post_supplier_credit_note', { p_credit: { invoice_id: creditForm.invoice_id, credit_note_number: creditForm.credit_note_number.trim(), credit_note_date: creditForm.credit_note_date, amount_kes: Number(creditForm.amount_kes), reason: creditForm.reason.trim() } });
    setSaving(false);
    if (error) return showError(error.message);
    showSuccess('Supplier credit note posted.');
    setCreditForm({ invoice_id: '', credit_note_number: '', credit_note_date: today(), amount_kes: '', reason: '' });
    await loadData();
  };

  const reversePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reversalTarget || reversalForm.reason.trim().length < 5) return showError('Enter a clear reason for reversing this payment.');
    setSaving(true);
    const { error } = await createClient().rpc('reverse_supplier_payment', { p_payment_id: reversalTarget.id, p_reversal_date: reversalForm.reversal_date, p_reason: reversalForm.reason.trim() });
    setSaving(false);
    if (error) return showError(error.message);
    showSuccess('Supplier payment reversed. Its allocations no longer reduce supplier balances.');
    setReversalTarget(null);
    setReversalForm({ reversal_date: today(), reason: '' });
    await loadData();
  };

  const paymentTotal = allocations.reduce((sum, a) => sum + Math.max(0, Number(a.amount_kes || 0)), 0);
  const postPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentForm.supplier_id || !allocations.length || allocations.some(a => !a.invoice_id || Number(a.amount_kes) <= 0)) return showError('Select outstanding balances and enter each amount to allocate.');
    if (allocations.some(a => a.invoice_id === 'opening' && !openingRemaining)) return showError('There is no opening balance remaining for this supplier.');
    const seen = new Set<string>();
    for (const allocation of allocations) {
      if (seen.has(allocation.invoice_id)) return showError('Each invoice can only appear once in a payment.');
      seen.add(allocation.invoice_id);
      const balance = allocation.invoice_id === 'opening'
        ? openingRemaining
        : Math.max(0, (supplierOpenInvoices.find(i => i.id === allocation.invoice_id)?.total_kes || 0) - (invoicePaid.get(allocation.invoice_id) || 0) - (invoiceCredited.get(allocation.invoice_id) || 0));
      if (Number(allocation.amount_kes) > balance + 0.009) return showError('An allocation is greater than the selected outstanding balance.');
    }
    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase.rpc('record_supplier_payment', {
      p_payment: {
        supplier_id: paymentForm.supplier_id, payment_date: paymentForm.payment_date,
        amount_kes: Number(paymentTotal.toFixed(2)), payment_method: paymentForm.payment_method,
        reference: paymentForm.reference.trim() || null, notes: paymentForm.notes.trim() || null,
      },
      p_allocations: allocations.map(a => ({ invoice_id: a.invoice_id === 'opening' ? null : a.invoice_id, amount_kes: Number(a.amount_kes) })),
    });
    setSaving(false);
    if (error) return showError(error.message);
    showSuccess('Supplier payment recorded.');
    setPaymentForm({ supplier_id: '', payment_date: today(), payment_method: 'mpesa', reference: '', notes: '' });
    setAllocations([emptyAllocation()]);
    await loadData();
  };

  const addProductLine = (product: Product) => {
    setLines(prev => {
      const existing = prev.find(l => l.product_id === product.id);
      if (existing) return prev.map(l => l.key === existing.key ? applyInvoiceLinePatch(l, { quantity: String((Number(l.quantity) || 0) + 1) }) : l);
      const cost = productCosts.get(product.id);
      const formattedCost = cost ? formatCostDecimal(cost) : '';
      const description = `${product.brand} ${product.size_kg ? `${product.size_kg}kg` : product.name}`;
      const defaultMode = hasEmptyState(product) ? 'refill' : 'complete';
      return [{ key: newKey(), product_id: product.id, description, quantity: '1', unit_cost_kes: formattedCost, line_total_kes: formattedCost, cost_mode: 'unit', track_stock: true, stock_mode: defaultMode }, ...prev];
    });
  };

  if (!currentUser || !canUse(currentUser.role) || currentUser.approval_status !== 'approved') {
    return <main className="mx-auto max-w-xl px-4 py-16 text-center"><h1 className="text-lg font-semibold text-slate-900">Purchases access restricted</h1><p className="mt-2 text-sm text-slate-500">This section is available to approved administrators, directors and operators.</p></main>;
  }

  const allTabs: { id: Tab; label: string; icon: React.ElementType }[] = [
    { id: 'overview', label: 'Overview', icon: CircleDollarSign },
    { id: 'suppliers', label: 'Suppliers', icon: Building2 },
    { id: 'invoices', label: 'Invoices', icon: FileText },
    { id: 'new-invoice', label: 'Post invoice', icon: Plus },
    { id: 'payments', label: 'Pay suppliers', icon: Wallet },
    { id: 'adjustments', label: 'Credit notes', icon: ArrowDownLeft },
  ];
  const tabs = allTabs.filter(item => item.id !== 'adjustments' || currentUser.role === 'admin' || currentUser.role === 'director');

  return (
    <main className="mx-auto max-w-[1440px] space-y-2 px-2 py-2 pb-24 sm:px-4 lg:px-5">
      <header className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-300 bg-white px-2.5 py-1.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-sm font-bold text-slate-950">Purchases</h1>
          <nav aria-label="Purchases navigation" className="flex gap-0.5 overflow-x-auto rounded bg-slate-100 p-0.5">
            {tabs.map(item => <button key={item.id} type="button" onClick={() => setTab(item.id)} className={`h-7 shrink-0 whitespace-nowrap rounded px-2.5 text-xs font-semibold transition ${tab === item.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>{item.label}</button>)}
          </nav>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
          <span>Payable <strong className="tabular-nums text-slate-900">{money(totalPayable)}</strong></span>
          <span>Unpaid <strong className="tabular-nums text-slate-900">{outstandingInvoices.length}</strong></span>
          <span>Suppliers <strong className="tabular-nums text-slate-900">{suppliers.filter(s => s.is_active).length}</strong></span>
        </div>
      </header>

      {loading ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="space-y-2 rounded-md border border-slate-300 bg-white p-3">
                <Skeleton className="h-3 w-24 rounded" />
                <Skeleton className="h-6 w-28 rounded" />
              </div>
            ))}
          </div>
          <div className="space-y-2 rounded-md border border-slate-300 bg-white p-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-full rounded" />
            ))}
          </div>
        </div>
      ) : null}

      {!loading && loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          <span>{loadError}</span>
          <button type="button" onClick={() => void loadData()} className="rounded border border-rose-300 bg-white px-2.5 py-1 font-semibold text-rose-800 hover:bg-rose-100">Retry</button>
        </div>
      )}

      {!loading && tab === 'overview' && (
        <section className="grid gap-2 xl:grid-cols-[1.2fr_1fr]">
          <section className="overflow-hidden rounded-md border border-slate-300 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2"><h2 className="text-xs font-bold uppercase tracking-wide text-slate-600">Supplier balances</h2><button type="button" className="text-xs font-semibold text-orange-700" onClick={() => setTab('suppliers')}>All suppliers</button></div>
            <div className="divide-y divide-slate-100">{suppliers.filter(s => (supplierBalances.get(s.id) || 0) > 0).sort((a,b) => (supplierBalances.get(b.id)||0)-(supplierBalances.get(a.id)||0)).slice(0,8).map(s => <button key={s.id} type="button" onClick={() => { setPaymentForm(p => ({ ...p, supplier_id: s.id })); setTab('payments'); }} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-slate-50"><span className="min-w-0"><span className="block truncate text-[13px] font-semibold text-slate-900">{s.name}</span><span className="text-[11px] text-slate-500">{s.supplier_code}{!s.is_active ? ' · Inactive' : ''}</span></span><span className="shrink-0 text-[13px] font-semibold tabular-nums text-slate-900">{money(supplierBalances.get(s.id))}</span></button>)}{!suppliers.some(s => (supplierBalances.get(s.id)||0)>0) && <p className="px-3 py-8 text-center text-xs text-slate-500">No outstanding balances.</p>}</div>
          </section>
          <section className="overflow-hidden rounded-md border border-slate-300 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-1.5"><h2 className="text-xs font-bold uppercase tracking-wide text-slate-600">Invoices by date</h2><div className="flex items-center gap-1.5"><input type="date" aria-label="Filter invoices by date" className={`${inputClass} w-36`} value={overviewDay} onChange={e => setOverviewDay(e.target.value)} />{overviewDay && <button type="button" onClick={() => setOverviewDay('')} className="h-8 shrink-0 rounded border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">All</button>}<strong className="shrink-0 whitespace-nowrap text-xs tabular-nums">{money(overviewTotal)}</strong></div></div>
            <div className="divide-y divide-slate-100">{overviewInvoices.slice(0,8).map(i => <div key={i.id} className="flex items-center justify-between gap-3 px-3 py-2"><div className="min-w-0"><p className="truncate text-[13px] font-semibold text-slate-900">{i.supplier?.name || 'Supplier'} · {i.invoice_number}</p><p className="text-[11px] text-slate-500">{i.branch?.name || 'Branch'} · {dateLabel(i.invoice_date)}</p></div><span className="shrink-0 text-[13px] font-semibold tabular-nums">{money(i.total_kes)}</span></div>)}{overviewInvoices.length===0 && <div className="px-3 py-8 text-center text-xs text-slate-500"><p>{overviewDay ? 'No invoices on this date.' : 'No invoices posted yet.'}</p>{overviewDay && <button type="button" onClick={() => setOverviewDay('')} className="mt-2 font-semibold text-orange-700 hover:underline">Show all dates</button>}</div>}</div>
            {overviewInvoices.length>8 && <button type="button" onClick={() => { setInvoiceDay(overviewDay); setTab('invoices'); }} className="w-full border-t border-slate-100 px-3 py-2 text-xs font-semibold text-orange-700">View all {overviewInvoices.length}</button>}
          </section>
        </section>
      )}

      {!loading && tab === 'suppliers' && <section className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(320px,1fr)]">
        <section className="overflow-hidden rounded-md border border-slate-300 bg-white">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-sm font-semibold text-slate-900">Supplier directory</h2><p className="text-xs text-slate-500">{suppliers.length} registered suppliers</p></div><div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input className={`${inputBaseClass} pl-10 pr-2`} placeholder="Search supplier…" value={supplierSearch} onChange={e => setSupplierSearch(e.target.value)} /></div></div>
          <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3 font-semibold">Supplier</th><th className="px-4 py-3 font-semibold">Contact</th><th className="px-4 py-3 text-right font-semibold">Balance</th><th className="px-4 py-3 font-semibold">Status</th><th className="px-4 py-3"></th></tr></thead><tbody className="divide-y divide-slate-100">{filteredSuppliers.map(s => <tr key={s.id} className="hover:bg-slate-50/70"><td className="px-4 py-3"><p className="font-semibold text-slate-900">{s.name}</p><p className="text-xs text-slate-500">{s.supplier_code}</p></td><td className="px-4 py-3"><p className="text-slate-700">{s.phone || '—'}</p><p className="text-xs text-slate-500">{s.contact_person || s.email || ''}</p></td><td className="px-4 py-3 text-right font-semibold tabular-nums">{money(supplierBalances.get(s.id))}</td><td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${s.is_active?'bg-emerald-50 text-emerald-700':'bg-slate-100 text-slate-500'}`}>{s.is_active?'Active':'Inactive'}</span></td><td className="px-4 py-3 text-right"><div className="flex items-center justify-end gap-3"><button type="button" className="text-xs font-semibold text-orange-700 hover:text-orange-800" onClick={() => editSupplier(s)}>Edit</button><button type="button" className="text-xs font-semibold text-slate-500 hover:text-slate-900" onClick={() => void toggleSupplierStatus(s)}>{s.is_active ? 'Deactivate' : 'Activate'}</button></div></td></tr>)}</tbody></table></div>
          {filteredSuppliers.length===0 && <p className="px-4 py-10 text-center text-sm text-slate-500">No suppliers match your search.</p>}
        </section>
        <form onSubmit={saveSupplier} className="space-y-4 rounded-md border border-slate-300 bg-white p-4">
          <div className="flex items-center justify-between"><div><h2 className="text-sm font-semibold text-slate-900">{editingSupplier?'Edit supplier':'Add supplier'}</h2></div>{editingSupplier && <button type="button" className="text-slate-400 hover:text-slate-700" onClick={() => { setEditingSupplier(null); setSupplierForm({ supplier_code:'',name:'',contact_person:'',phone:'',email:'',kra_pin:'',address:'',opening_balance_kes:'0',opening_balance_date:today(),notes:'' }); }}><X className="h-4 w-4" /></button>}</div>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="Supplier name *" className="sm:col-span-2"><input className={inputClass} required value={supplierForm.name} onChange={e=>setSupplierField('name',e.target.value)} placeholder="e.g. TotalEnergies" /></Field><Field label="Supplier code"><input className={inputClass} value={supplierForm.supplier_code} onChange={e=>setSupplierField('supplier_code',e.target.value)} placeholder="Auto-generated if blank" /></Field><Field label="Contact person"><input className={inputClass} value={supplierForm.contact_person} onChange={e=>setSupplierField('contact_person',e.target.value)} /></Field><Field label="Phone"><input className={inputClass} value={supplierForm.phone} onChange={e=>setSupplierField('phone',e.target.value)} /></Field><Field label="Email"><input type="email" className={inputClass} value={supplierForm.email} onChange={e=>setSupplierField('email',e.target.value)} /></Field><Field label="KRA PIN"><input className={inputClass} value={supplierForm.kra_pin} onChange={e=>setSupplierField('kra_pin',e.target.value)} /></Field><Field label="Address"><input className={inputClass} value={supplierForm.address} onChange={e=>setSupplierField('address',e.target.value)} /></Field><Field label="Opening balance (KES)"><input type="number" min="0" step="0.01" disabled={!!editingSupplier} className={inputClass} value={supplierForm.opening_balance_kes} onChange={e=>setSupplierField('opening_balance_kes',e.target.value)} /></Field><Field label="Opening balance date"><input type="date" disabled={!!editingSupplier} className={inputClass} value={supplierForm.opening_balance_date} onChange={e=>setSupplierField('opening_balance_date',e.target.value)} /></Field><Field label="Notes" className="sm:col-span-2"><textarea className={textareaClass} rows={2} value={supplierForm.notes} onChange={e=>setSupplierField('notes',e.target.value)} /></Field></div>
          <button className={buttonClass} disabled={saving} type="submit">{saving?'Saving…':editingSupplier?'Save changes':'Save supplier'}</button>
        </form>
      </section>}

      {!loading && tab === 'new-invoice' && <form onSubmit={postInvoice} className="space-y-2">
        <section className="grid grid-cols-2 gap-1.5 rounded-md border border-slate-300 bg-white p-2 sm:grid-cols-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_130px_130px_110px]">
          <Field label="Supplier *" className="col-span-2 sm:col-span-1"><select required className={inputClass} value={invoiceForm.supplier_id} onChange={e=>setInvoiceForm(p=>({...p,supplier_id:e.target.value}))}><option value="">Select supplier…</option>{suppliers.filter(s=>s.is_active).map(s=><option key={s.id} value={s.id}>{s.name} ({s.supplier_code})</option>)}</select></Field>
          <Field label="Branch *"><select required className={inputClass} value={invoiceForm.branch_id} onChange={e=>setInvoiceForm(p=>({...p,branch_id:e.target.value}))} disabled={!branches.some(b=>b.is_active!==false)}><option value="">{branches.some(b=>b.is_active!==false)?'Select branch…':'Loading branches…'}</option>{branches.filter(b=>b.is_active!==false).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
          <Field label="Invoice no. *"><input required className={inputClass} value={invoiceForm.invoice_number} onChange={e=>setInvoiceForm(p=>({...p,invoice_number:e.target.value}))} placeholder="Invoice no." /></Field>
          <Field label="Date *"><input required type="date" className={inputClass} value={invoiceForm.invoice_date} onChange={e=>setInvoiceForm(p=>({...p,invoice_date:e.target.value}))} /></Field>
          <Field label="Due date"><input type="date" className={inputClass} min={invoiceForm.invoice_date} value={invoiceForm.due_date} onChange={e=>setInvoiceForm(p=>({...p,due_date:e.target.value}))} /></Field>
          <Field label="Tax / VAT"><input type="number" min="0" step="0.01" className={inputClass} value={invoiceForm.tax_kes} onChange={e=>setInvoiceForm(p=>({...p,tax_kes:e.target.value}))} /></Field>
        </section>
        {isInvoicePreCutoff && (
          <div className="flex items-center gap-2 rounded-md border border-sky-300 bg-sky-50 px-3 py-2 text-xs text-sky-950">
            <Clock className="h-4 w-4 shrink-0 text-sky-700" />
            <span>
              <strong>Historical pre-cutover purchase</strong> (before {formatCutoffLabel(selectedInvoiceBranch?.stock_cutoff_at)} EAT): supplier invoice &amp; balance will be recorded <strong>without modifying current live stock</strong>.
            </span>
          </div>
        )}
        <section className="rounded-md border border-slate-300 bg-white p-2">
          <PurchaseInvoiceItems lines={lines} products={products} inventory={inventory} branchId={invoiceForm.branch_id || branches.find(b => b.is_active)?.id || ''} isPreCutoff={isInvoicePreCutoff} onAddProduct={addProductLine} onAddCustom={() => setLines(p => [...p, emptyLine()])} onChange={updateLine} onRemove={key => setLines(p => p.filter(l => l.key !== key))} />
          <div className="mt-2 grid items-end gap-2 border-t border-slate-200 pt-2 sm:grid-cols-[1fr_auto]">
            <Field label="Notes"><input className={inputClass} value={invoiceForm.notes} onChange={e=>setInvoiceForm(p=>({...p,notes:e.target.value}))} placeholder="Optional" /></Field>
            <div className="flex flex-wrap items-center justify-end gap-3 text-xs">
              <span className="text-slate-500">Subtotal <strong className="tabular-nums text-slate-900">{money(invoiceSubtotal)}</strong></span>
              <span className="text-slate-500">Tax <strong className="tabular-nums text-slate-900">{money(invoiceForm.tax_kes)}</strong></span>
              <span className="text-sm font-bold text-slate-950">Total <span className="tabular-nums">{money(invoiceTotal)}</span></span>
              <button type="submit" className={buttonClass} disabled={saving||!suppliers.some(s=>s.is_active)||!branches.some(b=>b.is_active)}>{saving?'Posting…':'Post invoice'}</button>
            </div>
          </div>
        </section>
      </form>}

      {!loading && tab === 'invoices' && <section className="overflow-hidden rounded-md border border-slate-300 bg-white">
        <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-[1fr_210px_220px]"><div><h2 className="text-sm font-semibold text-slate-900">Supplier invoices</h2></div><Field label="Invoice date"><div className="flex items-center gap-1"><input type="date" className={inputClass} value={invoiceDay} onChange={e=>setInvoiceDay(e.target.value)} />{invoiceDay && <button type="button" onClick={()=>setInvoiceDay('')} className="h-8 shrink-0 rounded border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">All</button>}</div></Field><Field label="Supplier"><select className={inputClass} value={invoiceSupplierFilter} onChange={e=>setInvoiceSupplierFilter(e.target.value)}><option value="all">All suppliers</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></Field></div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3"><div className="relative w-full max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input className={`${inputBaseClass} pl-10 pr-2`} placeholder="Search invoice or supplier…" value={invoiceSearch} onChange={e=>setInvoiceSearch(e.target.value)} /></div><div className="text-sm text-slate-600">{visibleInvoices.length} {visibleInvoices.length===1?'invoice':'invoices'} · <strong className="text-slate-900">{money(visibleInvoicesTotal)}</strong>{invoiceDay ? ` on ${dateLabel(invoiceDay)}` : ' total'}</div></div>
        <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3 font-semibold">Invoice</th><th className="px-4 py-3 font-semibold">Supplier</th><th className="px-4 py-3 font-semibold">Branch</th><th className="px-4 py-3 font-semibold">Date</th><th className="px-4 py-3 text-right font-semibold">Total</th><th className="px-4 py-3 text-right font-semibold">Paid</th><th className="px-4 py-3 text-right font-semibold">Credited</th><th className="px-4 py-3 text-right font-semibold">Balance</th></tr></thead><tbody className="divide-y divide-slate-100">{visibleInvoices.map(i=>{const paid=invoicePaid.get(i.id)||0;const credited=invoiceCredited.get(i.id)||0;return <tr key={i.id} className="hover:bg-slate-50/70"><td className="px-4 py-3"><p className="font-semibold text-slate-900">{i.invoice_number}</p><p className="text-xs text-slate-500">{i.items?.length||0} line items</p></td><td className="px-4 py-3 text-slate-700">{i.supplier?.name||'—'}</td><td className="px-4 py-3 text-slate-700">{i.branch?.name||'—'}</td><td className="px-4 py-3 text-slate-600">{dateLabel(i.invoice_date)}</td><td className="px-4 py-3 text-right tabular-nums">{money(i.total_kes)}</td><td className="px-4 py-3 text-right tabular-nums text-emerald-700">{money(paid)}</td><td className="px-4 py-3 text-right tabular-nums text-orange-700">{money(credited)}</td><td className="px-4 py-3 text-right font-semibold tabular-nums">{money(Math.max(0,i.total_kes-paid-credited))}</td></tr>;})}</tbody></table></div>
        {visibleInvoices.length===0&&<div className="px-4 py-12 text-center text-sm text-slate-500"><p>{invoices.length===0 ? 'No supplier invoices posted yet.' : 'No supplier invoices found for the selected filters.'}</p>{hasInvoiceFilters && <button type="button" onClick={()=>{setInvoiceDay('');setInvoiceSupplierFilter('all');setInvoiceSearch('');}} className="mt-2 text-xs font-semibold text-orange-700 hover:underline">Clear filters</button>}</div>}
      </section>}

      {!loading && tab === 'payments' && <section className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <form onSubmit={postPayment} className="space-y-4 rounded-md border border-slate-300 bg-white p-4">
          <div><h2 className="text-sm font-semibold text-slate-900">Record supplier payment</h2></div>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="Supplier *" className="sm:col-span-2"><select required className={inputClass} value={paymentForm.supplier_id} onChange={e=>{setPaymentForm(p=>({...p,supplier_id:e.target.value}));setAllocations([emptyAllocation()]);}}><option value="">Choose supplier…</option>{suppliers.filter(s=>(supplierBalances.get(s.id)||0)>0).map(s=><option key={s.id} value={s.id}>{s.name} · {money(supplierBalances.get(s.id))} due</option>)}</select></Field><Field label="Payment date *"><input type="date" required className={inputClass} value={paymentForm.payment_date} onChange={e=>setPaymentForm(p=>({...p,payment_date:e.target.value}))} /></Field><Field label="Payment method *"><select className={inputClass} value={paymentForm.payment_method} onChange={e=>setPaymentForm(p=>({...p,payment_method:e.target.value}))}><option value="mpesa">M-Pesa</option><option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="cheque">Cheque</option><option value="pdq">PDQ</option></select></Field><Field label="Transaction / cheque reference"><input className={inputClass} value={paymentForm.reference} onChange={e=>setPaymentForm(p=>({...p,reference:e.target.value}))} placeholder="Optional reference" /></Field><Field label="Notes"><input className={inputClass} value={paymentForm.notes} onChange={e=>setPaymentForm(p=>({...p,notes:e.target.value}))} /></Field></div>
          <div className="space-y-3 rounded-lg border border-slate-100 p-3"><div className="flex items-center justify-between"><h3 className="text-xs font-semibold text-slate-700">Payment allocation</h3><button type="button" className="text-xs font-semibold text-orange-700" disabled={!paymentForm.supplier_id} onClick={()=>setAllocations(p=>[...p,emptyAllocation()])}><Plus className="mr-1 inline h-3.5 w-3.5" />Add allocation</button></div>
            {allocations.map((a,index)=><div key={a.key} className="grid grid-cols-[minmax(0,1fr)_120px_32px] items-end gap-2"><Field label={index===0?'Apply to':'Additional allocation'}><select required className={inputClass} value={a.invoice_id} onChange={e=>setAllocations(p=>p.map(x=>x.key===a.key?{...x,invoice_id:e.target.value}:x))}><option value="">Select balance…</option>{openingRemaining>0&&<option value="opening">Opening balance · {money(openingRemaining)}</option>}{supplierOpenInvoices.map(i=><option key={i.id} value={i.id}>{i.invoice_number} · {money(i.total_kes-(invoicePaid.get(i.id)||0)-(invoiceCredited.get(i.id)||0))} due</option>)}</select></Field><Field label="Amount (KES)"><input required type="number" min="0.01" step="0.01" className={inputClass} value={a.amount_kes} onChange={e=>setAllocations(p=>p.map(x=>x.key===a.key?{...x,amount_kes:e.target.value}:x))} /></Field><button type="button" aria-label="Remove allocation" disabled={allocations.length===1} onClick={()=>setAllocations(p=>p.filter(x=>x.key!==a.key))} className="mb-0.5 flex h-10 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"><X className="h-4 w-4" /></button></div>)}
            <div className="flex justify-between border-t border-slate-100 pt-3 text-sm"><span className="text-slate-600">Payment total</span><strong className="tabular-nums text-slate-950">{money(paymentTotal)}</strong></div>
          </div>
          <button type="submit" className={buttonClass} disabled={saving||!paymentForm.supplier_id||paymentTotal<=0}>{saving?'Recording payment…':'Record payment'}</button>
        </form>
        <section className="overflow-hidden rounded-md border border-slate-300 bg-white"><div className="flex items-center justify-between border-b border-slate-100 p-4"><div><h2 className="text-sm font-semibold text-slate-900">Payment history</h2></div><Wallet className="h-4 w-4 text-slate-400" /></div><div className="p-3"><Field label="Payment date"><div className="flex items-center gap-1"><input type="date" className={inputClass} value={paymentDay} onChange={e=>setPaymentDay(e.target.value)} />{paymentDay && <button type="button" onClick={()=>setPaymentDay('')} className="h-8 shrink-0 rounded border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">All</button>}</div></Field></div><div className="divide-y divide-slate-100">{visiblePayments.map(p=><div key={p.id} className="px-4 py-3"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-semibold text-slate-900">{p.supplier?.name||'Supplier'}</p><p className="text-xs text-slate-500">{p.payment_method.replace('_',' ')} · {p.reference||'No reference'}</p></div><strong className="text-sm tabular-nums text-emerald-700">{money(p.amount_kes)}</strong></div><div className="mt-2 flex flex-wrap gap-1.5">{(p.allocations||[]).map(a=><span key={a.id} className="rounded-md bg-slate-100 px-2 py-1 text-[11px] text-slate-600">{a.invoice?.invoice_number||'Opening balance'}: {money(a.amount_kes)}</span>)}</div>{p.reversal ? <div className="mt-2 rounded-md bg-rose-50 px-2 py-1 text-[11px] text-rose-700">Reversed on {dateLabel(p.reversal.reversal_date)} · {p.reversal.reason}</div> : (currentUser.role==='admin'||currentUser.role==='director') ? <button type="button" onClick={()=>{setReversalTarget(p);setReversalForm({reversal_date:today(),reason:''});}} className="mt-2 text-xs font-semibold text-rose-700 hover:text-rose-800">Reverse payment</button> : null}</div>)}{visiblePayments.length===0&&<div className="px-4 py-10 text-center text-sm text-slate-500"><p>{paymentDay ? 'No supplier payments recorded for this date.' : 'No supplier payments recorded yet.'}</p>{paymentDay && <button type="button" onClick={()=>setPaymentDay('')} className="mt-2 text-xs font-semibold text-orange-700 hover:underline">Show all dates</button>}</div>}</div></section>
      </section>}

      {!loading && tab === 'adjustments' && <section className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <form onSubmit={postCreditNote} className="space-y-4 rounded-md border border-slate-300 bg-white p-4">
          <div><h2 className="text-sm font-semibold text-slate-900">Post supplier credit note</h2></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Invoice *" className="sm:col-span-2"><select required className={inputClass} value={creditForm.invoice_id} onChange={e=>setCreditForm(p=>({...p,invoice_id:e.target.value}))}><option value="">Choose an unpaid invoice…</option>{outstandingInvoices.map(i=><option key={i.id} value={i.id}>{i.supplier?.name} · {i.invoice_number} · {money(i.total_kes-(invoicePaid.get(i.id)||0)-(invoiceCredited.get(i.id)||0))} outstanding</option>)}</select></Field>
            <Field label="Credit note number *"><input required className={inputClass} value={creditForm.credit_note_number} onChange={e=>setCreditForm(p=>({...p,credit_note_number:e.target.value}))} /></Field>
            <Field label="Credit note date *"><input required type="date" className={inputClass} value={creditForm.credit_note_date} onChange={e=>setCreditForm(p=>({...p,credit_note_date:e.target.value}))} /></Field>
            <Field label="Credit amount (KES) *"><input required type="number" min="0.01" step="0.01" className={inputClass} value={creditForm.amount_kes} onChange={e=>setCreditForm(p=>({...p,amount_kes:e.target.value}))} /></Field>
            <Field label="Reason *"><input required minLength={5} className={inputClass} value={creditForm.reason} onChange={e=>setCreditForm(p=>({...p,reason:e.target.value}))} placeholder="e.g. Short delivery accepted by supplier" /></Field>
          </div>
          <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">Credit notes only reduce the unpaid portion of an invoice. Credits against already-paid amounts are not supported in this version.</p>
          <button type="submit" className={buttonClass} disabled={saving||!outstandingInvoices.length}>{saving?'Posting…':'Post credit note'}</button>
        </form>
        <section className="overflow-hidden rounded-md border border-slate-300 bg-white">
          <div className="border-b border-slate-100 p-4"><h2 className="text-sm font-semibold text-slate-900">Credit note history</h2></div>
          <div className="divide-y divide-slate-100">{creditNotes.map(n=><div key={n.id} className="flex items-start justify-between gap-3 px-4 py-3"><div className="min-w-0"><p className="text-sm font-semibold text-slate-900">{n.credit_note_number} · {n.supplier?.name||'Supplier'}</p><p className="text-xs text-slate-500">{n.invoice?.invoice_number||'Invoice'} · {dateLabel(n.credit_note_date)}</p><p className="mt-1 text-xs text-slate-500">{n.reason}</p></div><strong className="shrink-0 text-sm tabular-nums text-orange-700">{money(n.amount_kes)}</strong></div>)}{creditNotes.length===0&&<p className="px-4 py-10 text-center text-sm text-slate-500">No supplier credit notes recorded.</p>}</div>
        </section>
      </section>}

      {reversalTarget && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
        <form onSubmit={reversePayment} className="w-full max-w-md space-y-4 rounded-xl bg-white p-5 shadow-xl">
          <div><h2 className="text-base font-semibold text-slate-950">Reverse supplier payment?</h2><p className="mt-1 text-sm text-slate-600">{reversalTarget.supplier?.name||'Supplier'} · {money(reversalTarget.amount_kes)} · {reversalTarget.reference||reversalTarget.payment_method}</p></div>
          <p className="text-xs text-rose-700">This records a full reversal. The original payment remains in history, but its allocations stop reducing the supplier balance. This cannot be undone.</p>
          <Field label="Reversal date *"><input required type="date" className={inputClass} value={reversalForm.reversal_date} onChange={e=>setReversalForm(p=>({...p,reversal_date:e.target.value}))} /></Field>
          <Field label="Reason *"><textarea required minLength={5} rows={3} className={textareaClass} value={reversalForm.reason} onChange={e=>setReversalForm(p=>({...p,reason:e.target.value}))} placeholder="Explain why this payment is being reversed" /></Field>
          <div className="flex justify-end gap-2"><button type="button" className={secondaryClass} onClick={()=>setReversalTarget(null)}>Cancel</button><button type="submit" className="inline-flex min-h-10 items-center rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={saving}>{saving?'Reversing…':'Confirm reversal'}</button></div>
        </form>
      </div>}
    </main>
  );
}
