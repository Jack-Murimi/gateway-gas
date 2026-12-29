export interface DuplicateReceiptMatch {
  id: string;
  order_number: string;
  receipt_number: string;
  customer_name?: string | null;
  client_request_id?: string | null;
}

export function normalizeReceiptNumber(value: string | null | undefined): string {
  return (value || '').trim();
}

export function pickConflictingReceipt(
  rows: DuplicateReceiptMatch[],
  opts?: { excludeOrderId?: string | null; clientRequestId?: string | null },
): DuplicateReceiptMatch | null {
  for (const row of rows) {
    if (opts?.excludeOrderId && row.id === opts.excludeOrderId) continue;
    if (opts?.clientRequestId && row.client_request_id === opts.clientRequestId) continue;
    return row;
  }
  return null;
}

export function formatDuplicateReceiptMessage(
  receiptNumber: string,
  conflict: Pick<DuplicateReceiptMatch, 'order_number'>,
): string {
  return `Receipt #${receiptNumber} is already used on sale ${conflict.order_number}. Enter a unique receipt number.`;
}

export async function findDuplicateReceipt(
  supabase: { from: (table: string) => any },
  receiptNumber: string | null | undefined,
  opts?: { excludeOrderId?: string | null; clientRequestId?: string | null },
): Promise<DuplicateReceiptMatch | null> {
  const trimmed = normalizeReceiptNumber(receiptNumber);
  if (!trimmed) return null;

  const { data, error } = await supabase
    .from('orders')
    .select('id, order_number, receipt_number, customer_name, client_request_id')
    .eq('receipt_number', trimmed)
    .neq('delivery_status', 'cancelled')
    .limit(5);

  if (error) {
    throw new Error(`Could not verify receipt number uniqueness: ${error.message}`);
  }

  return pickConflictingReceipt((data || []) as DuplicateReceiptMatch[], opts);
}
