import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import {
  buildDashboardChartPayload,
  ChartBranch,
  ChartInventory,
  ChartOrder,
  ChartProduct,
  toNairobiDateKey,
} from '@/lib/dashboard/aggregates';

function getSixMonthWindowStartIso(): string {
  const [y, m] = toNairobiDateKey(new Date()).split('-').map(Number);
  // Start one day before the 1st of the month 5 months ago to safely cover EAT (UTC+3) boundaries
  const startUtc = new Date(Date.UTC(y, m - 6, 0, 21, 0, 0));
  return startUtc.toISOString();
}

export async function GET() {
  try {
    const supabase = await createClient();
    const windowStartIso = getSixMonthWindowStartIso();

    const [branchesRes, productsRes, inventoryRes, ordersRes] = await Promise.all([
      supabase.from('branches').select('id, name, code').eq('is_active', true).order('code'),
      supabase.from('products').select('id, name, brand, size_kg, category').eq('is_active', true),
      supabase.from('branch_inventory').select('branch_id, product_id, full_units'),
      supabase
        .from('orders')
        .select('id, branch_id, total_kes, payment_status, delivery_status, created_at, items:order_items(product_id, cylinder_size_kg, order_type, subtotal_kes)')
        .gte('created_at', windowStartIso)
        .neq('delivery_status', 'cancelled')
        .eq('payment_status', 'paid')
        .order('created_at', { ascending: false }),
    ]);

    if (branchesRes.error) throw branchesRes.error;
    if (productsRes.error) throw productsRes.error;
    if (inventoryRes.error) throw inventoryRes.error;
    if (ordersRes.error) throw ordersRes.error;

    const branches = (branchesRes.data || []) as ChartBranch[];
    const products = (productsRes.data || []) as ChartProduct[];
    const inventory = (inventoryRes.data || []) as ChartInventory[];
    const orders = (ordersRes.data || []) as ChartOrder[];

    const payload = buildDashboardChartPayload(branches, products, inventory, orders);

    return NextResponse.json(payload, {
      headers: {
        'Cache-Control': 'private, max-age=30, stale-while-revalidate=60',
      },
    });
  } catch (error) {
    console.error('Dashboard charts API error:', error);
    return NextResponse.json({ error: 'Failed to load dashboard chart data' }, { status: 500 });
  }
}
