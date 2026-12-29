import { formatKES, normalizeKenyanPhone } from '@/lib/formatters';

const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;
const SCHEDULED_TAG_RE = /\[Scheduled:\s*(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})\s+EAT\]/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function formatEatDate(date: Date): string {
  const eat = new Date(date.getTime() + EAT_OFFSET_MS);
  const y = eat.getUTCFullYear();
  const m = String(eat.getUTCMonth() + 1).padStart(2, '0');
  const d = String(eat.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatEatTime(date: Date): string {
  const eat = new Date(date.getTime() + EAT_OFFSET_MS);
  const hh = String(eat.getUTCHours()).padStart(2, '0');
  const mm = String(eat.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/** Return today's YYYY-MM-DD date in East Africa Time (UTC+03:00). */
export function todayDateEAT(now: Date = new Date()): string {
  return formatEatDate(now);
}

/**
 * Default scheduled delivery slot in EAT:
 * adds 60 minutes to `now` and rounds up to the next 30-minute mark.
 * If that exceeds 21:00 EAT or crosses midnight, rolls over to tomorrow at 08:00 EAT.
 */
export function defaultScheduledSlotEAT(now: Date = new Date()): { date: string; time: string } {
  const eatNow = new Date(now.getTime() + EAT_OFFSET_MS);
  const today = formatEatDate(now);

  const plusHourMs = eatNow.getTime() + 60 * 60 * 1000;
  const halfHourMs = 30 * 60 * 1000;
  const roundedMs = Math.ceil(plusHourMs / halfHourMs) * halfHourMs;
  const roundedEat = new Date(roundedMs);

  const roundedDate = [
    roundedEat.getUTCFullYear(),
    String(roundedEat.getUTCMonth() + 1).padStart(2, '0'),
    String(roundedEat.getUTCDate()).padStart(2, '0'),
  ].join('-');
  const hour = roundedEat.getUTCHours();
  const minute = roundedEat.getUTCMinutes();
  const minutesOfDay = hour * 60 + minute;

  if (roundedDate !== today || minutesOfDay > 21 * 60) {
    const tomorrowEat = new Date(
      Date.UTC(eatNow.getUTCFullYear(), eatNow.getUTCMonth(), eatNow.getUTCDate() + 1),
    );
    const tomorrowDate = [
      tomorrowEat.getUTCFullYear(),
      String(tomorrowEat.getUTCMonth() + 1).padStart(2, '0'),
      String(tomorrowEat.getUTCDate()).padStart(2, '0'),
    ].join('-');
    return { date: tomorrowDate, time: '08:00' };
  }

  return {
    date: roundedDate,
    time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

/** Convert YYYY-MM-DD and HH:mm in EAT (+03:00) into an ISO timestamp string. */
export function buildScheduledTimestampEAT(dateStr: string, timeStr: string): string | null {
  const d = (dateStr || '').trim();
  const t = (timeStr || '').trim();
  if (!DATE_RE.test(d) || !TIME_RE.test(t)) return null;

  const parsed = new Date(`${d}T${t}:00+03:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  if (formatEatDate(parsed) !== d || formatEatTime(parsed) !== t) return null;
  return parsed.toISOString();
}

/** Extract YYYY-MM-DD in EAT from an ISO timestamp. */
export function extractScheduledDateEAT(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return formatEatDate(d);
}

/** Extract HH:mm in EAT from an ISO timestamp. */
export function extractScheduledTimeEAT(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return formatEatTime(d);
}

/** Format an ISO timestamp in Africa/Nairobi EAT, e.g. "Tue, 30 Dec 2026, 14:30". */
export function formatScheduledDeliveryEAT(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-KE', {
    timeZone: 'Africa/Nairobi',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/** Remove any `[Scheduled: YYYY-MM-DD HH:mm EAT]` tag and adjacent separator from a comment. */
export function stripScheduledTag(comment?: string | null): string {
  if (!comment) return '';
  return comment
    .replace(/\s*·?\s*\[Scheduled:\s*\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}\s+EAT\]\s*·?\s*/gi, ' · ')
    .replace(/^\s*·\s*|\s*·\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Prefix a comment with `[Scheduled: YYYY-MM-DD HH:mm EAT]` (idempotent).
 * Used as a backwards-compatible fallback if the live DB does not yet have
 * the `scheduled_delivery_at` column.
 */
export function embedScheduledTag(comment: string | null | undefined, scheduledIso: string): string {
  const clean = stripScheduledTag(comment);
  const datePart = extractScheduledDateEAT(scheduledIso);
  const timePart = extractScheduledTimeEAT(scheduledIso);
  if (!datePart || !timePart) return clean;
  const tag = `[Scheduled: ${datePart} ${timePart} EAT]`;
  return clean ? `${tag} · ${clean}` : tag;
}

/** Parse `[Scheduled: YYYY-MM-DD HH:mm EAT]` from a comment into an ISO string. */
export function parseScheduledTag(comment?: string | null): string | null {
  if (!comment) return null;
  const match = comment.match(SCHEDULED_TAG_RE);
  if (!match) return null;
  return buildScheduledTimestampEAT(match[1], match[2]);
}

/** Return the scheduled delivery ISO timestamp from the column or legacy comment tag. */
export function getOrderScheduledAt(order: {
  scheduled_delivery_at?: string | null;
  sale_comment?: string | null;
}): string | null {
  if (order.scheduled_delivery_at) {
    const d = new Date(order.scheduled_delivery_at);
    if (!Number.isNaN(d.getTime())) return order.scheduled_delivery_at;
  }
  return parseScheduledTag(order.sale_comment);
}

export interface DeliveryNotificationPayload {
  assigneeName?: string | null;
  scheduledDeliveryAt?: string | null;
  receiptNumber?: string | null;
  orderNumber: string;
  customerName: string;
  customerPhone?: string | null;
  deliveryEstate?: string | null;
  deliveryAddress?: string | null;
  branchName?: string | null;
  items: Array<{ name: string; quantity: number; orderType: string }>;
  totalKes: number;
  paymentStatus: string;
  paymentMethod?: string | null;
  comment?: string | null;
}

function normalizedPhoneDigits(phone?: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 9) return '';
  return normalizeKenyanPhone(phone).replace(/\D/g, '');
}

/** Build a clear WhatsApp/SMS message notifying the assigned person of a pending delivery. */
export function buildDeliveryNotificationMessage(payload: DeliveryNotificationPayload): string {
  const assignee = payload.assigneeName?.trim() || 'Rider';
  const when = formatScheduledDeliveryEAT(payload.scheduledDeliveryAt);
  const receipt = payload.receiptNumber?.trim();
  const ticketRef = receipt ? `Receipt #${receipt} (${payload.orderNumber})` : `Ticket ${payload.orderNumber}`;
  const locationParts = [payload.deliveryEstate?.trim(), payload.deliveryAddress?.trim()].filter(Boolean);
  const locationText = locationParts.length > 0 ? locationParts.join(' — ') : 'Confirm location with customer';
  const customerPhone =
    payload.customerPhone && payload.customerPhone !== '+254700000000' ? payload.customerPhone.trim() : '';
  const cleanComment = stripScheduledTag(payload.comment);
  const paymentLine =
    payload.paymentStatus === 'paid'
      ? `Payment: PAID (${(payload.paymentMethod || 'PAID').toUpperCase()})`
      : `Payment: COLLECT ${formatKES(payload.totalKes)} (Unpaid)`;

  const lines = [
    '*PENDING DELIVERY — GATEWAY GAS*',
    `Hi ${assignee}, you have a pending delivery scheduled:`,
    ...(when ? [`When: ${when} EAT`] : []),
    `Order: ${ticketRef}`,
    ...(payload.branchName?.trim() ? [`Branch: ${payload.branchName.trim()}`] : []),
    `Customer: ${payload.customerName}${customerPhone ? ` (${customerPhone})` : ''}`,
    `Location: ${locationText}`,
    'Items:',
    ...payload.items.map((it) => `- ${it.quantity}x ${it.name} (${it.orderType})`),
    paymentLine,
    ...(cleanComment ? [`Note: ${cleanComment}`] : []),
  ];

  return lines.join('\n');
}

/** Build a wa.me deep link for sending the pending delivery notification via WhatsApp. */
export function buildDeliveryWhatsAppUrl(
  assigneePhone: string | null | undefined,
  payload: DeliveryNotificationPayload,
): string {
  const text = encodeURIComponent(buildDeliveryNotificationMessage(payload));
  const digits = normalizedPhoneDigits(assigneePhone);
  return digits ? `https://wa.me/${digits}?text=${text}` : `https://wa.me/?text=${text}`;
}

/** Build an sms: link when the assigned person has a valid phone number saved. */
export function buildDeliverySmsUrl(
  assigneePhone: string | null | undefined,
  payload: DeliveryNotificationPayload,
): string | null {
  const digits = normalizedPhoneDigits(assigneePhone);
  if (!digits) return null;
  const e164 = normalizeKenyanPhone(assigneePhone as string);
  return `sms:${e164}?body=${encodeURIComponent(buildDeliveryNotificationMessage(payload))}`;
}
