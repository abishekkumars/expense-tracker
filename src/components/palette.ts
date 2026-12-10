/** Stable colours and glyphs per category, so a category looks the same on every screen and chart. */

const KNOWN: Record<string, [string, string]> = {
  'food & drink': ['#ff8a3d', '🍽'],
  'housing & houseware': ['#6d5dfc', '🏠'],
  transportation: ['#2f9bff', '⛽'],
  communication: ['#13b8c8', '📶'],
  entertainment: ['#e85dd8', '🎬'],
  'medical & healthcare': ['#ff5d73', '✚'],
  'clothing & appearance': ['#c084fc', '👕'],
  'education & studying': ['#f5b400', '📚'],
  'gifts & donations': ['#ff6fa1', '🎁'],
  'finance & insurance': ['#5b8def', '₹'],
  'money transfer': ['#8b93a7', '⇄'],
  miscellaneous: ['#94a3b8', '•'],
  'occupational earnings': ['#16c79a', '💼'],
  'finance & investment': ['#22c55e', '📈'],
  'general transfer': ['#4c9aff', '⇄'],
  'loan & debt': ['#a78bfa', '⇄']
};

const EXTRA = ['#f97316', '#14b8a6', '#8b5cf6', '#ef4444', '#0ea5e9', '#84cc16', '#ec4899', '#eab308', '#6366f1', '#10b981'];

function hash(text: string) {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

export function categoryColor(category: string): string {
  const known = KNOWN[category.toLowerCase()];
  if (known) return known[0];
  return EXTRA[hash(category.toLowerCase()) % EXTRA.length];
}

export function categoryGlyph(category: string, type?: string): string {
  const known = KNOWN[category.toLowerCase()];
  if (known) return known[1];
  if (type === 'Income') return '＋';
  if (type === 'Transfer') return '⇄';
  return (category.trim()[0] ?? '•').toUpperCase();
}

export const TYPE_COLOR: Record<string, string> = {
  Expense: '#ff5d73',
  Income: '#16c79a',
  Transfer: '#4c9aff'
};
