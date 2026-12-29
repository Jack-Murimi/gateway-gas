'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, Clock, Receipt, ShoppingCart } from 'lucide-react';
import { useStore } from '@/context/store-context';
import { useToast } from '@/components/ui/toast';
import { PosWorkspace, type CompletedSaleSummary, type PosSaleSubmission } from '@/components/pos/pos-workspace';
import { SalesHistoryPanel } from '@/components/pos/sales-history-panel';
import { UnpaidInvoicesPanel } from '@/components/pos/unpaid-invoices-panel';

type SalesTab = 'pos' | 'history' | 'unpaid';

export default function SalesPage() {
  const {
    currentUser,
    branches,
    products,
    inventory,
    customers,
    staffList,
    createOrder,
    cancelOrder,
    createCustomer,
    markDeliveryNotified,
    refreshLiveData,
  } = useStore();
  const { showError, showSuccess } = useToast();
  const [tab, setTab] = useState<SalesTab>('pos');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [completedSale, setCompletedSale] = useState<CompletedSaleSummary | null>(null);
  const [cartUnits, setCartUnits] = useState(0);

  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get('tab');
    if (param === 'history' || param === 'unpaid' || param === 'pos') {
      setTab(param);
    }
  }, []);

  if (!currentUser || !['admin', 'director', 'operator', 'sales_rep'].includes(currentUser.role)) {
    return (
      <div className="mx-auto max-w-md space-y-4 px-4 py-16 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-red-100 text-red-600">
          <AlertCircle className="h-9 w-9" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-black text-slate-900">Access restricted</h1>
        <p className="text-sm text-slate-600">POS cashiering is reserved for authorized station staff.</p>
      </div>
    );
  }

  const handleSubmit = async (
    sale: PosSaleSubmission,
    meta: { paidKes: number; changeKes: number; branchName: string; summaryItems: CompletedSaleSummary['items'] },
  ) => {
    setIsSubmitting(true);
    try {
      const order = await createOrder(sale);
      const assigneeId = sale.rider_ids[0] || order.rider_id || null;
      const assignee = assigneeId ? staffList.find((s) => s.id === assigneeId) : undefined;
      setCompletedSale({
        orderId: order.id,
        orderNumber: order.order_number,
        receiptNumber: sale.receipt_number,
        totalKes: Number(order.total_kes || 0),
        paidKes: meta.paidKes,
        changeKes: meta.changeKes,
        paymentMethod: sale.payment_method,
        paymentStatus: sale.payment_status,
        paymentReference: sale.payment_reference,
        customerName: sale.customer_name,
        customerPhone: sale.customer_phone,
        branchName: meta.branchName,
        createdAt: order.created_at || sale.created_at,
        isDelivery: !sale.is_pos_walkin,
        deliveryStatus: order.delivery_status,
        deliverLater: Boolean(sale.deliver_later),
        scheduledDeliveryAt: sale.deliver_later ? sale.scheduled_delivery_at || order.scheduled_delivery_at || null : null,
        deliveryEstate: sale.delivery_estate || order.delivery_estate || null,
        deliveryAddress: sale.delivery_address || order.delivery_address || null,
        assigneeName: assignee?.full_name || null,
        assigneePhone: assignee?.phone || null,
        saleComment: sale.sale_comment || order.sale_comment || null,
        items: meta.summaryItems,
      });
      showSuccess(
        sale.deliver_later
          ? `Scheduled delivery recorded! Ticket #${order.order_number}`
          : `Sale completed! Ticket #${order.order_number}`,
      );
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Failed to complete sale.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const tabs: Array<{ id: SalesTab; label: string; icon: React.ElementType; badge?: number }> = [
    { id: 'pos', label: 'New Sale', icon: ShoppingCart, badge: cartUnits > 0 ? cartUnits : undefined },
    { id: 'history', label: 'Receipts & History', icon: Receipt },
    { id: 'unpaid', label: 'Unpaid Invoices', icon: Clock },
  ];

  return (
    <div className="mx-auto w-full max-w-[1440px]">
      <div className="px-2 pt-2 sm:px-4 lg:px-5 print:hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-300 bg-white px-2.5 py-2">
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:gap-3">
            <h1 className="text-sm font-bold text-slate-950">Sales &amp; POS</h1>
            <nav
              role="tablist"
              aria-label="Sales navigation"
              className="flex gap-1 overflow-x-auto rounded-md bg-slate-100 p-1 md:p-0.5"
            >
              {tabs.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(item.id)}
                    className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded px-3 text-xs font-semibold transition md:h-8 md:min-h-0 md:px-2.5 ${
                      active ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-700 hover:text-slate-950'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{item.label}</span>
                    {item.badge !== undefined && (
                      <span className="rounded-full bg-orange-700 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        </header>
      </div>

      <div className={tab === 'pos' ? 'block' : 'hidden'}>
        <PosWorkspace
          branches={branches}
          products={products}
          inventory={inventory}
          customers={customers}
          staffList={staffList}
          currentUser={currentUser}
          createCustomer={createCustomer}
          onSubmit={handleSubmit}
          isSubmitting={isSubmitting}
          completedSale={completedSale}
          onStartNextSale={() => setCompletedSale(null)}
          onNotifyAssignee={markDeliveryNotified}
          onCartCountChange={setCartUnits}
        />
      </div>

      {tab === 'history' && (
        <div className="px-2 pb-28 pt-2 sm:px-4 lg:px-5">
          <SalesHistoryPanel
            branches={branches}
            currentUser={currentUser}
            onCancelOrder={cancelOrder}
            onMutated={refreshLiveData}
          />
        </div>
      )}

      {tab === 'unpaid' && (
        <div className="px-2 pb-28 pt-2 sm:px-4 lg:px-5">
          <UnpaidInvoicesPanel branches={branches} onMutated={refreshLiveData} />
        </div>
      )}
    </div>
  );
}
