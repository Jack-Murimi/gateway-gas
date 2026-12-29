'use client';

import React, { useState } from 'react';
import { useStore } from '@/context/store-context';
import { DeliveryStatus } from '@/types';
import {
  Send,
  Building2,
  Phone,
  MapPin,
  Clock,
  CalendarClock,
  MessageCircle,
  CheckCircle2,
  AlertCircle,
  Filter,
  Bike,
  User,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/ui/toast';
import { formatKES, formatShortDate, displayKenyanPhone } from '@/lib/formatters';
import {
  buildDeliveryWhatsAppUrl,
  formatScheduledDeliveryEAT,
  getOrderScheduledAt,
  stripScheduledTag,
} from '@/lib/scheduled-delivery';

export default function OperationsPage() {
  const { currentUser, branches, orders, staffList, assignRider, updateDeliveryStatus, markDeliveryNotified } = useStore();
  const { showSuccess, showError } = useToast();
  const [selectedBranchId, setSelectedBranchId] = useState<string>('all');

  if (!currentUser || !['admin', 'director', 'operator'].includes(currentUser.role)) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto">
          <AlertCircle className="w-9 h-9" />
        </div>
        <h1 className="text-2xl font-black text-slate-900">Access Restricted</h1>
        <p className="text-sm text-slate-600">Dispatch and operations routing is reserved for Operators and Admins.</p>
      </div>
    );
  }

  const approvedStaff = staffList.filter((s) => s.approval_status === 'approved');
  const approvedRiders = approvedStaff.filter((s) => s.role === 'rider');
  const otherApprovedStaff = approvedStaff.filter((s) => s.role !== 'rider');

  // Filter delivery orders (exclude counter walk-ins)
  const deliveryOrders = orders.filter((o) => {
    if (o.is_pos_walkin) return false;
    if (selectedBranchId !== 'all' && o.branch_id !== selectedBranchId) return false;
    return o.delivery_status !== 'delivered' && o.delivery_status !== 'cancelled';
  });

  // Sort scheduled deliveries earliest first, falling back to created_at
  const sortedOrders = [...deliveryOrders].sort((a, b) => {
    const aKey = getOrderScheduledAt(a) || a.created_at;
    const bKey = getOrderScheduledAt(b) || b.created_at;
    return new Date(aKey).getTime() - new Date(bKey).getTime();
  });

  const pendingOrders = sortedOrders.filter((o) => o.delivery_status === 'pending');
  const assignedOrders = sortedOrders.filter((o) => o.delivery_status === 'assigned');
  const inTransitOrders = sortedOrders.filter((o) => o.delivery_status === 'in_transit');

  const handleAssign = async (orderId: string, riderId: string) => {
    if (!riderId) return;
    try {
      await assignRider(orderId, riderId);
      const assignee = approvedStaff.find((r) => r.id === riderId);
      showSuccess(`Order assigned to ${assignee?.full_name || 'Staff'}`);
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Failed to assign rider.');
    }
  };

  const handleStatusUpdate = async (orderId: string, status: DeliveryStatus, successMsg: string) => {
    try {
      await updateDeliveryStatus(orderId, status);
      showSuccess(successMsg);
    } catch (e) {
      showError(e instanceof Error ? e.message : 'Failed to update delivery status.');
    }
  };

  const renderOrderCard = (order: typeof orders[0]) => {
    const branch = branches.find((b) => b.id === order.branch_id);
    const scheduledAt = getOrderScheduledAt(order);
    const assigneeId = order.rider_id || order.rider_ids?.[0] || '';
    const assignee = assigneeId ? approvedStaff.find((s) => s.id === assigneeId) : undefined;
    const notifyUrl = assigneeId
      ? buildDeliveryWhatsAppUrl(assignee?.phone, {
          assigneeName: assignee?.full_name || 'Rider',
          scheduledDeliveryAt: scheduledAt,
          receiptNumber: order.receipt_number,
          orderNumber: order.order_number,
          customerName: order.customer_name,
          customerPhone: order.customer_phone,
          deliveryEstate: order.delivery_estate,
          deliveryAddress: order.delivery_address,
          branchName: branch?.name || null,
          items: (order.items || []).map((item) => ({
            name: `${item.outgoing_brand}${item.cylinder_size_kg ? ` ${item.cylinder_size_kg}kg` : ''}`,
            quantity: item.quantity,
            orderType: item.order_type,
          })),
          totalKes: Number(order.total_kes || 0),
          paymentStatus: order.payment_status,
          paymentMethod: order.payment_method,
          comment: stripScheduledTag(order.sale_comment),
        })
      : null;

    return (
      <div
        key={order.id}
        className="p-4 bg-white rounded-2xl border-2 border-slate-200 hover:border-slate-300 shadow-sm space-y-3 text-left transition"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-mono text-sm font-black text-slate-900 truncate">{order.order_number}</span>
            {branch && (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 shrink-0">
                {branch.name}
              </span>
            )}
          </div>
          <span className="text-xs font-bold text-slate-400 shrink-0">{formatShortDate(order.created_at)}</span>
        </div>

        {scheduledAt && (
          <div className="flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-950">
            <CalendarClock className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
            <span>Scheduled: {formatScheduledDeliveryEAT(scheduledAt)} EAT</span>
          </div>
        )}

        <div>
          <div className="text-sm font-black text-slate-900">{order.customer_name}</div>
          <div className="text-xs font-bold text-slate-600 flex items-center gap-1.5 mt-0.5">
            <MapPin className="w-3.5 h-3.5 text-red-500 shrink-0" />
            <span className="truncate">{order.delivery_estate} • {order.delivery_address || 'Standard drop'}</span>
          </div>
          <div className="text-xs text-slate-500 mt-0.5">📞 {order.customer_phone}</div>
        </div>

        {/* Items */}
        <div className="text-xs font-bold text-slate-700 bg-slate-50 p-2 rounded-xl">
          {order.items?.map((item, idx) => (
            <div key={idx} className="truncate">
              {item.quantity}x {item.outgoing_brand} {item.cylinder_size_kg ? `${item.cylinder_size_kg}kg` : ''} ({item.order_type})
            </div>
          ))}
        </div>

        {/* Rider / Staff Assignment Dropdown */}
        <div className="pt-1">
          <label className="block text-[11px] font-bold text-slate-500 mb-1">Assigned Delivery Person</label>
          <select
            value={assigneeId}
            onChange={(e) => void handleAssign(order.id, e.target.value)}
            className="w-full min-h-[44px] text-xs font-bold px-2.5 bg-slate-50 border-2 border-slate-300 rounded-xl focus:border-orange-500 focus:outline-none"
          >
            <option value="">-- Choose Person to Dispatch --</option>
            {approvedRiders.length > 0 && (
              <optgroup label="Riders">
                {approvedRiders.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.full_name} ({r.vehicle_plate || 'Bike'})
                  </option>
                ))}
              </optgroup>
            )}
            {otherApprovedStaff.length > 0 && (
              <optgroup label="Other Staff">
                {otherApprovedStaff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.role.replace('_', ' ')})
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>

        {/* WhatsApp Notify Action */}
        {notifyUrl && (order.delivery_status === 'assigned' || order.delivery_status === 'in_transit') && (
          <a
            href={notifyUrl}
            target="_blank"
            rel="noreferrer"
            onClick={() => void markDeliveryNotified(order.id)}
            className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
          >
            <MessageCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Notify {assignee?.full_name || 'Rider'} (WhatsApp)</span>
          </a>
        )}

        {/* Quick Status Action Button */}
        {order.delivery_status === 'assigned' && (
          <Button
            size="sm"
            onClick={() => void handleStatusUpdate(order.id, 'in_transit', 'Order marked In Transit')}
            className="w-full min-h-[40px] text-xs font-black bg-amber-600 hover:bg-amber-700 border-amber-600"
          >
            Mark Dispatched (On the Way)
          </Button>
        )}

        {order.delivery_status === 'in_transit' && (
          <Button
            size="sm"
            variant="success"
            onClick={() => void handleStatusUpdate(order.id, 'delivered', 'Order marked Delivered')}
            className="w-full min-h-[40px] text-xs font-black"
          >
            Mark Delivered & Complete
          </Button>
        )}
      </div>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-12 space-y-6 text-left">
      {/* Page Title & Hub Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 flex items-center gap-2">
            <Send className="w-6 h-6 text-orange-600" /> Dispatch Board & Fleet Routing
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Oldest customer orders prioritized. Allocate motorbikes across Nairobi hubs.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          <label htmlFor="dispatch-hub-filter" className="text-xs font-bold text-slate-700 whitespace-nowrap">
            Hub:
          </label>
          <select
            id="dispatch-hub-filter"
            value={selectedBranchId}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            className="min-h-[44px] text-xs font-bold pl-3 pr-8 bg-white border-2 border-slate-300 rounded-xl"
          >
            <option value="all">All Branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 3-COLUMN DISPATCH BOARD (Pending | Assigned | In-Transit) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-start">
        {/* Column 1: Awaiting Rider */}
        <div className="bg-slate-100 rounded-3xl p-4 border-2 border-slate-200 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h2 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" />
              <span>Pending Allocation</span>
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-white text-xs font-black text-slate-700 shadow-sm">
              {pendingOrders.length}
            </span>
          </div>

          <div className="space-y-3">
            {pendingOrders.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center font-bold">
                No orders waiting for riders.
              </p>
            ) : (
              pendingOrders.map(renderOrderCard)
            )}
          </div>
        </div>

        {/* Column 2: Assigned */}
        <div className="bg-slate-100 rounded-3xl p-4 border-2 border-slate-200 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h2 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
              <span>Assigned to Rider</span>
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-white text-xs font-black text-slate-700 shadow-sm">
              {assignedOrders.length}
            </span>
          </div>

          <div className="space-y-3">
            {assignedOrders.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center font-bold">
                No riders waiting at station.
              </p>
            ) : (
              assignedOrders.map(renderOrderCard)
            )}
          </div>
        </div>

        {/* Column 3: In Transit */}
        <div className="bg-slate-100 rounded-3xl p-4 border-2 border-slate-200 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h2 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
              <span>On the Way (Roads)</span>
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-white text-xs font-black text-slate-700 shadow-sm">
              {inTransitOrders.length}
            </span>
          </div>

          <div className="space-y-3">
            {inTransitOrders.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center font-bold">
                No bikes currently in transit.
              </p>
            ) : (
              inTransitOrders.map(renderOrderCard)
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
