export type PurchaseStockMode = 'refill' | 'complete' | 'none';
export type CostEntryMode = 'unit' | 'total';

export type InvoiceLineDraft = {
  key: string;
  product_id: string;
  description: string;
  quantity: string;
  unit_cost_kes: string;
  line_total_kes: string;
  cost_mode: CostEntryMode;
  track_stock: boolean;
  stock_mode: PurchaseStockMode;
};

export function formatCostDecimal(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '';
  return String(Number(value.toFixed(2)));
}

export function applyInvoiceLinePatch(
  line: InvoiceLineDraft,
  patch: Partial<InvoiceLineDraft>,
): InvoiceLineDraft {
  const next: InvoiceLineDraft = { ...line, ...patch };
  const qty = Number(next.quantity);
  const hasValidQty = next.quantity.trim() !== '' && Number.isFinite(qty) && qty > 0;

  if (patch.line_total_kes !== undefined) {
    next.cost_mode = 'total';
    if (patch.line_total_kes.trim() === '') {
      next.unit_cost_kes = '';
    } else {
      const total = Number(patch.line_total_kes);
      next.unit_cost_kes =
        hasValidQty && Number.isFinite(total) && total >= 0
          ? formatCostDecimal(total / qty)
          : '';
    }
  } else if (patch.unit_cost_kes !== undefined) {
    next.cost_mode = 'unit';
    if (patch.unit_cost_kes.trim() === '') {
      next.line_total_kes = '';
    } else {
      const unit = Number(patch.unit_cost_kes);
      next.line_total_kes =
        hasValidQty && Number.isFinite(unit) && unit >= 0
          ? formatCostDecimal(qty * unit)
          : '';
    }
  } else if (patch.quantity !== undefined) {
    if (next.cost_mode === 'total') {
      if (next.line_total_kes.trim() !== '') {
        const total = Number(next.line_total_kes);
        next.unit_cost_kes =
          hasValidQty && Number.isFinite(total) && total >= 0
            ? formatCostDecimal(total / qty)
            : '';
      }
    } else if (next.unit_cost_kes.trim() !== '') {
      const unit = Number(next.unit_cost_kes);
      next.line_total_kes =
        hasValidQty && Number.isFinite(unit) && unit >= 0
          ? formatCostDecimal(qty * unit)
          : '';
    }
  }

  return next;
}

export function computeLinePostedTotal(
  line: Pick<InvoiceLineDraft, 'quantity' | 'unit_cost_kes'>,
): number {
  const qty = Math.max(0, Number(line.quantity || 0));
  const unit = Math.round(Math.max(0, Number(line.unit_cost_kes || 0)) * 100) / 100;
  return Math.round(qty * unit * 100) / 100;
}
