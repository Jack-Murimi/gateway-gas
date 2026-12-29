'use client';

import { useState } from 'react';
import { AlertCircle, Bike, CalendarClock, CheckCircle2, ChevronDown, MapPin, Phone, Plus, Search, ShoppingBag, UserRound, X } from 'lucide-react';
import type { Branch, Customer, StaffProfile } from '@/types';
import { Button } from '@/components/ui/button';
import { rankCustomerSearch } from '@/lib/customer-cache';
import { displayKenyanPhone } from '@/lib/formatters';
import { buildScheduledTimestampEAT, formatScheduledDeliveryEAT } from '@/lib/scheduled-delivery';
import { fieldBaseClass, fieldClass, labelClass } from './pos-ui';

export type InvalidPosField = 'receipt' | 'customer' | 'location' | 'rider' | 'scheduledDate' | 'scheduledTime' | null;

interface Props {
  idPrefix?: string;
  branches: Branch[];
  branchId: string;
  receiptNumber: string;
  receiptDate: string;
  maxDate: string;
  canEditDate: boolean;
  isHistorical?: boolean;
  invalidField?: InvalidPosField;
  receiptError?: string;
  customers: Customer[];
  customer: Customer | null;
  isDelivery: boolean;
  deliverLater: boolean;
  scheduledDate: string;
  scheduledTime: string;
  minScheduledDate?: string;
  locationId: string;
  riders: StaffProfile[];
  riderId: string;
  vehiclePlate: string;
  onBranch: (id: string) => void;
  onReceipt: (no: string) => void;
  onDate: (date: string) => void;
  onSelect: (customer: Customer | null) => void;
  onMode: (delivery: boolean) => void;
  onDeliverLater: (later: boolean) => void;
  onScheduledDate: (date: string) => void;
  onScheduledTime: (time: string) => void;
  onLocation: (id: string) => void;
  onRider: (id: string) => void;
  onVehicle: (plate: string) => void;
  createCustomer: (name: string, phone: string, estate: string, address?: string) => Promise<Customer>;
}

const looksLikePhone = (value: string) => /^\+?[0-9\s()-]{3,}$/.test(value.trim());

export function PosCustomerPanel(p: Props) {
  const prefix = p.idPrefix || 'pos';
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [showNew, setShowNew] = useState(false);
  const [showMobileMeta, setShowMobileMeta] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', estate: '', address: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const matches = query.trim() ? rankCustomerSearch(p.customers, query).slice(0, 8) : [];
  const showList = open && query.trim().length > 0;
  const primaryPhone = p.customer?.phones.find((x) => x.is_primary)?.phone_number || p.customer?.phones[0]?.phone_number;
  const location = p.customer?.locations.find((l) => l.id === p.locationId);
  const activeBranchName = p.branches.find((b) => b.id === p.branchId)?.name || 'Branch';

  const pick = (c: Customer) => {
    p.onSelect(c);
    setQuery('');
    setOpen(false);
  };

  const openNew = () => {
    const q = query.trim();
    setForm({ name: /[a-z]/i.test(q) ? q : '', phone: looksLikePhone(q) ? q : '', estate: '', address: '' });
    setError('');
    setShowNew(true);
    setOpen(false);
  };

  const saveNew = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const created = await p.createCustomer(
        form.name.trim(),
        form.phone.trim(),
        form.estate.trim() || 'Nairobi',
        form.address.trim(),
      );
      p.onSelect(created);
      setShowNew(false);
      setQuery('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save customer.');
    } finally {
      setSaving(false);
    }
  };

  const modeButton = (delivery: boolean, label: string, Icon: typeof Bike) => (
    <button
      type="button"
      aria-pressed={p.isDelivery === delivery}
      onClick={() => p.onMode(delivery)}
      className={`flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded px-3 text-xs font-semibold transition md:h-7 md:min-h-0 md:flex-none md:px-2.5 ${
        p.isDelivery === delivery ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-700 hover:text-slate-950'
      }`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );

  const metaExpanded = showMobileMeta || Boolean(p.isHistorical);

  return (
    <section className="rounded-md border border-slate-300 bg-white p-2" aria-label="Sale details">
      {/* Compact mobile summary chip for Date & Branch */}
      <div className="mb-2 flex items-center justify-between gap-2 lg:hidden">
        <button
          type="button"
          aria-expanded={metaExpanded}
          onClick={() => setShowMobileMeta((v) => !v)}
          className="inline-flex min-h-[40px] w-full items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100"
        >
          <span className="truncate">
            {activeBranchName} · {p.receiptDate}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-orange-700">
            {metaExpanded ? 'Hide' : 'Change'}
            <ChevronDown className={`h-4 w-4 transition-transform ${metaExpanded ? 'rotate-180' : ''}`} aria-hidden="true" />
          </span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2 lg:grid-cols-[130px_136px_minmax(0,150px)_auto_minmax(0,1fr)] lg:items-end lg:gap-1.5">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:contents">
          <div>
            <label htmlFor={`${prefix}-receipt`} className={labelClass}>
              Receipt # *
            </label>
            <input
              id={`${prefix}-receipt`}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              enterKeyHint="next"
              aria-invalid={p.invalidField === 'receipt' || Boolean(p.receiptError)}
              aria-describedby={p.receiptError ? `${prefix}-receipt-error` : undefined}
              className={`${fieldClass} font-mono font-semibold ${
                p.invalidField === 'receipt' || Boolean(p.receiptError) ? 'border-red-600 ring-2 ring-red-500/20' : ''
              }`}
              value={p.receiptNumber}
              onChange={(e) => p.onReceipt(e.target.value.replace(/\D/g, ''))}
              placeholder="e.g. 1042"
            />
            {p.receiptError && (
              <p id={`${prefix}-receipt-error`} role="alert" className="mt-1 text-[11px] font-medium leading-tight text-red-700">
                {p.receiptError}
              </p>
            )}
          </div>

          <div className={metaExpanded ? 'grid grid-cols-2 gap-2 lg:contents' : 'hidden lg:contents'}>
            <div>
              <label htmlFor={`${prefix}-date`} className={labelClass}>
                Date
              </label>
              <input
                id={`${prefix}-date`}
                className={fieldClass}
                type="date"
                value={p.receiptDate}
                max={p.maxDate}
                onChange={(e) => p.onDate(e.target.value)}
                disabled={!p.canEditDate}
              />
            </div>
            <div>
              <label htmlFor={`${prefix}-branch`} className={labelClass}>
                Branch
              </label>
              <select
                id={`${prefix}-branch`}
                className={fieldClass}
                value={p.branchId}
                onChange={(e) => p.onBranch(e.target.value)}
                disabled={p.branches.length < 2}
              >
                {p.branches.length === 0 ? (
                  <option value="">Loading branches…</option>
                ) : (
                  p.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className="flex flex-col lg:contents">
            <span className={`${labelClass} lg:hidden`}>Order type</span>
            <div
              role="group"
              aria-label="Sale mode"
              className="grid min-h-[44px] grid-cols-2 items-center rounded-md bg-slate-100 p-1 md:h-9 md:min-h-0 md:p-0.5 lg:flex"
            >
              {modeButton(true, 'Delivery', Bike)}
              {modeButton(false, 'Sale', ShoppingBag)}
            </div>
          </div>
        </div>

        {p.customer ? (
          <div className="flex min-h-[44px] min-w-0 items-center justify-between gap-2 rounded-md border border-orange-300 bg-orange-50 pl-3 pr-1 md:h-9 md:min-h-0">
            <div className="flex min-w-0 items-center gap-1.5 text-sm md:text-xs">
              <UserRound className="h-4 w-4 shrink-0 text-orange-700" aria-hidden="true" />
              <span className="truncate font-semibold text-slate-950">
                {p.customer.name?.trim() || primaryPhone || 'Customer'}
              </span>
              {primaryPhone && p.customer.name?.trim() && (
                <span className="hidden items-center gap-0.5 text-slate-700 sm:flex">
                  <Phone className="h-3 w-3" aria-hidden="true" />
                  {primaryPhone}
                </span>
              )}
            </div>
            <button
              type="button"
              aria-label="Remove customer"
              onClick={() => p.onSelect(null)}
              className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-white md:h-7 md:w-7 md:min-h-0 md:min-w-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div
            className="relative min-w-0"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setOpen(false);
              }
            }}
          >
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <input
              id={`${prefix}-customer-search`}
              role="combobox"
              aria-expanded={showList}
              aria-controls={`${prefix}-customer-results`}
              aria-activedescendant={showList && matches[active] ? `${prefix}-customer-opt-${matches[active].id}` : undefined}
              aria-label="Search customer"
              aria-invalid={p.invalidField === 'customer'}
              autoComplete="off"
              className={`${fieldBaseClass} pl-10 pr-20 ${
                p.invalidField === 'customer'
                  ? 'border-red-600 ring-2 ring-red-500/20'
                  : p.isDelivery
                    ? 'border-amber-500'
                    : ''
              }`}
              placeholder={p.isDelivery ? 'Select customer…' : 'Customer (optional)'}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setOpen(true);
                setActive(0);
              }}
              onFocus={() => setOpen(true)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setOpen(false);
                else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActive((i) => Math.min(matches.length - 1, i + 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActive((i) => Math.max(0, i - 1));
                } else if (e.key === 'Enter' && matches[active]) {
                  e.preventDefault();
                  pick(matches[active]);
                }
              }}
            />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={openNew}
              className="absolute right-1 top-1/2 flex min-h-[36px] -translate-y-1/2 items-center gap-1 rounded px-2.5 text-xs font-semibold text-orange-700 hover:bg-orange-50 md:h-7 md:min-h-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New
            </button>
            {showList && (
              <ul
                id={`${prefix}-customer-results`}
                role="listbox"
                className="absolute z-50 mt-1 max-h-[min(20rem,50dvh)] w-full overflow-y-auto rounded-md border border-slate-300 bg-white shadow-xl"
              >
                {matches.map((c, i) => (
                  <li key={c.id} role="presentation">
                    <button
                      type="button"
                      role="option"
                      id={`${prefix}-customer-opt-${c.id}`}
                      aria-selected={i === active}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => pick(c)}
                      className={`block min-h-[48px] w-full border-b border-slate-100 px-3 py-2 text-left md:min-h-9 md:py-1.5 ${
                        i === active ? 'bg-orange-50' : ''
                      }`}
                    >
                      <span className="block truncate text-sm font-semibold leading-tight text-slate-950 md:text-[13px]">
                        {c.name?.trim() || c.phones[0]?.phone_number || 'Customer'}
                      </span>
                      <span className="block truncate text-xs text-slate-600 md:text-[11px]">
                        {c.phones.map((x) => x.phone_number).join(' · ')}
                        {c.locations.length > 0 && ` — ${c.locations.map((l) => l.estate).join(', ')}`}
                      </span>
                    </button>
                  </li>
                ))}
                {!matches.length && <li className="p-3 text-xs text-slate-600">No customer found.</li>}
                <li role="presentation">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={openNew}
                    className="flex min-h-[44px] w-full items-center gap-1.5 px-3 text-xs font-semibold text-orange-700 hover:bg-orange-50"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    New customer
                  </button>
                </li>
              </ul>
            )}
          </div>
        )}
      </div>

      {showNew && !p.customer && (
        <form onSubmit={saveNew} className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto]">
            <div>
              <label htmlFor={`${prefix}-new-name`} className={labelClass}>
                Name
              </label>
              <input
                id={`${prefix}-new-name`}
                className={fieldClass}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Name"
                autoFocus
              />
            </div>
            <div>
              <label htmlFor={`${prefix}-new-phone`} className={labelClass}>
                Phone *
              </label>
              <input
                id={`${prefix}-new-phone`}
                className={fieldClass}
                type="tel"
                inputMode="tel"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="07…"
              />
            </div>
            <div>
              <label htmlFor={`${prefix}-new-estate`} className={labelClass}>
                Estate
              </label>
              <input
                id={`${prefix}-new-estate`}
                className={fieldClass}
                value={form.estate}
                onChange={(e) => setForm({ ...form, estate: e.target.value })}
                placeholder="Nairobi"
              />
            </div>
            <div>
              <label htmlFor={`${prefix}-new-address`} className={labelClass}>
                Address
              </label>
              <input
                id={`${prefix}-new-address`}
                className={fieldClass}
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
              />
            </div>
            <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-1">
              <Button type="submit" size="md" className="flex-1 lg:min-h-[36px]" isLoading={saving} disabled={saving || !form.phone.trim()}>
                Save
              </Button>
              <Button type="button" size="md" variant="ghost" className="lg:min-h-[36px]" onClick={() => setShowNew(false)}>
                Cancel
              </Button>
            </div>
          </div>
          {error && (
            <p role="alert" className="mt-2 flex items-center gap-1.5 text-xs font-medium text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {error}
            </p>
          )}
        </form>
      )}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {p.deliverLater ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">
              <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              To be delivered later
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-900">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Delivered
            </span>
          )}
          <span className="text-xs text-slate-600">
            {p.deliverLater
              ? (() => {
                  const iso = buildScheduledTimestampEAT(p.scheduledDate, p.scheduledTime);
                  return iso ? `${formatScheduledDeliveryEAT(iso)} EAT` : 'Choose date, time & person';
                })()
              : p.isDelivery
                ? 'Delivery will be marked as delivered'
                : 'Sale will be marked as delivered'}
          </span>
        </div>
        {p.deliverLater ? (
          <button
            type="button"
            onClick={() => p.onDeliverLater(false)}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-900 transition hover:bg-emerald-100 md:h-8 md:min-h-0"
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Mark delivered now
          </button>
        ) : (
          <button
            type="button"
            onClick={() => p.onDeliverLater(true)}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 transition hover:bg-amber-100 md:h-8 md:min-h-0"
          >
            <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            To be delivered later
          </button>
        )}
      </div>

      {p.isDelivery && (() => {
        const riderOptions = p.riders.filter((r) => r.role === 'rider');
        const otherStaffOptions = p.riders.filter((r) => r.role !== 'rider');
        const selectedAssignee = p.riderId ? p.riders.find((r) => r.id === p.riderId) : undefined;
        return (
          <>
            <div className="mt-2 grid grid-cols-1 gap-2 border-t border-slate-200 pt-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_130px]">
              <div className="min-w-0 sm:col-span-2 lg:col-span-1">
                <label htmlFor={`${prefix}-delivery-location`} className={labelClass}>
                  Delivery location
                </label>
                {!p.customer ? (
                  <p className="flex min-h-[44px] items-center gap-1.5 text-xs font-medium text-amber-800 md:h-9 md:min-h-0">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Select a customer above
                  </p>
                ) : p.customer.locations.length > 1 ? (
                  <select
                    id={`${prefix}-delivery-location`}
                    className={fieldClass}
                    value={p.locationId}
                    onChange={(e) => p.onLocation(e.target.value)}
                    aria-invalid={p.invalidField === 'location'}
                  >
                    {p.customer.locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.estate}
                        {l.specific_address ? ` — ${l.specific_address}` : ''}
                      </option>
                    ))}
                  </select>
                ) : location ? (
                  <p id={`${prefix}-delivery-location`} className="flex min-h-[44px] items-center gap-1.5 text-sm text-slate-900 md:min-h-[36px] md:text-xs">
                    <MapPin className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
                    {location.estate}
                    {location.specific_address ? ` — ${location.specific_address}` : ''}
                  </p>
                ) : (
                  <p className="flex min-h-[44px] items-center gap-1.5 text-xs font-medium text-red-700 md:min-h-[36px]">
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    No saved location
                  </p>
                )}
              </div>
              <div className="min-w-0">
                <label htmlFor={`${prefix}-delivery-rider`} className={labelClass}>
                  {p.deliverLater ? 'Person to deliver *' : 'Delivered by (Rider) *'}
                </label>
                <select
                  id={`${prefix}-delivery-rider`}
                  aria-invalid={p.invalidField === 'rider'}
                  className={`${fieldClass} ${p.invalidField === 'rider' ? 'border-red-600 ring-2 ring-red-500/20' : ''}`}
                  value={p.riderId}
                  onChange={(e) => p.onRider(e.target.value)}
                >
                  <option value="">{p.deliverLater ? 'Select person to deliver' : 'Select rider'}</option>
                  {riderOptions.length > 0 && (
                    <optgroup label="Riders">
                      {riderOptions.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.full_name}
                          {r.vehicle_plate ? ` (${r.vehicle_plate})` : ''}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {otherStaffOptions.length > 0 && (
                    <optgroup label="Other Staff">
                      {otherStaffOptions.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.full_name} ({s.role.replace('_', ' ')})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
              <div>
                <label htmlFor={`${prefix}-delivery-vehicle`} className={labelClass}>
                  Vehicle
                </label>
                <input
                  id={`${prefix}-delivery-vehicle`}
                  autoCapitalize="characters"
                  className={`${fieldClass} uppercase`}
                  value={p.vehiclePlate}
                  onChange={(e) => p.onVehicle(e.target.value)}
                  placeholder="Plate"
                />
              </div>
            </div>

            {p.deliverLater && (
              <div className="mt-2 rounded-md border border-amber-200 bg-amber-50/60 p-2.5">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[180px_150px_minmax(0,1fr)] lg:items-end">
                  <div>
                    <label htmlFor={`${prefix}-scheduled-date`} className={labelClass}>
                      Delivery date *
                    </label>
                    <input
                      id={`${prefix}-scheduled-date`}
                      type="date"
                      min={p.minScheduledDate}
                      aria-invalid={p.invalidField === 'scheduledDate'}
                      className={`${fieldClass} ${p.invalidField === 'scheduledDate' ? 'border-red-600 ring-2 ring-red-500/20' : ''}`}
                      value={p.scheduledDate}
                      onChange={(e) => p.onScheduledDate(e.target.value)}
                    />
                  </div>
                  <div>
                    <label htmlFor={`${prefix}-scheduled-time`} className={labelClass}>
                      Delivery time *
                    </label>
                    <input
                      id={`${prefix}-scheduled-time`}
                      type="time"
                      aria-invalid={p.invalidField === 'scheduledTime'}
                      className={`${fieldClass} ${p.invalidField === 'scheduledTime' ? 'border-red-600 ring-2 ring-red-500/20' : ''}`}
                      value={p.scheduledTime}
                      onChange={(e) => p.onScheduledTime(e.target.value)}
                    />
                  </div>
                  <div className="text-xs text-amber-950 sm:col-span-2 lg:col-span-1 lg:pb-1.5">
                    {selectedAssignee ? (
                      selectedAssignee.phone ? (
                        <span>
                          Ready to notify <strong>{selectedAssignee.full_name}</strong> ({displayKenyanPhone(selectedAssignee.phone)}) via WhatsApp or SMS after recording.
                        </span>
                      ) : (
                        <span>
                          No phone saved for <strong>{selectedAssignee.full_name}</strong>. WhatsApp will open so you can pick their contact after recording.
                        </span>
                      )
                    ) : (
                      <span>Select a person above to prepare their delivery notification.</span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </>
        );
      })()}
    </section>
  );
}
