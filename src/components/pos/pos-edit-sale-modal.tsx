'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, RefreshCw, Save, ShieldCheck, X } from 'lucide-react';
import type { MpesaTransaction, Order, PaymentMethod, PaymentStatus, Product } from '@/types';
import { useStore } from '@/context/store-context';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { formatKES } from '@/lib/formatters';
import { rankMpesaCandidates } from '@/lib/mpesa';
import { findDuplicateReceipt, formatDuplicateReceiptMessage } from '@/lib/receipt-check';
import {
  buildScheduledTimestampEAT,
  defaultScheduledSlotEAT,
  extractScheduledDateEAT,
  extractScheduledTimeEAT,
  getOrderScheduledAt,
  stripScheduledTag,
  todayDateEAT,
} from '@/lib/scheduled-delivery';
import { createClient } from '@/lib/supabase/client';
import { buildSaleCreatedAt, cutoffDateEAT, formatCutoffLabel, isDateBeforeStockCutoff } from '@/lib/stock-cutoff';
import { PAYMENT_METHODS, fieldClass, labelClass } from './pos-ui';
import { groupReturns, resizeReturns } from './pos-logic';
import { PosCartTable, listPriceFor, newLine, type PosLine } from './pos-cart-line';
import { PosCustomerPanel, type InvalidPosField } from './pos-customer-panel';
import { PosProductSearch } from './pos-product-search';
import { useModalDialog } from './use-modal-dialog';

interface RawMpesaRow extends Omit<MpesaTransaction, 'trans_amount'> {
  trans_amount: number | string | null;
}

interface Props {
  order: Order | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

const todayEAT = () => cutoffDateEAT(new Date().toISOString()) || new Date().toLocaleDateString('en-CA');

function hydrateOrderLines(order: Order, products: Product[]): PosLine[] {
  const grouped = new Map<string, PosLine>();
  for (const item of order.items || []) {
    const branchId = item.branch_id || order.branch_id;
    const product = products.find((p) => p.id === item.product_id);
    const listPrice = product ? listPriceFor(product, item.order_type) : Number(item.unit_price_kes || 0);
    const key = `${branchId}:${item.product_id}:${item.order_type}:${Number(item.unit_price_kes || 0)}`;
    const existing = grouped.get(key);
    const itemReturns =
      item.order_type === 'refill'
        ? Array.from({ length: item.quantity }, () => item.incoming_brand || item.outgoing_brand)
        : [];

    if (existing) {
      existing.quantity += item.quantity;
      if (item.order_type === 'refill') {
        existing.returns = [...existing.returns, ...itemReturns];
      }
    } else {
      grouped.set(key, {
        id: `edit-line-${item.id}`,
        productId: item.product_id,
        productName: product?.name || `${item.outgoing_brand}${item.cylinder_size_kg ? ` ${item.cylinder_size_kg}kg` : ''}`,
        category: product?.category || (item.cylinder_size_kg ? 'cylinder' : 'accessory'),
        orderType: item.order_type,
        outgoingBrand: item.outgoing_brand,
        cylinderSizeKg: item.cylinder_size_kg ?? product?.size_kg ?? null,
        quantity: item.quantity,
        unitPrice: Number(item.unit_price_kes || 0),
        listPrice,
        returns: itemReturns,
        branchId,
      });
    }
  }
  return Array.from(grouped.values());
}

export function PosEditSaleModal({ order, onClose, onSaved }: Props) {
  const { branches, products, inventory, customers, staffList, createCustomer, updateOrder } = useStore();
  const { showError, showSuccess } = useToast();

  const activeBranches = useMemo(
    () => branches.filter((b) => b.is_active !== false || b.id === order?.branch_id),
    [branches, order?.branch_id],
  );
  const deliveryStaff = useMemo(
    () =>
      staffList
        .filter((s) => s.approval_status === 'approved')
        .sort((a, b) => {
          const aRider = a.role === 'rider' ? 0 : 1;
          const bRider = b.role === 'rider' ? 0 : 1;
          if (aRider !== bRider) return aRider - bRider;
          return a.full_name.localeCompare(b.full_name);
        }),
    [staffList],
  );

  const [branchId, setBranchId] = useState('');
  const [receiptDate, setReceiptDate] = useState(todayEAT);
  const [receiptNumber, setReceiptNumber] = useState('');
  const [isDelivery, setIsDelivery] = useState(false);
  const [deliverLater, setDeliverLater] = useState(false);
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [locationId, setLocationId] = useState('');
  const [manualEstate, setManualEstate] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [riderId, setRiderId] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [lpoNumber, setLpoNumber] = useState('');
  const [saleComment, setSaleComment] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('paid');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [paymentReference, setPaymentReference] = useState('');
  const [mpesaTransactionId, setMpesaTransactionId] = useState<string | null>(null);
  const [cart, setCart] = useState<PosLine[]>([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [invalidField, setInvalidField] = useState<InvalidPosField>(null);
  const [duplicateReceiptError, setDuplicateReceiptError] = useState('');

  const [unmatchedMpesa, setUnmatchedMpesa] = useState<MpesaTransaction[]>([]);
  const [loadingMpesa, setLoadingMpesa] = useState(false);
  const [mpesaError, setMpesaError] = useState('');

  const modalRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useModalDialog(Boolean(order), onClose, modalRef);

  // Hydrate form state whenever a new order opens
  useEffect(() => {
    if (!order) return;
    const origDate = cutoffDateEAT(order.created_at) || todayEAT();
    const matchedCustomer = order.customer_id ? customers.find((c) => c.id === order.customer_id) || null : null;
    const matchedLoc =
      matchedCustomer?.locations.find(
        (l) =>
          l.estate === order.delivery_estate &&
          (l.specific_address || '') === (order.delivery_address || ''),
      ) ||
      matchedCustomer?.locations.find((l) => l.is_default) ||
      matchedCustomer?.locations[0];
    const scheduledAt = getOrderScheduledAt(order);
    const pendingLater = order.delivery_status !== 'delivered' && order.delivery_status !== 'cancelled';

    setBranchId(order.branch_id);
    setReceiptDate(origDate);
    setReceiptNumber(order.receipt_number || '');
    setIsDelivery(!order.is_pos_walkin || pendingLater);
    setDeliverLater(pendingLater);
    setScheduledDate(extractScheduledDateEAT(scheduledAt));
    setScheduledTime(extractScheduledTimeEAT(scheduledAt));
    setCustomerId(order.customer_id || null);
    setLocationId(matchedLoc?.id || '');
    setManualEstate(order.delivery_estate || '');
    setManualAddress(order.delivery_address || '');
    setRiderId(order.rider_id || order.rider_ids?.[0] || '');
    setVehiclePlate(order.vehicle_plate || '');
    setLpoNumber(order.lpo_number || '');
    setSaleComment(stripScheduledTag(order.sale_comment));
    setPaymentStatus(order.payment_status);
    setPaymentMethod(order.payment_method);
    setPaymentReference(order.payment_reference || '');
    setMpesaTransactionId(null);
    setCart(hydrateOrderLines(order, products));
    setFormError('');
    setInvalidField(null);
    setDuplicateReceiptError('');
  }, [order, customers, products]);

  useEffect(() => {
    setDuplicateReceiptError('');
    if (!order) return;
    const trimmed = receiptNumber.trim();
    if (!trimmed || trimmed === (order.receipt_number || '').trim()) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const conflict = await findDuplicateReceipt(createClient(), trimmed, {
          excludeOrderId: order.id,
        });
        if (active && conflict) {
          setDuplicateReceiptError(formatDuplicateReceiptMessage(trimmed, conflict));
        }
      } catch {
        // Ignore passive check errors; blocking check runs on save.
      }
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [order, receiptNumber]);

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
    if (order && paymentStatus === 'paid' && paymentMethod === 'mpesa') {
      void loadUnmatchedMpesa();
    }
  }, [order, paymentStatus, paymentMethod, loadUnmatchedMpesa]);

  const customer = useMemo(
    () => (customerId ? customers.find((c) => c.id === customerId) || null : null),
    [customerId, customers],
  );

  // Original stock quantities credited back per (branch_id:product_id) when calculating available stock during edit
  const originalAffectedQty = useMemo(() => {
    const map = new Map<string, number>();
    if (!order || order.affects_stock === false) return map;
    for (const item of order.items || []) {
      const bId = item.branch_id || order.branch_id;
      const b = activeBranches.find((x) => x.id === bId);
      if (b?.stock_cutoff_at && new Date(order.created_at) < new Date(b.stock_cutoff_at)) {
        continue;
      }
      const key = `${bId}:${item.product_id}`;
      map.set(key, (map.get(key) || 0) + item.quantity);
    }
    return map;
  }, [order, activeBranches]);

  const total = cart.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);
  const units = cart.reduce((sum, l) => sum + l.quantity, 0);
  const inCart = useMemo(() => new Set(cart.map((l) => l.productId)), [cart]);

  const activeBranch = useMemo(
    () => activeBranches.find((b) => b.id === branchId),
    [activeBranches, branchId],
  );
  const isBranchHistorical = (bId: string) => {
    const b = activeBranches.find((x) => x.id === bId);
    return isDateBeforeStockCutoff(receiptDate, b?.stock_cutoff_at);
  };
  const isHistoricalSale = isDateBeforeStockCutoff(receiptDate, activeBranch?.stock_cutoff_at);

  const mpesaCandidates = useMemo(
    () =>
      rankMpesaCandidates(
        unmatchedMpesa,
        total,
        branchId,
        activeBranch?.mpesa_shortcode,
      ),
    [unmatchedMpesa, total, branchId, activeBranch?.mpesa_shortcode],
  );

  if (!order) return null;

  const stockFor = (bId: string, productId: string) => {
    const live = inventory.find((r) => r.branch_id === bId && r.product_id === productId)?.full_units ?? 0;
    return live + (originalAffectedQty.get(`${bId}:${productId}`) || 0);
  };
  const reservedByOthers = (line: PosLine) =>
    cart
      .filter((o) => o.id !== line.id && o.productId === line.productId && o.branchId === line.branchId)
      .reduce((s, o) => s + o.quantity, 0);

  const addProduct = (product: Product) => {
    setFormError('');
    setInvalidField(null);
    setCart((prev) => {
      const existing = prev.find((l) => l.productId === product.id && l.branchId === branchId);
      if (!existing) return [...prev, newLine(product, branchId)];
      const quantity = existing.quantity + 1;
      return prev.map((l) =>
        l.id === existing.id
          ? {
              ...l,
              quantity,
              returns: l.orderType === 'refill' ? resizeReturns(l.returns, quantity, l.outgoingBrand) : [],
            }
          : l,
      );
    });
  };

  const updateLine = (id: string, patch: Partial<PosLine>) => {
    setFormError('');
    setCart((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const removeLine = (id: string) => {
    setFormError('');
    setCart((prev) => prev.filter((l) => l.id !== id));
  };

  const chooseCustomer = (next: typeof customer) => {
    setCustomerId(next?.id || null);
    const nextLoc = next?.locations.find((l) => l.is_default) || next?.locations[0];
    setLocationId(nextLoc?.id || '');
    setFormError('');
    setInvalidField(null);
  };

  const chooseRider = (id: string) => {
    setRiderId(id);
    setInvalidField((prev) => (prev === 'rider' ? null : prev));
    const plate = deliveryStaff.find((r) => r.id === id)?.vehicle_plate;
    if (plate) setVehiclePlate(plate);
  };

  const handleModeChange = (delivery: boolean) => {
    setIsDelivery(delivery);
    if (!delivery) {
      setDeliverLater(false);
    }
    setFormError('');
    setInvalidField(null);
  };

  const handleDeliverLaterToggle = (later: boolean) => {
    setDeliverLater(later);
    if (later) {
      setIsDelivery(true);
      if (!scheduledDate || !scheduledTime) {
        const slot = defaultScheduledSlotEAT();
        if (!scheduledDate) setScheduledDate(slot.date);
        if (!scheduledTime) setScheduledTime(slot.time);
      }
    }
    setFormError('');
    setInvalidField((prev) =>
      prev === 'scheduledDate' || prev === 'scheduledTime' || prev === 'rider' ? null : prev,
    );
  };

  const location = customer?.locations.find((l) => l.id === locationId);
  const origDate = cutoffDateEAT(order.created_at) || todayEAT();

  const validate = () => {
    const fail = (msg: string, field: InvalidPosField = null) => {
      setFormError(msg);
      setInvalidField(field);
      return false;
    };
    if (!branchId) return fail('Select a branch.');
    if (!cart.length) return fail('Keep at least one product on the sale.');
    const trimmedReceipt = receiptNumber.trim();
    if (!trimmedReceipt) return fail('Receipt number is required.', 'receipt');
    if (trimmedReceipt !== (order.receipt_number || '').trim() && !/^\d+$/.test(trimmedReceipt)) {
      return fail('Receipt number must contain digits only.', 'receipt');
    }
    if (isDelivery) {
      if (customer && !location) return fail('Selected customer has no saved delivery location.', 'location');
      if (!customer && !manualEstate.trim()) return fail('Select a customer or enter a delivery estate.', 'location');
      if (!riderId) {
        return fail(deliverLater ? 'Select the person to deliver this order.' : 'Assign a rider for delivery.', 'rider');
      }
    }
    if (deliverLater) {
      if (!scheduledDate) return fail('Select the scheduled delivery date.', 'scheduledDate');
      if (!scheduledTime) return fail('Select the scheduled delivery time.', 'scheduledTime');
      if (!buildScheduledTimestampEAT(scheduledDate, scheduledTime)) {
        return fail('Enter a valid delivery date and time.', 'scheduledTime');
      }
    }
    const used = new Map<string, number>();
    for (const l of cart) {
      const bId = l.branchId || branchId;
      if (isBranchHistorical(bId)) continue;
      const key = `${bId}:${l.productId}`;
      used.set(key, (used.get(key) || 0) + l.quantity);
    }
    for (const [key, qty] of used) {
      const [b, p] = key.split(':');
      const have = stockFor(b, p);
      if (qty > have) {
        return fail(
          `Not enough stock: ${products.find((x) => x.id === p)?.name || 'product'} has ${have}, sale needs ${qty}.`,
        );
      }
    }
    setInvalidField(null);
    return true;
  };

  const handleSave = async () => {
    if (!validate()) return;
    setSaving(true);
    try {
      const trimmedReceipt = receiptNumber.trim();
      const conflict = await findDuplicateReceipt(createClient(), trimmedReceipt, {
        excludeOrderId: order.id,
      });
      if (conflict) {
        const msg = formatDuplicateReceiptMessage(trimmedReceipt, conflict);
        setDuplicateReceiptError(msg);
        setFormError(msg);
        setInvalidField('receipt');
        return;
      }

      const createdAt =
        receiptDate === origDate
          ? order.created_at
          : buildSaleCreatedAt(receiptDate, activeBranch?.stock_cutoff_at);
      const phone =
        customer?.phones.find((p) => p.is_primary)?.phone_number ||
        customer?.phones[0]?.phone_number ||
        order.customer_phone;
      const customerName = customer?.name?.trim() || phone || order.customer_name || 'Walk-in Counter Customer';
      const scheduledIso = deliverLater ? buildScheduledTimestampEAT(scheduledDate, scheduledTime) : null;

      await updateOrder({
        order_id: order.id,
        branch_id: branchId,
        is_pos_walkin: !isDelivery,
        customer_id: customer?.id ?? (customerId === order.customer_id ? order.customer_id : null),
        receipt_number: receiptNumber.trim(),
        created_at: createdAt,
        customer_name: customerName,
        customer_phone: phone || '+254700000000',
        delivery_estate: isDelivery ? (location?.estate || manualEstate.trim() || undefined) : undefined,
        delivery_address: isDelivery ? (location?.specific_address || manualAddress.trim() || undefined) : undefined,
        rider_ids: isDelivery && riderId ? [riderId] : [],
        vehicle_plate: isDelivery ? vehiclePlate.trim().toUpperCase() || null : null,
        deliver_later: deliverLater,
        scheduled_delivery_at: scheduledIso,
        lpo_number: lpoNumber.trim().toUpperCase() || undefined,
        sale_comment: stripScheduledTag(saleComment) || undefined,
        payment_method: paymentMethod,
        payment_status: paymentStatus,
        payment_reference: paymentReference.trim().toUpperCase() || undefined,
        mpesa_transaction_id:
          paymentStatus === 'paid' && paymentMethod === 'mpesa' ? mpesaTransactionId : null,
        delivery_fee_kes: Number(order.delivery_fee_kes || 0),
        items: cart.flatMap((l) => {
          const base = {
            product_id: l.productId,
            branch_id: l.branchId || branchId,
            order_type: l.orderType,
            outgoing_brand: l.outgoingBrand,
            cylinder_size_kg: l.cylinderSizeKg,
            unit_price_kes: l.unitPrice,
          };
          if (l.orderType !== 'refill') return [{ ...base, quantity: l.quantity }];
          return groupReturns(l.returns).map((r) => ({ ...base, quantity: r.quantity, incoming_brand: r.brand }));
        }),
      });
      showSuccess(`Updated sale #${receiptNumber.trim() || order.order_number}.`);
      onClose();
      await onSaved();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not update sale record.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pos-edit-sale-title"
        tabIndex={-1}
        className="max-h-[94dvh] w-full max-w-4xl overflow-y-auto rounded-t-2xl bg-slate-50 p-3 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl outline-none sm:rounded-2xl sm:p-5"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="pos-edit-sale-title" className="text-lg font-bold text-slate-950">
              Edit sale #{order.receipt_number || order.order_number}
            </h2>
            <p className="text-xs text-slate-600">
              Ticket {order.order_number} · Stock and payment totals update atomically on save.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close edit sale modal"
            onClick={onClose}
            disabled={saving}
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg bg-white text-slate-700 hover:bg-slate-200"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-2.5">
          <PosCustomerPanel
            idPrefix="pos-edit"
            branches={activeBranches}
            branchId={branchId}
            receiptNumber={receiptNumber}
            receiptDate={receiptDate}
            maxDate={todayEAT()}
            canEditDate
            isHistorical={isHistoricalSale}
            invalidField={invalidField}
            receiptError={duplicateReceiptError}
            customers={customers}
            customer={customer}
            isDelivery={isDelivery}
            deliverLater={deliverLater}
            scheduledDate={scheduledDate}
            scheduledTime={scheduledTime}
            minScheduledDate={todayDateEAT()}
            locationId={locationId}
            riders={deliveryStaff}
            riderId={riderId}
            vehiclePlate={vehiclePlate}
            onBranch={(id) => {
              setBranchId(id);
              setCart((prev) => prev.map((l) => ({ ...l, branchId: id })));
            }}
            onReceipt={(val) => {
              setReceiptNumber(val);
              setDuplicateReceiptError('');
              if (invalidField === 'receipt' && val.trim()) setInvalidField(null);
            }}
            onDate={setReceiptDate}
            onSelect={chooseCustomer}
            onMode={handleModeChange}
            onDeliverLater={handleDeliverLaterToggle}
            onScheduledDate={(d) => {
              setScheduledDate(d);
              if (invalidField === 'scheduledDate') setInvalidField(null);
            }}
            onScheduledTime={(t) => {
              setScheduledTime(t);
              if (invalidField === 'scheduledTime') setInvalidField(null);
            }}
            onLocation={setLocationId}
            onRider={chooseRider}
            onVehicle={setVehiclePlate}
            createCustomer={createCustomer}
          />

          {!customer && (
            <div className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
              <span className="font-semibold text-slate-900">Recorded customer:</span> {order.customer_name}
              {order.customer_phone && order.customer_phone !== '+254700000000' ? ` (${order.customer_phone})` : ''}
              {isDelivery && (
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label htmlFor="pos-edit-manual-estate" className={labelClass}>
                      Delivery estate *
                    </label>
                    <input
                      id="pos-edit-manual-estate"
                      className={fieldClass}
                      value={manualEstate}
                      onChange={(e) => setManualEstate(e.target.value)}
                      placeholder="Estate"
                    />
                  </div>
                  <div>
                    <label htmlFor="pos-edit-manual-address" className={labelClass}>
                      Specific address
                    </label>
                    <input
                      id="pos-edit-manual-address"
                      className={fieldClass}
                      value={manualAddress}
                      onChange={(e) => setManualAddress(e.target.value)}
                      placeholder="House / road / gate"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {isHistoricalSale && (
            <div className="flex items-center gap-2 rounded-md border border-sky-300 bg-sky-50 px-3 py-2 text-xs text-sky-950">
              <Clock className="h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" />
              <span>
                <strong>Past-date sale</strong> (before {formatCutoffLabel(activeBranch?.stock_cutoff_at)} EAT): live
                stock is not affected.
              </span>
            </div>
          )}

          <div className="space-y-2 rounded-md border border-slate-300 bg-white p-2.5">
            <PosProductSearch
              idPrefix="pos-edit"
              products={products}
              inventory={inventory}
              branchId={branchId}
              inCart={inCart}
              isHistorical={isHistoricalSale}
              inputRef={searchRef}
              onPick={addProduct}
            />
            <PosCartTable
              lines={cart}
              products={products}
              branches={activeBranches}
              availableFor={(line) => Math.max(0, stockFor(line.branchId, line.productId) - reservedByOthers(line))}
              isHistoricalFor={(line) => isBranchHistorical(line.branchId || branchId)}
              onChange={updateLine}
              onRemove={removeLine}
            />
            <div className="flex items-baseline justify-between pt-1 text-xs text-slate-700">
              <span>
                {cart.length} {cart.length === 1 ? 'line' : 'lines'} · {units} {units === 1 ? 'unit' : 'units'}
              </span>
              <span className="text-base font-bold tabular-nums text-slate-950">Total {formatKES(total)}</span>
            </div>
          </div>

          {/* Payment & Notes */}
          <div className="grid grid-cols-1 gap-2.5 rounded-md border border-slate-300 bg-white p-3 md:grid-cols-2">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className={labelClass}>Payment status</span>
                <div role="group" aria-label="Payment status" className="grid min-h-[40px] grid-cols-2 rounded-md bg-slate-100 p-0.5">
                  <button
                    type="button"
                    aria-pressed={paymentStatus === 'paid'}
                    onClick={() => setPaymentStatus('paid')}
                    className={`rounded px-3 text-xs font-semibold transition ${
                      paymentStatus === 'paid' ? 'bg-emerald-700 text-white' : 'text-slate-700'
                    }`}
                  >
                    Paid
                  </button>
                  <button
                    type="button"
                    aria-pressed={paymentStatus === 'pending'}
                    onClick={() => {
                      setPaymentStatus('pending');
                      setMpesaTransactionId(null);
                    }}
                    className={`rounded px-3 text-xs font-semibold transition ${
                      paymentStatus === 'pending' ? 'bg-rose-700 text-white' : 'text-slate-700'
                    }`}
                  >
                    Unpaid
                  </button>
                </div>
              </div>

              <div>
                <span className={labelClass}>Payment method</span>
                <div role="group" aria-label="Payment method" className="flex flex-wrap gap-1.5">
                  {PAYMENT_METHODS.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      aria-pressed={paymentMethod === m.value}
                      onClick={() => {
                        setPaymentMethod(m.value);
                        if (m.value !== 'mpesa') setMpesaTransactionId(null);
                      }}
                      className={`min-h-[44px] rounded-md px-3 text-xs font-semibold transition md:min-h-[34px] ${
                        paymentMethod === m.value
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
                <label htmlFor="pos-edit-pay-ref" className={labelClass}>
                  Payment reference
                </label>
                <input
                  id="pos-edit-pay-ref"
                  autoCapitalize="characters"
                  className={`${fieldClass} uppercase font-mono`}
                  value={paymentReference}
                  onChange={(e) => {
                    setPaymentReference(e.target.value);
                    setMpesaTransactionId(null);
                  }}
                  placeholder="M-Pesa / Bank / Cheque ref"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div>
                <label htmlFor="pos-edit-lpo" className={labelClass}>
                  LPO / PO
                </label>
                <input
                  id="pos-edit-lpo"
                  autoCapitalize="characters"
                  className={`${fieldClass} uppercase`}
                  value={lpoNumber}
                  onChange={(e) => setLpoNumber(e.target.value)}
                  placeholder="Optional"
                />
              </div>
              <div>
                <label htmlFor="pos-edit-comment" className={labelClass}>
                  Sale comment
                </label>
                <input
                  id="pos-edit-comment"
                  className={fieldClass}
                  value={saleComment}
                  onChange={(e) => setSaleComment(e.target.value)}
                  placeholder="Optional"
                />
              </div>

              {paymentStatus === 'paid' && paymentMethod === 'mpesa' && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-2">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1 text-xs font-semibold text-emerald-950">
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                      Incoming M-Pesa Till ({mpesaCandidates.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => void loadUnmatchedMpesa()}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded border border-emerald-300 bg-white px-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${loadingMpesa ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden="true" />
                      Refresh
                    </button>
                  </div>
                  {mpesaError ? (
                    <p className="text-xs text-red-700">{mpesaError}</p>
                  ) : mpesaCandidates.length === 0 ? (
                    <p className="text-xs text-slate-600">No unmatched till payments available.</p>
                  ) : (
                    <div className="max-h-32 space-y-1 overflow-y-auto">
                      {mpesaCandidates.slice(0, 5).map((tx) => {
                        const selected = mpesaTransactionId === tx.id;
                        return (
                          <button
                            key={tx.id}
                            type="button"
                            onClick={() => {
                              if (selected) {
                                setMpesaTransactionId(null);
                              } else {
                                setMpesaTransactionId(tx.id);
                                setPaymentReference(tx.trans_id);
                              }
                            }}
                            className={`flex min-h-[40px] w-full items-center justify-between gap-2 rounded border px-2 py-1 text-left text-xs ${
                              selected
                                ? 'border-emerald-700 bg-emerald-100 font-semibold'
                                : 'border-slate-200 bg-white hover:bg-emerald-50'
                            }`}
                          >
                            <span className="flex items-center gap-1 truncate font-mono text-slate-950">
                              {selected && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />}
                              {tx.trans_id} · {tx.payer_name || tx.msisdn || 'Customer'}
                            </span>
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
          </div>

          {formError && (
            <p role="alert" className="flex items-center gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {formError}
            </p>
          )}

          <div className="flex gap-2 pt-1">
            <Button type="button" variant="outline" className="flex-1" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="button" className="flex-1" onClick={() => void handleSave()} isLoading={saving} disabled={saving}>
              <Save className="h-4 w-4" aria-hidden="true" />
              Save changes
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
