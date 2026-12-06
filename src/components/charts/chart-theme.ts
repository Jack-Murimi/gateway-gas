export const BRANCH_CODE_COLORS: Record<string, string> = {
  'NXG-01': '#ea580c', // Nextgen - orange
  'LVN-02': '#2563eb', // Lavington - blue
  'JMH-03': '#059669', // Jamhuri - emerald
  'KLH-04': '#7c3aed', // Kileleshwa - violet
};

export const FALLBACK_BRANCH_COLORS = ['#ea580c', '#2563eb', '#059669', '#7c3aed', '#0891b2', '#ca8a04'];

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function getBranchColor(branchId: string, index = 0, branchCode?: string): string {
  const normalizedCode = branchCode?.trim().toUpperCase();
  if (normalizedCode && BRANCH_CODE_COLORS[normalizedCode]) {
    return BRANCH_CODE_COLORS[normalizedCode];
  }
  if (branchId) {
    const hashed = hashString(branchId) % FALLBACK_BRANCH_COLORS.length;
    return FALLBACK_BRANCH_COLORS[hashed];
  }
  return FALLBACK_BRANCH_COLORS[index % FALLBACK_BRANCH_COLORS.length];
}

export const PRODUCT_COLORS = ['#0f766e', '#ea580c', '#2563eb', '#7c3aed', '#be185d', '#ca8a04', '#4b5563'];

export const CHART_GRID_COLOR = '#e2e8f0';
export const CHART_AXIS_COLOR = '#475569';
export const CHART_LABEL_COLOR = '#334155';
export const CHART_THRESHOLD_BAR_FILL = '#94a3b8';
export const CHART_THRESHOLD_BAR_STROKE = '#64748b';
export const CHART_TOOLTIP_STYLE = {
  backgroundColor: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: '8px',
  fontSize: '12px',
  color: '#0f172a',
};
