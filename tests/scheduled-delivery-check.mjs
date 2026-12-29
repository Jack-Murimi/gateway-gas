import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const target = path.join(root, 'src', specifier.slice(2));
      const candidates = [target, `${target}.ts`, path.join(target, 'index.ts')];
      const filePath = candidates.find((p) => fs.existsSync(p) && fs.statSync(p).isFile());
      if (filePath) return { url: pathToFileURL(filePath).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const {
  todayDateEAT,
  defaultScheduledSlotEAT,
  buildScheduledTimestampEAT,
  extractScheduledDateEAT,
  extractScheduledTimeEAT,
  formatScheduledDeliveryEAT,
  embedScheduledTag,
  parseScheduledTag,
  stripScheduledTag,
  getOrderScheduledAt,
  buildDeliveryNotificationMessage,
  buildDeliveryWhatsAppUrl,
  buildDeliverySmsUrl,
} = await import('../src/lib/scheduled-delivery.ts');

// todayDateEAT handles UTC->EAT (+03:00) date boundary
assert.equal(todayDateEAT(new Date('2026-12-29T20:30:00Z')), '2026-12-29');
assert.equal(todayDateEAT(new Date('2026-12-29T21:30:00Z')), '2026-12-30');

// defaultScheduledSlotEAT: daytime (+60m rounded up to 30m)
assert.deepEqual(
  defaultScheduledSlotEAT(new Date('2026-12-29T07:10:00Z')), // 10:10 EAT -> +60m = 11:10 -> 11:30
  { date: '2026-12-29', time: '11:30' },
);
assert.deepEqual(
  defaultScheduledSlotEAT(new Date('2026-12-29T07:00:00Z')), // 10:00 EAT -> +60m = 11:00 -> 11:00
  { date: '2026-12-29', time: '11:00' },
);
assert.deepEqual(
  defaultScheduledSlotEAT(new Date('2026-12-29T17:00:00Z')), // 20:00 EAT -> +60m = 21:00 -> 21:00
  { date: '2026-12-29', time: '21:00' },
);
// Late evening rollover (> 21:00 EAT) -> next day 08:00
assert.deepEqual(
  defaultScheduledSlotEAT(new Date('2026-12-29T17:05:00Z')), // 20:05 EAT -> +60m = 21:05 -> 21:30 (> 21:00)
  { date: '2026-12-30', time: '08:00' },
);
assert.deepEqual(
  defaultScheduledSlotEAT(new Date('2026-12-29T20:30:00Z')), // 23:30 EAT -> next day 08:00
  { date: '2026-12-30', time: '08:00' },
);
// Rollover after UTC midnight / month boundary
assert.deepEqual(
  defaultScheduledSlotEAT(new Date('2026-12-31T19:00:00Z')), // 22:00 EAT -> 2027-01-01 08:00
  { date: '2027-01-01', time: '08:00' },
);

// Round-trip build/extract helpers
const iso = buildScheduledTimestampEAT('2026-12-30', '14:30');
assert.equal(iso, '2026-12-30T11:30:00.000Z');
assert.equal(extractScheduledDateEAT(iso), '2026-12-30');
assert.equal(extractScheduledTimeEAT(iso), '14:30');
assert.equal(buildScheduledTimestampEAT('2026-02-31', '14:30'), null);
assert.equal(buildScheduledTimestampEAT('2026-12-30', '25:00'), null);
assert.equal(buildScheduledTimestampEAT('', '14:30'), null);
assert.equal(extractScheduledDateEAT('not-a-date'), '');
assert.equal(extractScheduledTimeEAT(null), '');
assert.ok(formatScheduledDeliveryEAT(iso).includes('14:30'));

// Comment tag embed / parse / strip idempotency
const tagged = embedScheduledTag('Call gate guard', iso);
assert.equal(tagged, '[Scheduled: 2026-12-30 14:30 EAT] · Call gate guard');
assert.equal(embedScheduledTag(tagged, iso), tagged);
const updatedIso = buildScheduledTimestampEAT('2026-12-31', '09:00');
assert.equal(embedScheduledTag(tagged, updatedIso), '[Scheduled: 2026-12-31 09:00 EAT] · Call gate guard');
assert.equal(embedScheduledTag('', iso), '[Scheduled: 2026-12-30 14:30 EAT]');
assert.equal(parseScheduledTag(tagged), iso);
assert.equal(stripScheduledTag(tagged), 'Call gate guard');
assert.equal(stripScheduledTag('[Scheduled: 2026-12-30 14:30 EAT]'), '');
assert.equal(stripScheduledTag('Leave at reception'), 'Leave at reception');

// getOrderScheduledAt prefers column over fallback comment tag
assert.equal(
  getOrderScheduledAt({ scheduled_delivery_at: updatedIso, sale_comment: tagged }),
  updatedIso,
);
assert.equal(
  getOrderScheduledAt({ scheduled_delivery_at: null, sale_comment: tagged }),
  iso,
);
assert.equal(
  getOrderScheduledAt({ scheduled_delivery_at: null, sale_comment: 'Plain comment' }),
  null,
);

// Notification message + WhatsApp & SMS links (paid)
const paidPayload = {
  assigneeName: 'Brian Otieno',
  scheduledDeliveryAt: iso,
  receiptNumber: '1042',
  orderNumber: 'GWG-000104',
  customerName: 'Amina Hassan',
  customerPhone: '0712345678',
  deliveryEstate: 'Kilimani',
  deliveryAddress: 'Apt 4B, Ring Rd',
  branchName: 'Kilimani Hub',
  items: [{ name: 'ProGas 13kg', quantity: 2, orderType: 'refill' }],
  totalKes: 5600,
  paymentStatus: 'paid',
  paymentMethod: 'mpesa',
  comment: tagged,
};

const paidMsg = buildDeliveryNotificationMessage(paidPayload);
assert.ok(paidMsg.includes('*PENDING DELIVERY — GATEWAY GAS*'));
assert.ok(paidMsg.includes('Hi Brian Otieno'));
assert.ok(paidMsg.includes('14:30'));
assert.ok(paidMsg.includes('Receipt #1042 (GWG-000104)'));
assert.ok(paidMsg.includes('Branch: Kilimani Hub'));
assert.ok(paidMsg.includes('Customer: Amina Hassan (0712345678)'));
assert.ok(paidMsg.includes('Location: Kilimani — Apt 4B, Ring Rd'));
assert.ok(paidMsg.includes('- 2x ProGas 13kg (refill)'));
assert.ok(paidMsg.includes('Payment: PAID (MPESA)'));
assert.ok(paidMsg.includes('Note: Call gate guard'));
assert.ok(!paidMsg.includes('[Scheduled:'));

const waWithPhone = buildDeliveryWhatsAppUrl('0722111222', paidPayload);
assert.ok(waWithPhone.startsWith('https://wa.me/254722111222?text='));
assert.equal(decodeURIComponent(waWithPhone.split('?text=')[1]), paidMsg);

const waNoPhone = buildDeliveryWhatsAppUrl('', paidPayload);
assert.ok(waNoPhone.startsWith('https://wa.me/?text='));

const smsWithPhone = buildDeliverySmsUrl('0722111222', paidPayload);
assert.ok(smsWithPhone && smsWithPhone.startsWith('sms:+254722111222?body='));
assert.equal(decodeURIComponent(smsWithPhone.split('?body=')[1]), paidMsg);
assert.equal(buildDeliverySmsUrl('', paidPayload), null);
assert.equal(buildDeliverySmsUrl('1234', paidPayload), null);

// Unpaid delivery message includes COLLECT KES amount
const unpaidMsg = buildDeliveryNotificationMessage({
  ...paidPayload,
  paymentStatus: 'pending',
  paymentMethod: 'cash',
  comment: null,
});
assert.ok(unpaidMsg.includes('Payment: COLLECT KES 5,600 (Unpaid)'));
assert.ok(!unpaidMsg.includes('Note:'));

console.log('scheduled-delivery ok');
