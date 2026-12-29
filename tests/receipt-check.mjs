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
  normalizeReceiptNumber,
  pickConflictingReceipt,
  formatDuplicateReceiptMessage,
  findDuplicateReceipt,
} = await import('../src/lib/receipt-check.ts');

// normalizeReceiptNumber
assert.equal(normalizeReceiptNumber(' 1042 '), '1042');
assert.equal(normalizeReceiptNumber(''), '');
assert.equal(normalizeReceiptNumber(null), '');
assert.equal(normalizeReceiptNumber(undefined), '');

// pickConflictingReceipt
const rows = [
  { id: 'ord-1', order_number: 'GWG-000001', receipt_number: '1042', client_request_id: 'req-1' },
  { id: 'ord-2', order_number: 'GWG-000002', receipt_number: '1042', client_request_id: 'req-2' },
];
assert.deepEqual(pickConflictingReceipt(rows), rows[0]);
assert.deepEqual(pickConflictingReceipt(rows, { excludeOrderId: 'ord-1' }), rows[1]);
assert.equal(pickConflictingReceipt([rows[0]], { excludeOrderId: 'ord-1' }), null);
assert.deepEqual(pickConflictingReceipt(rows, { clientRequestId: 'req-1' }), rows[1]);
assert.equal(pickConflictingReceipt([rows[0]], { clientRequestId: 'req-1' }), null);
assert.equal(pickConflictingReceipt([]), null);

// formatDuplicateReceiptMessage
assert.equal(
  formatDuplicateReceiptMessage('1042', { order_number: 'GWG-000001' }),
  'Receipt #1042 is already used on sale GWG-000001. Enter a unique receipt number.',
);

// findDuplicateReceipt: empty input skips DB
{
  let called = false;
  const mockSupabase = {
    from() {
      called = true;
      throw new Error('Should not query DB for blank receipt');
    },
  };
  assert.equal(await findDuplicateReceipt(mockSupabase, '   '), null);
  assert.equal(called, false);
}

// findDuplicateReceipt: verifies query filters and returns conflict
{
  const calls = [];
  const mockSupabase = {
    from(table) {
      calls.push(['from', table]);
      return {
        select(cols) {
          calls.push(['select', cols]);
          return this;
        },
        eq(col, val) {
          calls.push(['eq', col, val]);
          return this;
        },
        neq(col, val) {
          calls.push(['neq', col, val]);
          return this;
        },
        async limit(n) {
          calls.push(['limit', n]);
          return {
            data: [{ id: 'ord-9', order_number: 'GWG-000009', receipt_number: '1042', client_request_id: 'req-9' }],
            error: null,
          };
        },
      };
    },
  };

  const match = await findDuplicateReceipt(mockSupabase, ' 1042 ', { excludeOrderId: 'ord-1' });
  assert.deepEqual(match, {
    id: 'ord-9',
    order_number: 'GWG-000009',
    receipt_number: '1042',
    client_request_id: 'req-9',
  });
  assert.deepEqual(calls, [
    ['from', 'orders'],
    ['select', 'id, order_number, receipt_number, customer_name, client_request_id'],
    ['eq', 'receipt_number', '1042'],
    ['neq', 'delivery_status', 'cancelled'],
    ['limit', 5],
  ]);

  const selfMatch = await findDuplicateReceipt(mockSupabase, '1042', { excludeOrderId: 'ord-9' });
  assert.equal(selfMatch, null);

  const idempotentMatch = await findDuplicateReceipt(mockSupabase, '1042', { clientRequestId: 'req-9' });
  assert.equal(idempotentMatch, null);
}

// findDuplicateReceipt: propagates DB errors
{
  const failingSupabase = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        neq() { return this; },
        async limit() {
          return { data: null, error: { message: 'connection reset' } };
        },
      };
    },
  };
  await assert.rejects(
    () => findDuplicateReceipt(failingSupabase, '1042'),
    /Could not verify receipt number uniqueness: connection reset/,
  );
}

console.log('receipt-check ok');
