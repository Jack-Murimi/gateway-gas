'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useStore } from '@/context/store-context';
import { translations } from '@/lib/i18n';
import { useLocale } from '@/lib/use-locale';
import { useModalDialog } from '@/components/pos/use-modal-dialog';
import {
  Flame,
  LayoutDashboard,
  ShoppingCart,
  Package,
  Receipt,
  Send,
  Bike,
  Users,
  LogOut,
  MoreHorizontal,
  X,
  Languages,
  FileText,
  ChevronDown,
  Banknote,
  Bell,
  CalendarClock,
  MessageCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  buildDeliveryWhatsAppUrl,
  formatScheduledDeliveryEAT,
  getOrderScheduledAt,
  stripScheduledTag,
} from '@/lib/scheduled-delivery';

function initialsOf(name?: string | null) {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'GG';
  return (parts[0][0] + (parts[1]?.[0] || '')).toUpperCase();
}

export function Navbar() {
  const { currentUser, orders, staffList, branches, markDeliveryNotified, logout } = useStore();
  const [showMoreDrawer, setShowMoreDrawer] = useState(false);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [locale, setLocale] = useLocale();
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const accountTriggerRef = useRef<HTMLButtonElement>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const notificationsTriggerRef = useRef<HTMLButtonElement>(null);
  const moreDrawerRef = useRef<HTMLElement>(null);
  const pathname = usePathname();

  const closeMoreDrawer = useCallback(() => setShowMoreDrawer(false), []);
  useModalDialog(showMoreDrawer, closeMoreDrawer, moreDrawerRef);

  useEffect(() => {
    if (!showAccountMenu) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(event.target as Node)) {
        setShowAccountMenu(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setShowAccountMenu(false);
        accountTriggerRef.current?.focus();
        return;
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const items = Array.from(
        accountMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []
      );
      if (items.length === 0) return;
      event.preventDefault();
      const idx = items.indexOf(document.activeElement as HTMLElement);
      if (event.key === 'Home') {
        items[0].focus();
      } else if (event.key === 'End') {
        items[items.length - 1].focus();
      } else if (event.key === 'ArrowDown') {
        items[(idx + 1) % items.length].focus();
      } else if (event.key === 'ArrowUp') {
        items[(idx - 1 + items.length) % items.length].focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showAccountMenu]);

  useEffect(() => {
    if (!showNotifications) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (notificationsRef.current && !notificationsRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setShowNotifications(false);
        notificationsTriggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showNotifications]);

  useEffect(() => {
    setShowMoreDrawer(false);
    setShowAccountMenu(false);
    setShowNotifications(false);
  }, [pathname]);

  const toggleLocale = () => {
    setLocale(locale === 'en' ? 'sw' : 'en');
  };

  const isAuthRoute =
    pathname === '/login' ||
    pathname === '/signup' ||
    pathname === '/reset-password' ||
    pathname === '/pending';
  if (!currentUser || isAuthRoute) return null;

  const isDeskStaff = ['admin', 'director', 'operator'].includes(currentUser.role);
  const pendingNotifications =
    currentUser.approval_status === 'approved'
      ? orders
          .filter((o) => {
            if (o.is_pos_walkin) return false;
            if (o.delivery_status === 'delivered' || o.delivery_status === 'cancelled') return false;
            const isMine = o.rider_id === currentUser.id || o.rider_ids?.includes(currentUser.id);
            if (isDeskStaff) return isMine || Boolean(getOrderScheduledAt(o));
            return isMine;
          })
          .sort((a, b) => {
            const aMine = a.rider_id === currentUser.id || a.rider_ids?.includes(currentUser.id) ? 0 : 1;
            const bMine = b.rider_id === currentUser.id || b.rider_ids?.includes(currentUser.id) ? 0 : 1;
            if (aMine !== bMine) return aMine - bMine;
            const aKey = getOrderScheduledAt(a) || a.assigned_at || a.created_at;
            const bKey = getOrderScheduledAt(b) || b.assigned_at || b.created_at;
            return new Date(aKey).getTime() - new Date(bKey).getTime();
          })
      : [];

  const t = translations[locale];
  const allNavLinks = [
    { href: '/', label: t.navOverview, icon: LayoutDashboard, roles: ['admin', 'director', 'operator'] },
    { href: '/sales', label: t.navPOS, icon: ShoppingCart, roles: ['admin', 'director', 'operator', 'sales_rep'] },
    { href: '/inventory', label: t.navStock, icon: Package, roles: ['admin', 'director', 'operator', 'sales_rep'] },
    { href: '/customers', label: t.navCustomers, icon: Users, roles: ['admin', 'director', 'operator'] },
    { href: '/purchases', label: t.navPurchases, icon: Receipt, roles: ['admin', 'director', 'operator'] },
    { href: '/expenses', label: t.navExpenses, icon: Banknote, roles: ['admin', 'director'] },
    { href: '/operations', label: t.navDispatch, icon: Send, roles: ['admin', 'director', 'operator'] },
    { href: '/reports', label: t.navReports, icon: FileText, roles: ['admin', 'director', 'operator', 'sales_rep'] },
    { href: '/rider', label: t.navDeliveries, icon: Bike, roles: ['rider', 'admin'] },
    { href: '/staff', label: t.navStaff, icon: Users, roles: ['admin', 'director'] },
  ];

  const roleLinks = allNavLinks.filter(
    (link) => currentUser.approval_status === 'approved' && link.roles.includes(currentUser.role)
  );

  const isOverflow = roleLinks.length > 4;
  const primaryMobileTabs = isOverflow ? roleLinks.slice(0, 3) : roleLinks;
  const overflowMobileTabs = isOverflow ? roleLinks.slice(3) : [];
  const isActive = (href: string) =>
    href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
  const isOverflowActive = overflowMobileTabs.some((link) => isActive(link.href));

  const roleLabel = currentUser.role.replace('_', ' ');
  const firstName = currentUser.full_name?.trim().split(/\s+/)[0] || 'Account';

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-white/90">
        <div className="mx-auto max-w-[1440px] px-3 sm:px-4 lg:px-5">
          <div className="flex h-14 items-center justify-between gap-3 sm:h-16">
            {/* Brand */}
            <Link
              href={currentUser.role === 'sales_rep' ? '/sales' : currentUser.role === 'rider' ? '/rider' : '/'}
              aria-label="Gateway Gas home"
              className="flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-700 text-white sm:h-9 sm:w-9">
                <Flame className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
              </span>
              <span className="leading-none">
                <span className="block whitespace-nowrap text-sm font-bold tracking-tight text-slate-900">
                  Gateway Gas
                </span>
                <span className="mt-0.5 hidden text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-600 2xl:block">
                  Operations
                </span>
              </span>
            </Link>

            {/* Primary Desktop Nav */}
            <nav
              aria-label="Main navigation"
              className="hidden min-w-0 flex-1 items-center justify-center gap-0.5 overflow-x-auto px-1 lg:flex xl:gap-1"
            >
              {roleLinks.map((link) => {
                const Icon = link.icon;
                const active = isActive(link.href);
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={active ? 'page' : undefined}
                    className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 xl:px-2.5 xl:py-2 xl:text-[13px] ${
                      active
                        ? 'bg-slate-900 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0 xl:h-4 xl:w-4" aria-hidden="true" />
                    <span>{link.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="flex shrink-0 items-center gap-2">
              {currentUser.approval_status === 'approved' && (
                <div ref={notificationsRef} className="relative shrink-0">
                  <button
                    ref={notificationsTriggerRef}
                    type="button"
                    onClick={() => {
                      setShowNotifications((v) => !v);
                      setShowAccountMenu(false);
                    }}
                    aria-label="Pending delivery notifications"
                    aria-haspopup="dialog"
                    aria-expanded={showNotifications}
                    className="relative flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 sm:h-9 sm:w-9"
                  >
                    <Bell className="h-4 w-4" aria-hidden="true" />
                    {pendingNotifications.length > 0 && (
                      <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-amber-600 px-1 text-[10px] font-bold tabular-nums text-white shadow-sm">
                        {pendingNotifications.length > 9 ? '9+' : pendingNotifications.length}
                      </span>
                    )}
                  </button>

                  {showNotifications && (
                    <div
                      role="dialog"
                      aria-label="Pending deliveries"
                      className="fixed inset-x-3 top-16 z-50 rounded-xl border border-slate-200 bg-white p-3 shadow-xl ring-1 ring-slate-950/5 sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-80"
                    >
                      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                        <p className="text-sm font-bold text-slate-900">Pending deliveries</p>
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold tabular-nums text-amber-900">
                          {pendingNotifications.length}
                        </span>
                      </div>

                      {pendingNotifications.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-600">No pending scheduled deliveries.</p>
                      ) : (
                        <ul className="mt-2 max-h-72 divide-y divide-slate-100 overflow-y-auto">
                          {pendingNotifications.slice(0, 8).map((order) => {
                            const scheduledAt = getOrderScheduledAt(order);
                            const assigneeId = order.rider_id || order.rider_ids?.[0] || '';
                            const assignee = assigneeId ? staffList.find((s) => s.id === assigneeId) : undefined;
                            const branchName = branches.find((b) => b.id === order.branch_id)?.name || null;
                            const notifyUrl = buildDeliveryWhatsAppUrl(assignee?.phone, {
                              assigneeName: assignee?.full_name || 'Rider',
                              scheduledDeliveryAt: scheduledAt,
                              receiptNumber: order.receipt_number,
                              orderNumber: order.order_number,
                              customerName: order.customer_name,
                              customerPhone: order.customer_phone,
                              deliveryEstate: order.delivery_estate,
                              deliveryAddress: order.delivery_address,
                              branchName,
                              items: (order.items || []).map((item) => ({
                                name: `${item.outgoing_brand}${item.cylinder_size_kg ? ` ${item.cylinder_size_kg}kg` : ''}`,
                                quantity: item.quantity,
                                orderType: item.order_type,
                              })),
                              totalKes: Number(order.total_kes || 0),
                              paymentStatus: order.payment_status,
                              paymentMethod: order.payment_method,
                              comment: stripScheduledTag(order.sale_comment),
                            });

                            return (
                              <li key={order.id} className="space-y-1.5 py-2.5 text-left">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-bold text-slate-900">{order.customer_name}</p>
                                    <p className="truncate text-[11px] text-slate-600">
                                      {order.delivery_estate || 'Location pending'}
                                      {assignee ? ` · ${assignee.full_name}` : ' · Unassigned'}
                                    </p>
                                  </div>
                                  <span className="shrink-0 font-mono text-[11px] font-semibold text-slate-700">
                                    #{order.receipt_number || order.order_number}
                                  </span>
                                </div>
                                {scheduledAt && (
                                  <p className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">
                                    <CalendarClock className="h-3 w-3 shrink-0 text-amber-700" aria-hidden="true" />
                                    {formatScheduledDeliveryEAT(scheduledAt)} EAT
                                  </p>
                                )}
                                {isDeskStaff && (
                                  <div>
                                    <a
                                      href={notifyUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      onClick={() => void markDeliveryNotified(order.id)}
                                      className="inline-flex min-h-[32px] items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100"
                                    >
                                      <MessageCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                      Notify {assignee?.full_name || 'person'}
                                    </a>
                                  </div>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      <div className="mt-2 border-t border-slate-100 pt-2">
                        <Link
                          href={currentUser.role === 'rider' ? '/rider' : '/operations'}
                          onClick={() => setShowNotifications(false)}
                          className="flex min-h-[40px] w-full items-center justify-center rounded-lg bg-slate-100 text-xs font-semibold text-slate-900 hover:bg-slate-200 sm:min-h-[34px]"
                        >
                          {currentUser.role === 'rider' ? 'Open My Run Sheet' : 'Open Dispatch Board'}
                        </Link>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Compact Account Menu (contains Language switch + Profile + Sign out) */}
              <div ref={accountMenuRef} className="relative shrink-0">
                <button
                  ref={accountTriggerRef}
                  type="button"
                  onClick={() => {
                    setShowAccountMenu((v) => !v);
                    setShowNotifications(false);
                  }}
                  aria-label="Account menu"
                  aria-haspopup="menu"
                  aria-expanded={showAccountMenu}
                  className="flex min-h-[44px] items-center gap-2 rounded-full border border-slate-200 bg-white pl-1.5 pr-3 text-left transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 sm:min-h-[36px] sm:h-9 sm:pl-1 sm:pr-2.5"
                >
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
                    {initialsOf(currentUser.full_name)}
                  </span>
                  <span className="hidden max-w-[140px] shrink-0 truncate whitespace-nowrap text-xs font-semibold text-slate-800 sm:block">
                    {firstName}
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform ${showAccountMenu ? 'rotate-180' : ''}`}
                  />
                </button>

                {showAccountMenu && (
                  <div
                    role="menu"
                    aria-label="Account options"
                    className="absolute right-0 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-xl ring-1 ring-slate-950/5"
                  >
                    <div className="border-b border-slate-100 px-2.5 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-bold text-slate-900">{currentUser.full_name}</p>
                        <Badge variant={currentUser.role === 'admin' ? 'purple' : currentUser.role === 'rider' ? 'warning' : 'default'}>
                          {roleLabel}
                        </Badge>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-600">{currentUser.email}</p>
                    </div>

                    <div className="mt-1 space-y-0.5">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={toggleLocale}
                        className="flex min-h-[44px] w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 sm:min-h-[36px]"
                      >
                        <span className="flex items-center gap-2">
                          <Languages className="h-4 w-4 text-brand-600" aria-hidden="true" />
                          Language
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-800">
                          {locale === 'en' ? 'English → SW' : 'Kiswahili → EN'}
                        </span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={logout}
                        className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 sm:min-h-[36px]"
                      >
                        <LogOut className="h-4 w-4" aria-hidden="true" />
                        Sign out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </header>

      {roleLinks.length > 0 && (
        <nav
          aria-label="Mobile navigation"
          className="fixed inset-x-0 bottom-0 z-40 flex min-h-16 w-full max-w-[100vw] items-stretch border-t border-slate-200 bg-white px-1 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_24px_rgba(15,23,42,0.08)] supports-[backdrop-filter]:bg-white/95 supports-[backdrop-filter]:backdrop-blur lg:hidden"
        >
          {primaryMobileTabs.map((link) => {
            const Icon = link.icon;
            const active = isActive(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? 'page' : undefined}
                className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-2 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-600 ${
                  active ? 'text-brand-700' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span className={`flex h-8 w-10 items-center justify-center rounded-xl transition-colors ${active ? 'bg-brand-50' : ''}`}>
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="max-w-full truncate leading-tight">{link.label}</span>
              </Link>
            );
          })}

          {isOverflow && (
            <button
              type="button"
              onClick={() => setShowMoreDrawer(true)}
              aria-haspopup="dialog"
              aria-expanded={showMoreDrawer}
              className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-2 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-600 ${
                isOverflowActive || showMoreDrawer ? 'text-brand-700' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span className={`flex h-8 w-10 items-center justify-center rounded-xl ${isOverflowActive || showMoreDrawer ? 'bg-brand-50' : ''}`}>
                <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
              </span>
              <span>More</span>
            </button>
          )}
        </nav>
      )}

      {showMoreDrawer && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end lg:hidden">
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-[2px]"
            onClick={closeMoreDrawer}
          />
          <section
            ref={moreDrawerRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="mobile-more-title"
            tabIndex={-1}
            className="relative max-h-[80dvh] overflow-y-auto rounded-t-3xl border-t border-slate-200 bg-white px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-4 shadow-2xl outline-none"
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-300" aria-hidden="true" />
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 id="mobile-more-title" className="text-sm font-bold text-slate-900">
                  More destinations
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">Management and account pages</p>
              </div>
              <button
                type="button"
                onClick={closeMoreDrawer}
                aria-label="Close menu"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-700 transition hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 sm:h-9 sm:w-9"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {overflowMobileTabs.map((link) => {
                const Icon = link.icon;
                const active = isActive(link.href);
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={closeMoreDrawer}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-12 items-center gap-3 rounded-xl border px-3.5 py-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span>{link.label}</span>
                  </Link>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
