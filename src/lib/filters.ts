import { addMonths, dayNumber, dayString, daysInMonth, todayString } from './dates';
import type { Tx } from './model';

export type Period = 'all' | 'thisMonth' | 'lastMonth' | 'last7' | 'last30' | 'last90' | 'thisYear' | 'custom';
export type Sort = 'newest' | 'oldest' | 'amountDesc' | 'amountAsc';

export interface FilterSpec {
  q: string;
  period: Period;
  from: string;
  to: string;
  types: string[];
  /** "Category" or "Category › Sub Category" */
  categories: string[];
  accounts: string[];
  tags: string[];
  min: number | null;
  max: number | null;
  sort: Sort;
}

export const SUB_SEP = ' › ';

export const PERIODS: Array<[Period, string]> = [
  ['all', 'All time'],
  ['thisMonth', 'This month'],
  ['lastMonth', 'Last month'],
  ['last7', 'Last 7 days'],
  ['last30', 'Last 30 days'],
  ['last90', 'Last 90 days'],
  ['thisYear', 'This year'],
  ['custom', 'Custom range']
];

export const SORTS: Array<[Sort, string]> = [
  ['newest', 'Newest first'],
  ['oldest', 'Oldest first'],
  ['amountDesc', 'Largest amount'],
  ['amountAsc', 'Smallest amount']
];

export function emptySpec(): FilterSpec {
  return { q: '', period: 'all', from: '', to: '', types: [], categories: [], accounts: [], tags: [], min: null, max: null, sort: 'newest' };
}

export function serializeSpec(spec: FilterSpec): string {
  return JSON.stringify(spec);
}

export function parseSpec(text: string): FilterSpec {
  try {
    return { ...emptySpec(), ...JSON.parse(text) };
  } catch {
    return emptySpec();
  }
}

/** Inclusive day range for a period, as "YYYY-MM-DD" strings ('' = open). */
export function periodRange(spec: Pick<FilterSpec, 'period' | 'from' | 'to'>, today = todayString()): { from: string; to: string } {
  const y = +today.slice(0, 4);
  const m = +today.slice(5, 7);
  const t = dayNumber(today);
  const pad = (n: number) => String(n).padStart(2, '0');
  switch (spec.period) {
    case 'thisMonth':
      return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(daysInMonth(y, m))}` };
    case 'lastMonth': {
      const p = addMonths(y, m, -1);
      return { from: `${p.year}-${pad(p.month)}-01`, to: `${p.year}-${pad(p.month)}-${pad(daysInMonth(p.year, p.month))}` };
    }
    case 'last7':
      return { from: dayString(t - 6), to: today };
    case 'last30':
      return { from: dayString(t - 29), to: today };
    case 'last90':
      return { from: dayString(t - 89), to: today };
    case 'thisYear':
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    case 'custom':
      return { from: spec.from, to: spec.to };
    default:
      return { from: '', to: '' };
  }
}

/* ------------------------------------------------------------------ */
/* Query language                                                      */
/*                                                                     */
/*   coffee zepto          every word must match (description,         */
/*                         category, sub category, account, tags)      */
/*   -transfer             exclude a word                              */
/*   type:income           expense | income | transfer                 */
/*   cat:food  sub:fuel    category / sub category contains            */
/*   acct:icici  tag:trip                                              */
/*   amount>500  <=100     amount comparisons (amt, amount or bare)    */
/*   after:2026-12-01  before:2026-12-31  on:2026-12-05  month:2026-11 */
/*   "food & drink"        quotes keep spaces together                 */
/* ------------------------------------------------------------------ */

type Pred = (tx: Tx) => boolean;

const unquote = (s: string) => s.replace(/^"(.*)"$/, '$1').toLowerCase();

function haystack(tx: Tx) {
  return `${tx.description} ${tx.category} ${tx.subCategory} ${tx.account} ${tx.account2} ${tx.tags.join(' ')} ${tx.type}`.toLowerCase();
}

export interface ParsedQuery {
  preds: Pred[];
  unknown: string[];
}

export function parseQuery(q: string): ParsedQuery {
  const tokens = q.match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
  const preds: Pred[] = [];
  const unknown: string[] = [];

  for (const token of tokens) {
    const cmp = /^(?:(amount|amt):?)?(>=|<=|>|<|=)(\d+(?:\.\d+)?)$/i.exec(token);
    if (cmp) {
      const n = Number(cmp[3]);
      const op = cmp[2];
      preds.push((tx) => (op === '>' ? tx.amount > n : op === '<' ? tx.amount < n : op === '>=' ? tx.amount >= n : op === '<=' ? tx.amount <= n : tx.amount === n));
      continue;
    }

    const kv = /^(-)?([a-z]+):(.+)$/i.exec(token);
    if (kv) {
      const negate = !!kv[1];
      const key = kv[2].toLowerCase();
      const value = unquote(kv[3]);
      let pred: Pred | null = null;
      if (key === 'type' || key === 'is') pred = (tx) => tx.type.toLowerCase().startsWith(value);
      else if (key === 'cat' || key === 'category') pred = (tx) => tx.category.toLowerCase().includes(value) || tx.subCategory.toLowerCase().includes(value);
      else if (key === 'sub') pred = (tx) => tx.subCategory.toLowerCase().includes(value);
      else if (key === 'acct' || key === 'account') pred = (tx) => tx.account.toLowerCase().includes(value) || tx.account2.toLowerCase().includes(value);
      else if (key === 'tag') pred = (tx) => tx.tags.some((t) => t.toLowerCase().includes(value));
      else if (key === 'after') pred = (tx) => tx.time.slice(0, 10) >= value;
      else if (key === 'before') pred = (tx) => tx.time.slice(0, 10) <= value;
      else if (key === 'on') pred = (tx) => tx.time.startsWith(value);
      else if (key === 'month') pred = (tx) => tx.time.startsWith(value);
      else if (key === 'source') pred = (tx) => tx.source.toLowerCase().includes(value);
      else if (key === 'desc') pred = (tx) => tx.description.toLowerCase().includes(value);
      if (pred) {
        const p = pred;
        preds.push(negate ? (tx) => !p(tx) : p);
        continue;
      }
      unknown.push(token);
    }

    const negate = token.startsWith('-') && token.length > 1;
    const word = unquote(negate ? token.slice(1) : token);
    if (!word) continue;
    // A bare number ("230", "1,200", "₹99.50") is an amount: exact match, or text that contains it.
    const numeric = word.replace(/[₹,]/g, '');
    let pred: Pred;
    if (/^\d+(\.\d+)?$/.test(numeric)) {
      const n = Number(numeric);
      pred = (tx) => Math.abs(tx.amount - n) < 0.005 || haystack(tx).includes(word);
    } else {
      pred = (tx) => haystack(tx).includes(word);
    }
    preds.push(negate ? (tx) => !pred(tx) : pred);
  }

  return { preds, unknown };
}

export function applyFilter(txs: Tx[], spec: FilterSpec, today = todayString()): Tx[] {
  const { from, to } = periodRange(spec, today);
  const { preds } = parseQuery(spec.q);
  const types = new Set(spec.types);
  const accounts = new Set(spec.accounts.map((a) => a.toLowerCase()));
  const tags = new Set(spec.tags.map((t) => t.toLowerCase()));
  const cats = spec.categories.map((c) => {
    const [cat, sub] = c.split(SUB_SEP);
    return { cat: cat.toLowerCase(), sub: (sub ?? '').toLowerCase() };
  });

  const out = txs.filter((tx) => {
    const day = tx.time.slice(0, 10);
    if (from && day < from) return false;
    if (to && day > to) return false;
    if (types.size && !types.has(tx.type)) return false;
    if (accounts.size && !accounts.has(tx.account.toLowerCase()) && !accounts.has(tx.account2.toLowerCase())) return false;
    if (tags.size && !tx.tags.some((t) => tags.has(t.toLowerCase()))) return false;
    if (spec.min !== null && spec.min !== undefined && tx.amount < spec.min) return false;
    if (spec.max !== null && spec.max !== undefined && tx.amount > spec.max) return false;
    if (cats.length) {
      const c = tx.category.toLowerCase();
      const s = tx.subCategory.toLowerCase();
      if (!cats.some((x) => x.cat === c && (!x.sub || x.sub === s))) return false;
    }
    return preds.every((p) => p(tx));
  });

  const cmp: Record<Sort, (a: Tx, b: Tx) => number> = {
    newest: (a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : b.row - a.row),
    oldest: (a, b) => (a.time > b.time ? 1 : a.time < b.time ? -1 : a.row - b.row),
    amountDesc: (a, b) => b.amount - a.amount,
    amountAsc: (a, b) => a.amount - b.amount
  };
  return out.sort(cmp[spec.sort] ?? cmp.newest);
}

export function isEmptySpec(spec: FilterSpec): boolean {
  const e = emptySpec();
  return (
    !spec.q.trim() &&
    spec.period === e.period &&
    !spec.types.length &&
    !spec.categories.length &&
    !spec.accounts.length &&
    !spec.tags.length &&
    spec.min === null &&
    spec.max === null
  );
}

export function activeCount(spec: FilterSpec): number {
  return (
    (spec.period !== 'all' ? 1 : 0) +
    (spec.types.length ? 1 : 0) +
    (spec.categories.length ? 1 : 0) +
    (spec.accounts.length ? 1 : 0) +
    (spec.tags.length ? 1 : 0) +
    (spec.min !== null || spec.max !== null ? 1 : 0)
  );
}

export interface Totals {
  count: number;
  expense: number;
  income: number;
  transfer: number;
}

export function totals(txs: Tx[]): Totals {
  const t: Totals = { count: txs.length, expense: 0, income: 0, transfer: 0 };
  for (const tx of txs) {
    if (tx.type === 'Expense') t.expense += tx.amount;
    else if (tx.type === 'Income') t.income += tx.amount;
    else if (tx.type === 'Transfer') t.transfer += tx.amount;
  }
  return t;
}
