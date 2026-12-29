'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  FileText,
  MessageCircle,
  MessageSquare,
  Package,
  Printer,
  RotateCcw,
  Wallet,
  X,
} from 'lucide-react';
import type { Branch, BranchInventory, Customer, DeliveryStatus, OrderType, PaymentMethod, PaymentStatus, Product, StaffProfile } from '@/types';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { findDuplicateReceipt, formatDuplicateReceiptMessage } from '@/lib/receipt-check';
import { formatKES, normalizeKenyanPhone } from '@/lib/formatters';
import {
  buildDeliveryNotificationMessage,
  buildDeliverySmsUrl,
  buildDeliveryWhatsAppUrl,
  buildScheduledTimestampEAT,
  defaultScheduledSlotEAT,
  formatScheduledDeliveryEAT,
  todayDateEAT,
} from '@/lib/scheduled-delivery';
import { buildSaleCreatedAt, formatCutoffLabel, isDateBeforeStockCutoff } from '@/lib/stock-cutoff';
import { fieldClass, labelClass } from './pos-ui';
import { groupReturns, resizeReturns } from './pos-logic';
import { PosCartTable, newLine, type PosLine } from './pos-cart-line';
import { PosCustomerPanel, type InvalidPosField } from './pos-customer-panel';
import { PosPaymentModal, type PosPayment } from './pos-payment-modal';
import { PosProductSearch } from './pos-product-search';
import { PosQuickPick } from './pos-quick-pick';
import { useModalDialog } from './use-modal-dialog';

export type { PosLine };

export interface PosSaleSubmission {
  client_request_id: string;
  branch_id: string;
  is_pos_walkin: boolean;
  customer_id: string | null;
  receipt_number: string;
  created_at: string;
  customer_name: string;
  customer_phone: string;
  delivery_estate?: string;
  delivery_address?: string;
  rider_ids: string[];
  vehicle_plate?: string | null;
  deliver_later: boolean;
  scheduled_delivery_at?: string | null;
  lpo_number?: string;
  sale_comment?: string;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  payment_reference?: string;
  mpesa_transaction_id?: string | null;
  delivery_fee_kes: number;
  items: Array<{
    product_id: string;
    branch_id: string;
    order_type: OrderType;
    outgoing_brand: string;
    incoming_brand?: string;
    cylinder_size_kg: number | null;
    quantity: number;
    unit_price_kes: number;
  }>;
}

export interface CompletedSaleSummary {
  orderId: string;
  orderNumber: string;
  receiptNumber: string;
  totalKes: number;
  paidKes: number;
  changeKes: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paymentReference?: string;
  customerName: string;
  customerPhone?: string;
  branchName: string;
  createdAt: string;
  isDelivery: boolean;
  deliveryStatus: DeliveryStatus;
  deliverLater: boolean;
  scheduledDeliveryAt?: string | null;
  deliveryEstate?: string | null;
  deliveryAddress?: string | null;
  assigneeName?: string | null;
  assigneePhone?: string | null;
  saleComment?: string | null;
  items: Array<{
    name: string;
    quantity: number;
    orderType: OrderType;
    subtotalKes: number;
  }>;
}

interface PosDraft {
  branchId: string;
  receiptDate: string;
  receiptNumber: string;
  isDelivery: boolean;
  deliverLater: boolean;
  scheduledDate: string;
  scheduledTime: string;
  customerId: string | null;
  locationId: string;
  riderId: string;
  vehiclePlate: string;
  lpoNumber: string;
  saleComment: string;
  cart: PosLine[];
}

interface PosWorkspaceProps {
  branches: Branch[];
  products: Product[];
  inventory: BranchInventory[];
  customers: Customer[];
  staffList: StaffProfile[];
  currentUser: StaffProfile;
  createCustomer: (name: string, phone: string, estate: string, address?: string) => Promise<Customer>;
  onSubmit: (sale: PosSaleSubmission, meta: { paidKes: number; changeKes: number; branchName: string; summaryItems: CompletedSaleSummary['items'] }) => Promise<void>;
  isSubmitting: boolean;
  completedSale: CompletedSaleSummary | null;
  onStartNextSale: () => void;
  onNotifyAssignee?: (orderId: string) => Promise<void> | void;
  onCartCountChange?: (count: number) => void;
}

const today = () => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};
const defaultLocation = (c: Customer) => (c.locations.find((l) => l.is_default) || c.locations[0])?.id || '';

export function PosWorkspace({
  branches,
  products,
  inventory,
  customers,
  staffList,
  currentUser,
  createCustomer,
  onSubmit,
  isSubmitting,
  completedSale,
  onStartNextSale,
  onNotifyAssignee,
  onCartCountChange,
}: PosWorkspaceProps) {
  const activeBranches = useMemo(() => branches.filter((b) => b.is_active !== false), [branches]);
  const defaultBranchId = useMemo(
    () => activeBranches.find((b) => b.id === currentUser.branch_id)?.id || activeBranches[0]?.id || '',
    [activeBranches, currentUser.branch_id],
  );
  const draftKey = `gwg_pos_draft_${currentUser.id}`;

  const [branchId, setBranchId] = useState(defaultBranchId);
  const effectiveBranchId = useMemo(
    () => (activeBranches.some((b) => b.id === branchId) ? branchId : defaultBranchId),
    [activeBranches, branchId, defaultBranchId],
  );
  const [receiptDate, setReceiptDate] = useState(today);
  const [receiptNumber, setReceiptNumber] = useState('');
  const [isDelivery, setIsDelivery] = useState(true);
  const [deliverLater, setDeliverLater] = useState(false);
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [draftCustomerId, setDraftCustomerId] = useState<string | null>(null);
  const [locationId, setLocationId] = useState('');
  const [riderId, setRiderId] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [lpoNumber, setLpoNumber] = useState('');
  const [saleComment, setSaleComment] = useState('');
  const [cart, setCart] = useState<PosLine[]>([]);
  const [showPayment, setShowPayment] = useState(false);
  const [showInvoiceConfirm, setShowInvoiceConfirm] = useState(false);
  const [formError, setFormError] = useState('');
  const [invalidField, setInvalidField] = useState<InvalidPosField>(null);
  const [duplicateReceiptError, setDuplicateReceiptError] = useState('');
  const [checkingReceipt, setCheckingReceipt] = useState(false);
  const [notifiedOrderId, setNotifiedOrderId] = useState<string | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
  const [lastRemoved, setLastRemoved] = useState<{ line: PosLine; index: number } | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [draftHydrated, setDraftHydrated] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);
  const invoiceDialogRef = useRef<HTMLDivElement>(null);
  const requestIdRef = useRef<string>(crypto.randomUUID());
  const prefilledCustomerRef = useRef(false);
  const undoTimerRef = useRef<number | null>(null);

  useModalDialog(showInvoiceConfirm, () => setShowInvoiceConfirm(false), invoiceDialogRef);

  useEffect(() => {
    setDuplicateReceiptError('');
    const trimmed = receiptNumber.trim();
    if (completedSale || !/^\d+$/.test(trimmed)) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const conflict = await findDuplicateReceipt(createClient(), trimmed, {
          clientRequestId: requestIdRef.current,
        });
        if (active && conflict) {
          setDuplicateReceiptError(formatDuplicateReceiptMessage(trimmed, conflict));
        }
      } catch {
        // Ignore passive check errors; blocking check runs on Charge/Invoice.
      }
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [receiptNumber, completedSale]);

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
  const canEditDate = ['admin', 'director', 'operator'].includes(currentUser.role);
  const total = cart.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);
  const units = cart.reduce((sum, l) => sum + l.quantity, 0);
  const inCart = useMemo(() => new Set(cart.map((l) => l.productId)), [cart]);
  const cartQtyByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of cart) {
      map.set(l.productId, (map.get(l.productId) || 0) + l.quantity);
    }
    return map;
  }, [cart]);

  useEffect(() => {
    onCartCountChange?.(units);
  }, [units, onCartCountChange]);

  // Hydrate saved draft once on mount
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(draftKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PosDraft>;
        if (parsed.branchId) setBranchId(parsed.branchId);
        if (parsed.receiptDate) setReceiptDate(parsed.receiptDate);
        if (typeof parsed.receiptNumber === 'string') setReceiptNumber(parsed.receiptNumber.replace(/\D/g, ''));
        const hasDraftContent = Boolean(
          parsed.receiptNumber ||
            parsed.customerId ||
            parsed.riderId ||
            parsed.lpoNumber ||
            parsed.saleComment ||
            parsed.deliverLater ||
            (Array.isArray(parsed.cart) && parsed.cart.length > 0),
        );
        if (hasDraftContent && typeof parsed.isDelivery === 'boolean') setIsDelivery(parsed.isDelivery);
        if (typeof parsed.deliverLater === 'boolean') {
          setDeliverLater(parsed.deliverLater);
          if (parsed.deliverLater) setIsDelivery(true);
        }
        if (typeof parsed.scheduledDate === 'string') setScheduledDate(parsed.scheduledDate);
        if (typeof parsed.scheduledTime === 'string') setScheduledTime(parsed.scheduledTime);
        if (parsed.customerId) setDraftCustomerId(parsed.customerId);
        if (parsed.locationId) setLocationId(parsed.locationId);
        if (parsed.riderId) setRiderId(parsed.riderId);
        if (parsed.vehiclePlate) setVehiclePlate(parsed.vehiclePlate);
        if (parsed.lpoNumber) setLpoNumber(parsed.lpoNumber);
        if (parsed.saleComment) setSaleComment(parsed.saleComment);
        if (Array.isArray(parsed.cart)) setCart(parsed.cart);
      }
    } catch {
      // Ignore corrupt sessionStorage
    } finally {
      setDraftHydrated(true);
    }
  }, [draftKey]);

  // Re-attach customer object once customers load from StoreProvider
  useEffect(() => {
    if (!draftCustomerId || customer || customers.length === 0) return;
    const match = customers.find((c) => c.id === draftCustomerId);
    if (match) {
      setCustomer(match);
      setLocationId((prev) => prev || defaultLocation(match));
      setDraftCustomerId(null);
    }
  }, [draftCustomerId, customer, customers]);

  // Save draft whenever form state changes (after initial hydration)
  useEffect(() => {
    if (!draftHydrated || completedSale) return;
    try {
      const draft: PosDraft = {
        branchId: effectiveBranchId,
        receiptDate,
        receiptNumber,
        isDelivery,
        deliverLater,
        scheduledDate,
        scheduledTime,
        customerId: customer?.id ?? draftCustomerId,
        locationId,
        riderId,
        vehiclePlate,
        lpoNumber,
        saleComment,
        cart,
      };
      window.sessionStorage.setItem(draftKey, JSON.stringify(draft));
    } catch {
      // Ignore storage quota errors
    }
  }, [
    draftHydrated,
    completedSale,
    draftKey,
    effectiveBranchId,
    receiptDate,
    receiptNumber,
    isDelivery,
    deliverLater,
    scheduledDate,
    scheduledTime,
    customer,
    draftCustomerId,
    locationId,
    riderId,
    vehiclePlate,
    lpoNumber,
    saleComment,
    cart,
  ]);

  // Clear saved draft as soon as a sale completes
  useEffect(() => {
    if (!completedSale) return;
    try {
      window.sessionStorage.removeItem(draftKey);
    } catch {
      // ignore
    }
    setShowPayment(false);
    setShowInvoiceConfirm(false);
  }, [completedSale, draftKey]);

  useEffect(() => {
    if (!effectiveBranchId) return;
    if (branchId !== effectiveBranchId) {
      setBranchId(effectiveBranchId);
    }
    setCart((prev) => {
      const needsFix = prev.some((l) => !l.branchId || !activeBranches.some((b) => b.id === l.branchId));
      if (!needsFix) return prev;
      return prev.map((l) =>
        !l.branchId || !activeBranches.some((b) => b.id === l.branchId) ? { ...l, branchId: effectiveBranchId } : l,
      );
    });
  }, [effectiveBranchId, branchId, activeBranches]);

  const chooseCustomer = (next: Customer | null) => {
    setCustomer(next);
    setDraftCustomerId(null);
    setLocationId(next ? defaultLocation(next) : '');
    setFormError('');
    setInvalidField(null);
  };

  useEffect(() => {
    if (prefilledCustomerRef.current || customers.length === 0) return;
    const id = new URLSearchParams(window.location.search).get('customerId');
    if (!id) {
      prefilledCustomerRef.current = true;
      return;
    }
    const match = customers.find((c) => c.id === id);
    if (match) {
      prefilledCustomerRef.current = true;
      chooseCustomer(match);
    }
  }, [customers]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const stockFor = (branch: string, productId: string) =>
    inventory.find((r) => r.branch_id === branch && r.product_id === productId)?.full_units ?? 0;
  const reservedByOthers = (line: PosLine) =>
    cart
      .filter((o) => o.id !== line.id && o.productId === line.productId && o.branchId === line.branchId)
      .reduce((s, o) => s + o.quantity, 0);

  const addProduct = (product: Product) => {
    setFormError('');
    setInvalidField(null);
    requestIdRef.current = crypto.randomUUID();
    setCart((prev) => {
      const existing = prev.find((l) => l.productId === product.id && l.branchId === effectiveBranchId);
      if (!existing) {
        setLiveAnnouncement(`Added ${product.name} to sale.`);
        return [...prev, newLine(product, effectiveBranchId)];
      }
      const quantity = existing.quantity + 1;
      setLiveAnnouncement(`Updated ${product.name} quantity to ${quantity}.`);
      return prev.map((l) =>
        l.id === existing.id
          ? { ...l, quantity, returns: l.orderType === 'refill' ? resizeReturns(l.returns, quantity, l.outgoingBrand) : [] }
          : l,
      );
    });
  };

  const updateLine = (id: string, patch: Partial<PosLine>) => {
    requestIdRef.current = crypto.randomUUID();
    setCart((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const removeLine = (id: string) => {
    requestIdRef.current = crypto.randomUUID();
    const index = cart.findIndex((l) => l.id === id);
    const removed = index >= 0 ? cart[index] : null;
    setCart((prev) => prev.filter((l) => l.id !== id));
    if (removed) {
      setLastRemoved({ line: removed, index });
      setLiveAnnouncement(`Removed ${removed.productName} from sale.`);
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = window.setTimeout(() => setLastRemoved(null), 6000);
    }
  };

  const undoRemove = () => {
    if (!lastRemoved) return;
    requestIdRef.current = crypto.randomUUID();
    setCart((prev) => {
      const copy = [...prev];
      copy.splice(Math.min(lastRemoved.index, copy.length), 0, lastRemoved.line);
      return copy;
    });
    setLiveAnnouncement(`Restored ${lastRemoved.line.productName} to sale.`);
    setLastRemoved(null);
  };

  const changeBranch = (id: string) => {
    requestIdRef.current = crypto.randomUUID();
    setFormError('');
    setBranchId(id);
    setCart((prev) => prev.map((l) => ({ ...l, branchId: id })));
  };

  const chooseRider = (id: string) => {
    setRiderId(id);
    setInvalidField((prev) => (prev === 'rider' ? null : prev));
    const plate = deliveryStaff.find((r) => r.id === id)?.vehicle_plate;
    setVehiclePlate(plate || '');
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
  const activeBranch = useMemo(
    () => activeBranches.find((b) => b.id === effectiveBranchId),
    [activeBranches, effectiveBranchId],
  );
  const isBranchHistorical = (bId: string) => {
    const branch = activeBranches.find((b) => b.id === bId);
    return isDateBeforeStockCutoff(receiptDate, branch?.stock_cutoff_at);
  };
  const isHistoricalSale = isDateBeforeStockCutoff(receiptDate, activeBranch?.stock_cutoff_at);

  const focusField = (field: InvalidPosField) => {
    const idMap: Record<Exclude<InvalidPosField, null>, string> = {
      receipt: 'pos-receipt',
      customer: 'pos-customer-search',
      location: 'pos-delivery-location',
      rider: 'pos-delivery-rider',
      scheduledDate: 'pos-scheduled-date',
      scheduledTime: 'pos-scheduled-time',
    };
    const el = field ? document.getElementById(idMap[field]) : null;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (typeof (el as HTMLElement).focus === 'function') {
        (el as HTMLElement).focus({ preventScroll: true });
      }
    }
  };

  const validate = (needCustomer = false) => {
    const fail = (msg: string, field: InvalidPosField = null) => {
      setFormError(msg);
      setInvalidField(field);
      if (field) focusField(field);
      return false;
    };
    if (!effectiveBranchId) return fail('Select a branch.');
    if (!cart.length) return fail('Add at least one product.');
    const trimmedReceipt = receiptNumber.trim();
    if (!trimmedReceipt) return fail('Receipt number is required.', 'receipt');
    if (!/^\d+$/.test(trimmedReceipt)) return fail('Receipt number must contain digits only.', 'receipt');
    if (needCustomer && !customer) return fail('Select a customer to create an invoice.', 'customer');
    if (isDelivery) {
      if (!customer) return fail('Select a customer for delivery.', 'customer');
      if (!location) return fail('This customer has no saved delivery location.', 'location');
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
      const lineBranch = l.branchId || effectiveBranchId;
      if (isBranchHistorical(lineBranch)) continue;
      const key = `${lineBranch}:${l.productId}`;
      used.set(key, (used.get(key) || 0) + l.quantity);
    }
    for (const [key, qty] of used) {
      const [b, p] = key.split(':');
      const have = stockFor(b, p);
      if (qty > have) {
        return fail(`Not enough stock: ${products.find((x) => x.id === p)?.name || 'product'} has ${have}, sale needs ${qty}.`);
      }
    }
    setInvalidField(null);
    return true;
  };

  const buildSubmission = (payment: Pick<PosPayment, 'method' | 'status' | 'reference' | 'mpesaTransactionId'>): PosSaleSubmission => {
    const createdAt = buildSaleCreatedAt(receiptDate, activeBranch?.stock_cutoff_at);
    const phone = customer?.phones.find((p) => p.is_primary)?.phone_number || customer?.phones[0]?.phone_number;
    const normalizedPlate = vehiclePlate.trim().toUpperCase();
    const normalizedLpo = lpoNumber.trim().toUpperCase();
    const scheduledIso = deliverLater ? buildScheduledTimestampEAT(scheduledDate, scheduledTime) : null;
    return {
      client_request_id: requestIdRef.current,
      branch_id: effectiveBranchId,
      is_pos_walkin: !isDelivery,
      customer_id: customer?.id || null,
      receipt_number: receiptNumber.trim(),
      created_at: createdAt,
      customer_name: customer?.name?.trim() || phone || 'Walk-in Counter Customer',
      customer_phone: phone || '+254700000000',
      delivery_estate: isDelivery ? location?.estate : undefined,
      delivery_address: isDelivery ? location?.specific_address || undefined : undefined,
      rider_ids: isDelivery && riderId ? [riderId] : [],
      vehicle_plate: isDelivery ? normalizedPlate || null : null,
      deliver_later: deliverLater,
      scheduled_delivery_at: scheduledIso,
      lpo_number: normalizedLpo || undefined,
      sale_comment: saleComment.trim() || undefined,
      payment_method: payment.method,
      payment_status: payment.status,
      payment_reference: payment.reference,
      mpesa_transaction_id: payment.mpesaTransactionId || null,
      delivery_fee_kes: 0,
      items: cart.flatMap((l) => {
        const base = {
          product_id: l.productId,
          branch_id: l.branchId || effectiveBranchId,
          order_type: l.orderType,
          outgoing_brand: l.outgoingBrand,
          cylinder_size_kg: l.cylinderSizeKg,
          unit_price_kes: l.unitPrice,
        };
        if (l.orderType !== 'refill') return [{ ...base, quantity: l.quantity }];
        return groupReturns(l.returns).map((r) => ({ ...base, quantity: r.quantity, incoming_brand: r.brand }));
      }),
    };
  };

  const summaryItems: CompletedSaleSummary['items'] = cart.map((l) => ({
    name: l.productName,
    quantity: l.quantity,
    orderType: l.orderType,
    subtotalKes: l.quantity * l.unitPrice,
  }));

  const submitWithMeta = async (payment: PosPayment) => {
    const submission = buildSubmission(payment);
    await onSubmit(submission, {
      paidKes: payment.paidKes,
      changeKes: payment.changeKes,
      branchName: activeBranch?.name || 'Station',
      summaryItems,
    });
  };

  const verifyUniqueReceipt = async (): Promise<boolean> => {
    const trimmed = receiptNumber.trim();
    setCheckingReceipt(true);
    try {
      const conflict = await findDuplicateReceipt(createClient(), trimmed, {
        clientRequestId: requestIdRef.current,
      });
      if (conflict) {
        const msg = formatDuplicateReceiptMessage(trimmed, conflict);
        setDuplicateReceiptError(msg);
        setFormError(msg);
        setInvalidField('receipt');
        focusField('receipt');
        return false;
      }
      setDuplicateReceiptError('');
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not verify receipt number uniqueness.';
      setFormError(msg);
      setInvalidField('receipt');
      focusField('receipt');
      return false;
    } finally {
      setCheckingReceipt(false);
    }
  };

  const openPayment = async () => {
    if (!validate()) return;
    if (!(await verifyUniqueReceipt())) return;
    setShowPayment(true);
  };
  const requestInvoice = async () => {
    if (!validate(true)) return;
    if (!(await verifyUniqueReceipt())) return;
    setShowInvoiceConfirm(true);
  };
  const confirmInvoice = async () => {
    setShowInvoiceConfirm(false);
    await submitWithMeta({ method: 'cash', status: 'pending', paidKes: 0, changeKes: 0 });
  };

  const resetSale = () => {
    requestIdRef.current = crypto.randomUUID();
    setCart([]);
    setCustomer(null);
    setDraftCustomerId(null);
    setLocationId('');
    setIsDelivery(true);
    setDeliverLater(false);
    setScheduledDate('');
    setScheduledTime('');
    setRiderId('');
    setVehiclePlate('');
    setReceiptNumber('');
    setLpoNumber('');
    setSaleComment('');
    setFormError('');
    setInvalidField(null);
    setDuplicateReceiptError('');
    setNotifiedOrderId(null);
    setCopiedOrderId(null);
    setLastRemoved(null);
    setShowPayment(false);
    setShowInvoiceConfirm(false);
    try {
      window.sessionStorage.removeItem(draftKey);
    } catch {
      // ignore
    }
    onStartNextSale();
  };

  if (completedSale) {
    const waLines = [
      `*GATEWAY GAS RECEIPT*`,
      `Branch: ${completedSale.branchName}`,
      `Receipt #: ${completedSale.receiptNumber || completedSale.orderNumber}`,
      `Ticket #: ${completedSale.orderNumber}`,
      `Customer: ${completedSale.customerName}`,
      ...completedSale.items.map((it) => `- ${it.quantity}x ${it.name} (${it.orderType}): ${formatKES(it.subtotalKes)}`),
      `Total: ${formatKES(completedSale.totalKes)}`,
      completedSale.paymentStatus === 'paid'
        ? `Paid (${completedSale.paymentMethod.toUpperCase()}): ${formatKES(completedSale.paidKes)}`
        : `Status: UNPAID INVOICE`,
      ...(completedSale.changeKes > 0 ? [`Change: ${formatKES(completedSale.changeKes)}`] : []),
      ...(completedSale.paymentReference ? [`Ref: ${completedSale.paymentReference}`] : []),
    ].join('\n');
    const waDigits =
      completedSale.customerPhone && completedSale.customerPhone !== '+254700000000'
        ? normalizeKenyanPhone(completedSale.customerPhone).replace(/\D/g, '')
        : '';
    const waUrl = waDigits
      ? `https://wa.me/${waDigits}?text=${encodeURIComponent(waLines)}`
      : `https://wa.me/?text=${encodeURIComponent(waLines)}`;

    const notifyPayload = completedSale.deliverLater
      ? {
          assigneeName: completedSale.assigneeName,
          scheduledDeliveryAt: completedSale.scheduledDeliveryAt,
          receiptNumber: completedSale.receiptNumber,
          orderNumber: completedSale.orderNumber,
          customerName: completedSale.customerName,
          customerPhone: completedSale.customerPhone,
          deliveryEstate: completedSale.deliveryEstate,
          deliveryAddress: completedSale.deliveryAddress,
          branchName: completedSale.branchName,
          items: completedSale.items.map((it) => ({
            name: it.name,
            quantity: it.quantity,
            orderType: it.orderType,
          })),
          totalKes: completedSale.totalKes,
          paymentStatus: completedSale.paymentStatus,
          paymentMethod: completedSale.paymentMethod,
          comment: completedSale.saleComment,
        }
      : null;
    const riderWaUrl = notifyPayload ? buildDeliveryWhatsAppUrl(completedSale.assigneePhone, notifyPayload) : null;
    const riderSmsUrl = notifyPayload ? buildDeliverySmsUrl(completedSale.assigneePhone, notifyPayload) : null;
    const scheduledLabel = formatScheduledDeliveryEAT(completedSale.scheduledDeliveryAt);
    const hasNotified = notifiedOrderId === completedSale.orderId;
    const hasCopied = copiedOrderId === completedSale.orderId;

    const handleNotifyClick = () => {
      setNotifiedOrderId(completedSale.orderId);
      if (onNotifyAssignee) {
        void onNotifyAssignee(completedSale.orderId);
      }
    };

    const handleCopyAlert = async () => {
      if (!notifyPayload) return;
      try {
        await navigator.clipboard.writeText(buildDeliveryNotificationMessage(notifyPayload));
        setCopiedOrderId(completedSale.orderId);
        window.setTimeout(() => setCopiedOrderId((prev) => (prev === completedSale.orderId ? null : prev)), 2500);
      } catch {
        // Ignore clipboard errors in restricted browsers
      }
    };

    return (
      <>
        <div className="fixed inset-0 z-[9999] hidden bg-white p-4 font-mono text-xs text-black print:block">
          <div className="mx-auto max-w-[320px] space-y-2 border-b border-dashed pb-4">
            <div className="text-center">
              <div className="text-sm font-bold">GATEWAY GAS NAIROBI</div>
              <div className="text-[10px]">CUSTOMER SALES RECEIPT</div>
              <div className="text-[10px]">================================</div>
            </div>
            <div>
              <div>Branch: {completedSale.branchName}</div>
              <div>Receipt #: {completedSale.receiptNumber || completedSale.orderNumber}</div>
              <div>Ticket #: {completedSale.orderNumber}</div>
              <div>Date: {new Date(completedSale.createdAt).toLocaleString('en-KE')}</div>
              <div>Customer: {completedSale.customerName}</div>
              {completedSale.customerPhone && completedSale.customerPhone !== '+254700000000' && (
                <div>Phone: {completedSale.customerPhone}</div>
              )}
              {completedSale.deliverLater && scheduledLabel && (
                <div>Scheduled Delivery: {scheduledLabel} EAT</div>
              )}
            </div>
            <div className="space-y-1 border-t border-dashed pt-2">
              {completedSale.items.map((it, idx) => (
                <div key={idx} className="flex justify-between gap-2">
                  <span>
                    {it.quantity}x {it.name} ({it.orderType})
                  </span>
                  <span>{formatKES(it.subtotalKes)}</span>
                </div>
              ))}
            </div>
            <div className="space-y-1 border-t border-dashed pt-2">
              <div className="flex justify-between font-bold">
                <span>TOTAL:</span>
                <span>{formatKES(completedSale.totalKes)}</span>
              </div>
              <div>
                Status:{' '}
                {completedSale.paymentStatus === 'paid'
                  ? `PAID (${completedSale.paymentMethod.toUpperCase()})`
                  : 'UNPAID INVOICE'}
              </div>
              {completedSale.paidKes > 0 && <div>Paid: {formatKES(completedSale.paidKes)}</div>}
              {completedSale.changeKes > 0 && <div>Change: {formatKES(completedSale.changeKes)}</div>}
              {completedSale.paymentReference && <div>Ref: {completedSale.paymentReference}</div>}
            </div>
            <div className="pt-3 text-center text-[10px]">Thank you for choosing Gateway Gas</div>
          </div>
        </div>

        <div className="mx-auto mt-4 max-w-md px-3 pb-28 print:hidden">
          <div className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="text-center">
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
              </div>
              <h2 className="text-xl font-bold text-slate-950">Sale recorded</h2>
              <p className="mt-1 text-sm text-slate-600">
                Receipt <strong className="font-mono text-slate-950">#{completedSale.receiptNumber}</strong> · Ticket{' '}
                <strong className="font-mono text-emerald-700">{completedSale.orderNumber}</strong>
              </p>
            </div>

            {completedSale.changeKes > 0 && (
              <div className="mt-4 rounded-xl border border-sky-300 bg-sky-50 px-4 py-3 text-center">
                <p className="text-xs font-semibold uppercase tracking-wide text-sky-900">Change due to customer</p>
                <p className="mt-0.5 text-3xl font-extrabold tabular-nums text-sky-950">
                  {formatKES(completedSale.changeKes)}
                </p>
              </div>
            )}

            <dl className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-600">Customer</dt>
                <dd className="font-semibold text-slate-950">{completedSale.customerName}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-600">Sale total</dt>
                <dd className="font-bold tabular-nums text-slate-950">{formatKES(completedSale.totalKes)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-600">Payment</dt>
                <dd className="font-semibold text-slate-950">
                  {completedSale.paymentStatus === 'paid'
                    ? `Paid · ${completedSale.paymentMethod.toUpperCase()}`
                    : completedSale.paidKes > 0
                      ? `Partial (${formatKES(completedSale.paidKes)})`
                      : 'Unpaid Invoice'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-600">Delivery</dt>
                <dd className={completedSale.deliverLater ? 'text-right font-semibold text-amber-800' : 'font-semibold text-emerald-800'}>
                  {completedSale.deliverLater
                    ? scheduledLabel
                      ? `Scheduled · ${scheduledLabel} EAT`
                      : 'To be delivered later'
                    : 'Delivered'}
                </dd>
              </div>
              {completedSale.paymentReference && (
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600">Reference</dt>
                  <dd className="max-w-[60%] truncate font-mono text-xs font-semibold text-slate-800">
                    {completedSale.paymentReference}
                  </dd>
                </div>
              )}
            </dl>

            {completedSale.deliverLater && riderWaUrl && (
              <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-left">
                <div className="flex items-start gap-2">
                  <CalendarClock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-amber-950">Notify delivery person</p>
                    <p className="mt-0.5 text-xs text-amber-900">
                      Assigned to <strong>{completedSale.assigneeName || 'Delivery staff'}</strong>
                      {scheduledLabel ? ` for ${scheduledLabel} EAT` : ''}.
                      {completedSale.deliveryEstate ? ` Location: ${completedSale.deliveryEstate}.` : ''}
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  <a
                    href={riderWaUrl}
                    target="_blank"
                    rel="noreferrer"
                    onClick={handleNotifyClick}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Notify via WhatsApp
                  </a>
                  {riderSmsUrl && (
                    <a
                      href={riderSmsUrl}
                      onClick={handleNotifyClick}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 text-xs font-semibold text-amber-950 hover:bg-amber-100"
                    >
                      <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Send SMS
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyAlert()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 text-xs font-semibold text-amber-950 hover:bg-amber-100"
                  >
                    {hasCopied ? <Check className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" /> : <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />}
                    {hasCopied ? 'Copied!' : 'Copy alert'}
                  </button>
                </div>

                {hasNotified && (
                  <p className="mt-2 text-xs font-semibold text-emerald-800">
                    Notification opened for {completedSale.assigneeName || 'delivery person'}.
                  </p>
                )}
                {!completedSale.assigneePhone && (
                  <p className="mt-2 text-[11px] text-amber-900">
                    No phone number is saved on this staff profile — WhatsApp will let you pick their contact.
                  </p>
                )}
              </div>
            )}

            <div className="mt-4 grid grid-cols-2 gap-2">
              <a
                href={waUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-sm font-semibold text-emerald-900 hover:bg-emerald-100"
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                {completedSale.deliverLater ? 'WhatsApp receipt' : 'WhatsApp'}
              </a>
              <Button type="button" variant="outline" size="md" onClick={() => window.print()}>
                <Printer className="h-4 w-4" aria-hidden="true" />
                Print
              </Button>
            </div>

            <Button autoFocus size="lg" className="mt-3 w-full" onClick={resetSale}>
              New sale
            </Button>
          </div>
        </div>
      </>
    );
  }

  const canCharge = cart.length > 0 && !isSubmitting && !checkingReceipt;
  const scheduledSidebarIso = deliverLater ? buildScheduledTimestampEAT(scheduledDate, scheduledTime) : null;
  const actions = (
    <div className="flex gap-2">
      {customer && (
        <Button
          type="button"
          variant="outline"
          size="md"
          onClick={requestInvoice}
          isLoading={isSubmitting}
          disabled={!canCharge}
          aria-label="Save as invoice, pay later"
        >
          <FileText className="h-4 w-4" aria-hidden="true" />
          <span>Invoice</span>
        </Button>
      )}
      <Button type="button" size="md" className="flex-1" onClick={openPayment} disabled={!canCharge}>
        <Wallet className="h-4 w-4" aria-hidden="true" />
        Charge {formatKES(total)}
      </Button>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-[1440px] px-2 pb-48 pt-2 text-left sm:px-4 lg:px-5 lg:pb-24 xl:pb-6">
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <PosCustomerPanel
        branches={activeBranches}
        branchId={effectiveBranchId}
        receiptNumber={receiptNumber}
        receiptDate={receiptDate}
        maxDate={today()}
        canEditDate={canEditDate}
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
        onBranch={changeBranch}
        onReceipt={(val) => {
          setReceiptNumber(val);
          setDuplicateReceiptError('');
          if (invalidField === 'receipt' && val.trim()) {
            setInvalidField(null);
            setFormError('');
          }
        }}
        onDate={setReceiptDate}
        onSelect={chooseCustomer}
        onMode={handleModeChange}
        onDeliverLater={handleDeliverLaterToggle}
        onScheduledDate={(d) => {
          setScheduledDate(d);
          if (invalidField === 'scheduledDate') {
            setInvalidField(null);
            setFormError('');
          }
        }}
        onScheduledTime={(t) => {
          setScheduledTime(t);
          if (invalidField === 'scheduledTime') {
            setInvalidField(null);
            setFormError('');
          }
        }}
        onLocation={setLocationId}
        onRider={chooseRider}
        onVehicle={setVehiclePlate}
        createCustomer={createCustomer}
      />

      {isHistoricalSale && (
        <div className="mt-2 flex items-center gap-2 rounded-md border border-sky-300 bg-sky-50 px-3 py-2 text-xs text-sky-950">
          <Clock className="h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" />
          <span>
            <strong>Past-date sale</strong> (before {formatCutoffLabel(activeBranch?.stock_cutoff_at)} EAT): revenue,
            customer ledger &amp; P&amp;L will be recorded <strong>without affecting current live stock</strong>.
          </span>
        </div>
      )}

      <div className="mt-2 grid grid-cols-1 gap-2 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
        <section aria-label="Sale items" className="min-w-0">
          <PosProductSearch
            products={products}
            inventory={inventory}
            branchId={effectiveBranchId}
            inCart={inCart}
            isHistorical={isHistoricalSale}
            inputRef={searchRef}
            onPick={addProduct}
          />

          <PosQuickPick
            products={products}
            inventory={inventory}
            branchId={effectiveBranchId}
            cartQtyByProduct={cartQtyByProduct}
            isHistorical={isHistoricalSale}
            onPick={addProduct}
          />

          {lastRemoved && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950">
              <span className="truncate">Removed {lastRemoved.line.productName}</span>
              <button
                type="button"
                onClick={undoRemove}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded border border-amber-400 bg-white px-2.5 text-xs font-bold text-amber-950 hover:bg-amber-100"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Undo
              </button>
            </div>
          )}

          {cart.length === 0 ? (
            <div className="mt-2 flex items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 bg-white px-3 py-6 text-xs text-slate-600">
              <Package className="h-4 w-4 text-slate-500" aria-hidden="true" />
              Tap a cylinder above or search to add items
            </div>
          ) : (
            <div className="mt-2">
              <PosCartTable
                lines={cart}
                products={products}
                branches={activeBranches}
                availableFor={(line) => Math.max(0, stockFor(line.branchId, line.productId) - reservedByOthers(line))}
                isHistoricalFor={(line) => isBranchHistorical(line.branchId || effectiveBranchId)}
                onChange={updateLine}
                onRemove={removeLine}
              />
              <p className="mt-1.5 text-right text-xs font-medium text-slate-600">
                {cart.length} {cart.length === 1 ? 'line' : 'lines'} · {units} {units === 1 ? 'unit' : 'units'}
              </p>
            </div>
          )}
        </section>

        <aside className="space-y-2 lg:sticky lg:top-20">
          <details className="group rounded-md border border-slate-300 bg-white" open={Boolean(saleComment || lpoNumber)}>
            <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between px-3 text-xs font-semibold text-slate-800 md:h-9 md:min-h-0">
              Notes &amp; LPO
              <ChevronDown className="h-4 w-4 text-slate-600 transition group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="grid gap-2 px-3 pb-3">
              <div>
                <label htmlFor="pos-lpo" className={labelClass}>
                  LPO / PO
                </label>
                <input
                  id="pos-lpo"
                  autoCapitalize="characters"
                  className={`${fieldClass} uppercase`}
                  value={lpoNumber}
                  onChange={(e) => setLpoNumber(e.target.value)}
                  placeholder="Optional"
                />
              </div>
              <div>
                <label htmlFor="pos-comment" className={labelClass}>
                  Comment
                </label>
                <input
                  id="pos-comment"
                  className={fieldClass}
                  value={saleComment}
                  onChange={(e) => setSaleComment(e.target.value)}
                  placeholder="Optional"
                />
              </div>
            </div>
          </details>

          <div className="hidden rounded-md border border-slate-300 bg-white p-3 lg:block">
            <div className="mb-2 flex items-baseline justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Total · {units} {units === 1 ? 'unit' : 'units'}
              </span>
              <span className="text-xl font-bold tabular-nums text-slate-950">{formatKES(total)}</span>
            </div>
            {deliverLater ? (
              <p className="mb-3 flex items-center gap-1.5 text-xs font-medium text-amber-800">
                <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Scheduled{scheduledSidebarIso ? ` · ${formatScheduledDeliveryEAT(scheduledSidebarIso)} EAT` : ''}
                </span>
              </p>
            ) : (
              <p className="mb-3 text-xs font-medium text-emerald-800">
                {isDelivery ? `Delivery${location ? ` to ${location.estate}` : ''} · Delivered` : 'Sale · Delivered'}
              </p>
            )}
            {formError && (
              <p role="alert" className="mb-3 flex items-start gap-1.5 text-xs font-medium text-red-700">
                <AlertCircle className="mt-px h-4 w-4 shrink-0" aria-hidden="true" />
                {formError}
              </p>
            )}
            {actions}
          </div>
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t border-slate-200 bg-white/95 px-2.5 pb-2 pt-2 shadow-[0_-6px_24px_rgba(15,23,42,0.08)] backdrop-blur lg:hidden">
        {formError && (
          <p role="alert" className="mb-1.5 flex items-start gap-1.5 text-xs font-semibold text-red-700">
            <AlertCircle className="mt-px h-4 w-4 shrink-0" aria-hidden="true" />
            {formError}
          </p>
        )}
        <div className="mb-1.5 flex items-baseline justify-between text-xs text-slate-700">
          <span>
            {units} {units === 1 ? 'unit' : 'units'}
            {deliverLater
              ? scheduledSidebarIso
                ? ` · Scheduled ${formatScheduledDeliveryEAT(scheduledSidebarIso)}`
                : ' · Scheduled'
              : isDelivery
                ? ' · Delivery (Delivered)'
                : ' · Delivered'}
          </span>
          <span className="text-base font-bold tabular-nums text-slate-950">{formatKES(total)}</span>
        </div>
        {actions}
      </div>

      {showPayment && (
        <PosPaymentModal
          total={total}
          branchId={effectiveBranchId}
          branchShortcode={activeBranches.find((b) => b.id === effectiveBranchId)?.mpesa_shortcode}
          branchTillName={activeBranches.find((b) => b.id === effectiveBranchId)?.mpesa_till_name}
          isSubmitting={isSubmitting}
          onClose={() => setShowPayment(false)}
          onConfirm={(payment) => void submitWithMeta(payment)}
        />
      )}

      {showInvoiceConfirm && customer && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSubmitting) setShowInvoiceConfirm(false);
          }}
        >
          <div
            ref={invoiceDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="pos-invoice-confirm-title"
            tabIndex={-1}
            className="w-full max-w-md rounded-t-2xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-xl outline-none sm:rounded-2xl sm:p-5"
          >
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <h2 id="pos-invoice-confirm-title" className="text-lg font-bold text-slate-950">
                  Save as unpaid invoice?
                </h2>
                <p className="text-xs text-slate-600">This records a pay-later credit balance for the customer.</p>
              </div>
              <button
                type="button"
                aria-label="Close invoice confirmation"
                onClick={() => setShowInvoiceConfirm(false)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <dl className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-600">Customer</dt>
                <dd className="font-semibold text-slate-950">{customer.name}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-600">Receipt #</dt>
                <dd className="font-mono font-bold text-slate-950">#{receiptNumber}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-600">Amount due</dt>
                <dd className="font-bold tabular-nums text-rose-700">{formatKES(total)}</dd>
              </div>
            </dl>

            <div className="mt-4 flex gap-2">
              <Button type="button" variant="outline" className="flex-1" onClick={() => setShowInvoiceConfirm(false)} disabled={isSubmitting}>
                Back
              </Button>
              <Button type="button" className="flex-1" onClick={() => void confirmInvoice()} isLoading={isSubmitting} disabled={isSubmitting}>
                Confirm unpaid invoice
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
