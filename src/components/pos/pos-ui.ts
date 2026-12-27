import type { PaymentMethod } from '@/types';

export const fieldBaseClass =
  'min-h-[44px] w-full rounded-md border border-slate-300 bg-white text-base text-slate-900 outline-none transition placeholder:text-slate-500 focus:border-orange-600 focus:ring-2 focus:ring-orange-500/20 disabled:bg-slate-100 disabled:text-slate-600 md:h-9 md:min-h-0 md:text-[13px]';
export const fieldClass = `${fieldBaseClass} px-2.5`;
export const labelClass =
  'mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 md:mb-0.5 md:text-[11px]';

export const CYLINDER_BRANDS = ['SAFE GAS', 'AFRIGAS', 'K-GAS', 'TOTAL', 'OLA', 'PROGAS', 'TOSHA', 'LAKE', 'HASHI', 'SUPA', 'JATEL', 'SEAGAS', 'RAHA', 'BONOKO', 'PURE', 'HUNKER', 'HASS'];
export const WATER_BRANDS = ['KERINGET', 'AQUAMIST'];

export const PAYMENT_METHODS: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'cash', label: 'Cash' },
  { value: 'mpesa', label: 'M-Pesa' },
  { value: 'bank_transfer', label: 'Bank' },
  { value: 'pdq', label: 'Card' },
  { value: 'cheque', label: 'Cheque' },
];
