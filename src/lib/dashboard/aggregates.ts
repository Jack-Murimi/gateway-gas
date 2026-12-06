import { OrderType } from '@/types';

export const LOW_STOCK_CYLINDER_THRESHOLD = 5;

const NAIROBI_TIMEZONE = 'Africa/Nairobi';

export type ChartBranch = {
  id: string;
  name: string;
  code: string;
};

export type ChartProduct = {
  id: string;
  name: string;
  brand?: string | null;
  size_kg: number | null;
  category: 'cylinder' | 'accessory' | 'water';
};

export type ChartInventory = {
  branch_id: string;
  product_id: string;
  full_units: number;
};

export type ChartOrderItem = {
  product_id: string;
  cylinder_size_kg?: number | null;
  order_type: OrderType;
  subtotal_kes: number;
};

export type ChartOrder = {
  id: string;
  branch_id: string;
  total_kes: number;
  payment_status: string;
  delivery_status: string;
  created_at: string;
  items?: ChartOrderItem[];
};

export type SalesTrendPoint = {
  date: string; // YYYY-MM-DD or YYYY-MM
  label: string;
  total: number;
  [branchId: string]: string | number; // per-branch totals keyed by branch id
};

export type BranchSalesPoint = {
  branchId: string;
  branchCode: string;
  branchName: string;
  total: number;
};

export type ProductSalesPoint = {
  name: string;
  total: number;
};

export type StockLevelPoint = {
  branchId: string;
  branchCode: string;
  branchName: string;
  fullUnits: number;
  reorderThreshold: number;
};

export type DashboardChartPayload = {
  branches: ChartBranch[];
  currentMonth: string;
  monthLabel: string;
  salesTrendDay: SalesTrendPoint[];
  salesTrendMonth: SalesTrendPoint[];
  salesByBranch: BranchSalesPoint[];
  salesByProductByBranch: Record<string, ProductSalesPoint[]>;
  stockLevels: StockLevelPoint[];
  lowStockSkuCountByBranch: Record<string, number>;
};

const nairobiDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: NAIROBI_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function toNairobiDateKey(value: string | Date): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return nairobiDateFormatter.format(d); // YYYY-MM-DD in Africa/Nairobi
}

export function toNairobiMonthKey(value: string | Date): string {
  const dateKey = toNairobiDateKey(value);
  return dateKey ? dateKey.slice(0, 7) : '';
}

function paidOrders(orders: ChartOrder[]) {
  return orders.filter((o) => o.payment_status === 'paid' && o.delivery_status !== 'cancelled');
}

export function getSalesTrendData(
  orders: ChartOrder[],
  branches: ChartBranch[],
  opts: { granularity: 'day' | 'month'; branchId?: string | 'all'; days?: number; months?: number }
): SalesTrendPoint[] {
  const { granularity, branchId = 'all', days = 14, months = 6 } = opts;
  const source = paidOrders(orders).filter((o) => branchId === 'all' || o.branch_id === branchId);
  const nowKey = toNairobiDateKey(new Date());
  const [nowY, nowM, nowD] = nowKey.split('-').map(Number);

  if (granularity === 'day') {
    const keys: string[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const utcDate = new Date(Date.UTC(nowY, nowM - 1, nowD - i, 12, 0, 0));
      keys.push(toNairobiDateKey(utcDate));
    }

    const bucketMap = new Map<string, SalesTrendPoint>();
    for (const key of keys) {
      const [y, m, day] = key.split('-').map(Number);
      const point: SalesTrendPoint = {
        date: key,
        label: new Intl.DateTimeFormat('en-KE', {
          day: 'numeric',
          month: 'short',
          timeZone: NAIROBI_TIMEZONE,
        }).format(new Date(Date.UTC(y, m - 1, day, 12, 0, 0))),
        total: 0,
      };
      branches.forEach((b) => {
        point[b.id] = 0;
      });
      bucketMap.set(key, point);
    }

    for (const o of source) {
      const key = toNairobiDateKey(o.created_at);
      const point = bucketMap.get(key);
      if (point) {
        point.total += o.total_kes;
        point[o.branch_id] = (Number(point[o.branch_id]) || 0) + o.total_kes;
      }
    }

    return keys.map((key) => bucketMap.get(key)!);
  }

  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const utcMonth = new Date(Date.UTC(nowY, nowM - 1 - i, 15, 12, 0, 0));
    keys.push(toNairobiMonthKey(utcMonth));
  }

  const bucketMap = new Map<string, SalesTrendPoint>();
  for (const key of keys) {
    const [y, m] = key.split('-').map(Number);
    const point: SalesTrendPoint = {
      date: key,
      label: new Intl.DateTimeFormat('en-KE', {
        month: 'short',
        year: '2-digit',
        timeZone: NAIROBI_TIMEZONE,
      }).format(new Date(Date.UTC(y, m - 1, 15, 12, 0, 0))),
      total: 0,
    };
    branches.forEach((b) => {
      point[b.id] = 0;
    });
    bucketMap.set(key, point);
  }

  for (const o of source) {
    const key = toNairobiMonthKey(o.created_at);
    const point = bucketMap.get(key);
    if (point) {
      point.total += o.total_kes;
      point[o.branch_id] = (Number(point[o.branch_id]) || 0) + o.total_kes;
    }
  }

  return keys.map((key) => bucketMap.get(key)!);
}

export function getSalesByBranchData(orders: ChartOrder[], branches: ChartBranch[], month?: string): BranchSalesPoint[] {
  const targetMonth = month || toNairobiMonthKey(new Date());
  const totalsByBranch = new Map<string, number>();

  for (const o of paidOrders(orders)) {
    if (toNairobiMonthKey(o.created_at) === targetMonth) {
      totalsByBranch.set(o.branch_id, (totalsByBranch.get(o.branch_id) || 0) + o.total_kes);
    }
  }

  return branches.map((b) => ({
    branchId: b.id,
    branchCode: b.code,
    branchName: b.name,
    total: totalsByBranch.get(b.id) || 0,
  }));
}

function itemLabel(item: ChartOrderItem, product?: ChartProduct): string {
  if (product?.category === 'cylinder' || item.cylinder_size_kg) {
    const size = item.cylinder_size_kg ?? product?.size_kg;
    const base = size ? `${size}kg` : 'Cylinder';
    return item.order_type === 'refill' ? `${base} refill` : `${base} complete`;
  }
  if (product?.category === 'water') return product.size_kg ? `${product.size_kg}L water` : 'Water';
  if (product?.category === 'accessory') return 'Accessories';
  return product?.name || 'Other';
}

export function getSalesByProductData(
  orders: ChartOrder[],
  products: ChartProduct[],
  opts?: { branchId?: string | 'all'; month?: string }
): ProductSalesPoint[] {
  const branchId = opts?.branchId ?? 'all';
  const targetMonth = opts?.month || toNairobiMonthKey(new Date());
  const productById = new Map(products.map((p) => [p.id, p]));
  const totals = new Map<string, number>();

  for (const order of paidOrders(orders)) {
    if (toNairobiMonthKey(order.created_at) !== targetMonth) continue;
    if (branchId !== 'all' && order.branch_id !== branchId) continue;

    for (const item of order.items || []) {
      const product = productById.get(item.product_id);
      const label = itemLabel(item, product);
      totals.set(label, (totals.get(label) || 0) + item.subtotal_kes);
    }
  }

  return Array.from(totals.entries())
    .map(([name, total]) => ({ name, total }))
    .sort((a, b) => b.total - a.total);
}

export function getStockLevelData(
  inventory: ChartInventory[],
  branches: ChartBranch[],
  opts?: { reorderThreshold?: number }
): StockLevelPoint[] {
  const reorderThreshold = opts?.reorderThreshold ?? 20;
  const totalsByBranch = new Map<string, number>();

  for (const row of inventory) {
    totalsByBranch.set(row.branch_id, (totalsByBranch.get(row.branch_id) || 0) + row.full_units);
  }

  return branches.map((b) => ({
    branchId: b.id,
    branchCode: b.code,
    branchName: b.name,
    fullUnits: totalsByBranch.get(b.id) || 0,
    reorderThreshold,
  }));
}

export function getLowStockCylinderCounts(
  inventory: ChartInventory[],
  products: ChartProduct[],
  branches: ChartBranch[],
  threshold = LOW_STOCK_CYLINDER_THRESHOLD
): Record<string, number> {
  const productById = new Map(products.map((p) => [p.id, p]));
  const counts: Record<string, number> = { all: 0 };
  for (const b of branches) {
    counts[b.id] = 0;
  }

  for (const row of inventory) {
    if (!(row.branch_id in counts)) continue;
    const product = productById.get(row.product_id);
    if (product?.category === 'cylinder' && row.full_units <= threshold) {
      counts.all += 1;
      counts[row.branch_id] += 1;
    }
  }

  return counts;
}

export function buildDashboardChartPayload(
  branches: ChartBranch[],
  products: ChartProduct[],
  inventory: ChartInventory[],
  orders: ChartOrder[]
): DashboardChartPayload {
  const now = new Date();
  const currentMonth = toNairobiMonthKey(now);
  const monthLabel = new Intl.DateTimeFormat('en-KE', {
    month: 'long',
    year: 'numeric',
    timeZone: NAIROBI_TIMEZONE,
  }).format(now);

  const salesByProductByBranch: Record<string, ProductSalesPoint[]> = {
    all: getSalesByProductData(orders, products, { branchId: 'all', month: currentMonth }),
  };
  for (const b of branches) {
    salesByProductByBranch[b.id] = getSalesByProductData(orders, products, { branchId: b.id, month: currentMonth });
  }

  return {
    branches: branches.map((b) => ({ id: b.id, name: b.name, code: b.code })),
    currentMonth,
    monthLabel,
    salesTrendDay: getSalesTrendData(orders, branches, { granularity: 'day', branchId: 'all', days: 14 }),
    salesTrendMonth: getSalesTrendData(orders, branches, { granularity: 'month', branchId: 'all', months: 6 }),
    salesByBranch: getSalesByBranchData(orders, branches, currentMonth),
    salesByProductByBranch,
    stockLevels: getStockLevelData(inventory, branches, { reorderThreshold: 20 }),
    lowStockSkuCountByBranch: getLowStockCylinderCounts(inventory, products, branches),
  };
}
