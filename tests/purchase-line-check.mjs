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

const { applyInvoiceLinePatch, computeLinePostedTotal, formatCostDecimal } = await import(
  '../src/lib/purchase-line.ts'
);

const makeLine = (overrides = {}) => ({
  key: 'line-1',
  product_id: 'prod-1',
  description: 'JAPELI 20L',
  quantity: '1',
  unit_cost_kes: '',
  line_total_kes: '',
  cost_mode: 'unit',
  track_stock: true,
  stock_mode: 'complete',
  ...overrides,
});

// 1. Unit cost -> computes total
{
  const line = applyInvoiceLinePatch(makeLine({ quantity: '15' }), { unit_cost_kes: '400' });
  assert.equal(line.cost_mode, 'unit');
  assert.equal(line.unit_cost_kes, '400');
  assert.equal(line.line_total_kes, '6000');
}

// 2. Total cost -> computes unit cost (exact and rounded)
{
  const exact = applyInvoiceLinePatch(makeLine({ quantity: '15' }), { line_total_kes: '6000' });
  assert.equal(exact.cost_mode, 'total');
  assert.equal(exact.line_total_kes, '6000');
  assert.equal(exact.unit_cost_kes, '400');

  const rounded = applyInvoiceLinePatch(makeLine({ quantity: '60' }), { line_total_kes: '2500' });
  assert.equal(rounded.cost_mode, 'total');
  assert.equal(rounded.line_total_kes, '2500');
  assert.equal(rounded.unit_cost_kes, '41.67');
}

// 3. Changing qty in 'unit' mode keeps unit cost fixed and updates total
{
  const initial = applyInvoiceLinePatch(makeLine({ quantity: '2' }), { unit_cost_kes: '150' });
  const updated = applyInvoiceLinePatch(initial, { quantity: '5' });
  assert.equal(updated.cost_mode, 'unit');
  assert.equal(updated.unit_cost_kes, '150');
  assert.equal(updated.line_total_kes, '750');
}

// 4. Changing qty in 'total' mode keeps total fixed and recalculates unit cost
{
  const initial = applyInvoiceLinePatch(makeLine({ quantity: '1' }), { line_total_kes: '2500' });
  const updated = applyInvoiceLinePatch(initial, { quantity: '60' });
  assert.equal(updated.cost_mode, 'total');
  assert.equal(updated.line_total_kes, '2500');
  assert.equal(updated.unit_cost_kes, '41.67');
}

// 5. Clearing unit cost clears total; clearing total clears unit cost
{
  const fromUnit = applyInvoiceLinePatch(makeLine({ quantity: '10', unit_cost_kes: '50', line_total_kes: '500' }), {
    unit_cost_kes: '',
  });
  assert.equal(fromUnit.line_total_kes, '');
  assert.equal(fromUnit.cost_mode, 'unit');

  const fromTotal = applyInvoiceLinePatch(
    makeLine({ quantity: '10', unit_cost_kes: '50', line_total_kes: '500', cost_mode: 'total' }),
    { line_total_kes: '' },
  );
  assert.equal(fromTotal.unit_cost_kes, '');
  assert.equal(fromTotal.cost_mode, 'total');
}

// 6. Zero/empty qty when entering total leaves unit_cost_kes blank, then positive qty computes it
{
  const zeroQty = applyInvoiceLinePatch(makeLine({ quantity: '0' }), { line_total_kes: '1200' });
  assert.equal(zeroQty.cost_mode, 'total');
  assert.equal(zeroQty.unit_cost_kes, '');
  assert.equal(zeroQty.line_total_kes, '1200');

  const emptyQty = applyInvoiceLinePatch(makeLine({ quantity: '' }), { line_total_kes: '1200' });
  assert.equal(emptyQty.unit_cost_kes, '');

  const restored = applyInvoiceLinePatch(zeroQty, { quantity: '4' });
  assert.equal(restored.unit_cost_kes, '300');
  assert.equal(restored.line_total_kes, '1200');
}

// 7. Zero cost is valid in both modes and computeLinePostedTotal matches DB rounding
{
  const zeroUnit = applyInvoiceLinePatch(makeLine({ quantity: '5' }), { unit_cost_kes: '0' });
  assert.equal(zeroUnit.line_total_kes, '0');
  assert.equal(computeLinePostedTotal(zeroUnit), 0);

  const zeroTotal = applyInvoiceLinePatch(makeLine({ quantity: '5' }), { line_total_kes: '0' });
  assert.equal(zeroTotal.unit_cost_kes, '0');
  assert.equal(computeLinePostedTotal(zeroTotal), 0);

  // Matches Postgres round(v_qty * round(v_unit_cost, 2), 2)
  assert.equal(computeLinePostedTotal({ quantity: '60', unit_cost_kes: '41.67' }), 2500.2);
  assert.equal(computeLinePostedTotal({ quantity: '72', unit_cost_kes: '20.83' }), 1499.76);
  assert.equal(computeLinePostedTotal({ quantity: '3', unit_cost_kes: '10.005' }), 30.03);
  assert.equal(formatCostDecimal(-1), '');
  assert.equal(formatCostDecimal(Number.NaN), '');
}

console.log('purchase-line ok');
