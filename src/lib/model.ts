import { toWallString } from './dates';
import { DEFAULT_CATEGORIES } from './defaults';
import { headerIndex, normalizeHeader, TX_TYPES, type TxType } from './schema';

export interface Tx {
  /** "<tab>#<row>": unique while the data is loaded. */
  key: string;
  tab: string;
  /** 1-based sheet row. */
  row: number;
  id: string;
  /** Wall time "YYYY-MM-DD HH:mm:ss". */
  time: string;
  timezone: string;
  type: string;
  category: string;
  subCategory: string;
  account: string;
  currency: string;
  amount: number;
  account2: string;
  account2Currency: string;
  account2Amount: number | null;
  location: string;
  tags: string[];
  description: string;
  source: string;
  updatedAt: string;
  /** Problems found while reading the row (bad amount, bad date). */
  issues: string[];
  /** Original cells, used for the "did this row change?" check and to keep unknown columns. */
  raw: unknown[];
}

export interface MonthTab {
  title: string;
  year: number;
  month: number;
  sheetId: number;
  headers: string[];
  index: Record<string, number>;
}

export interface ReviewItem {
  id: string;
  row: number;
  status: string;
  createdAt: string;
  resolvedAt: string;
  kind: 'review' | 'duplicate_check';
  tx: ReviewTx | null;
  preview: ReviewTx | null;
  merchant: string;
  reference: string;
  smsAccount: string;
  smsType: string;
  rawSms: string;
  edited: boolean;
  resolvedBy: string;
  resolution: string;
  match: { sheet?: string; rows?: Array<{ time?: string; description?: string; category?: string; subCategory?: string }> } | null;
  /** The whole Data JSON, so fields this app doesn't know survive a rewrite. */
  data: Record<string, unknown>;
  confidence: number | null;
}

/** The transaction object the Apps Script keeps in a Review row's Data JSON. */
export interface ReviewTx {
  date?: string;
  type?: string;
  category?: string;
  category_id?: string | null;
  sub_category?: string;
  sub_category_id?: string | null;
  account?: string;
  account_id?: string;
  account_currency?: string;
  amount?: string | number;
  account2?: string;
  account2_currency?: string;
  account2_amount?: string | number;
  geographic_location?: string;
  tags?: string;
  description?: string;
  confidence?: number;
  timezone?: string;
  [key: string]: unknown;
}

export interface Rule {
  row: number;
  key: string;
  merchant: string;
  smsType: string;
  type: string;
  category: string;
  subCategory: string;
  description: string;
  uses: number;
  status: string;
  source: string;
  lastUsed: string;
}

export interface CategoryNode {
  name: string;
  subs: string[];
}

export type CategoryTree = Record<TxType, CategoryNode[]>;

export interface Account {
  name: string;
  currency: string;
}

export interface SavedFilter {
  row: number;
  name: string;
  spec: string;
  createdAt: string;
}

/* ------------------------------------------------------------------ */

export function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

export function parseAmount(value: unknown): number | null {
  if (typeof value === 'number') return isFinite(value) ? value : null;
  const text = cellText(value).replace(/,/g, '').replace(/₹/g, '').replace(/\bRs\.?/gi, '').trim();
  if (!text) return null;
  const n = Number(text);
  return isFinite(n) ? n : null;
}

export function normalizeType(value: unknown): string {
  const v = cellText(value).toLowerCase();
  if (['expense', 'exp', 'spent'].includes(v)) return 'Expense';
  if (['income', 'inc', 'earned'].includes(v)) return 'Income';
  if (['transfer', 'transferred'].includes(v)) return 'Transfer';
  return cellText(value);
}

export function splitTags(value: unknown): string[] {
  return cellText(value)
    .split(/[;,|]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/** Reads one month tab (header row first). Completely empty rows are skipped. */
export function parseMonthRows(tab: MonthTab, values: unknown[][]): Tx[] {
  const ix = tab.index;
  const cell = (row: unknown[], header: string) => {
    const i = ix[normalizeHeader(header)];
    return i === undefined ? '' : row[i];
  };

  const out: Tx[] = [];
  for (let r = 1; r < values.length; r++) {
    const raw = values[r] ?? [];
    if (!raw.some((v) => cellText(v) !== '')) continue;

    const issues: string[] = [];
    const time = toWallString(cell(raw, 'Time'));
    if (!time) issues.push('Unreadable time');
    const amount = parseAmount(cell(raw, 'Amount'));
    if (amount === null) issues.push('Unreadable amount');

    out.push({
      key: `${tab.title}#${r + 1}`,
      tab: tab.title,
      row: r + 1,
      id: cellText(cell(raw, 'ID')),
      time: time ?? `${tab.year}-${String(tab.month).padStart(2, '0')}-01 00:00:00`,
      timezone: cellText(cell(raw, 'Timezone')),
      type: normalizeType(cell(raw, 'Type')),
      category: cellText(cell(raw, 'Category')),
      subCategory: cellText(cell(raw, 'Sub Category')),
      account: cellText(cell(raw, 'Account')),
      currency: cellText(cell(raw, 'Account Currency')) || 'INR',
      amount: amount ?? 0,
      account2: cellText(cell(raw, 'Account2')),
      account2Currency: cellText(cell(raw, 'Account2 Currency')),
      account2Amount: parseAmount(cell(raw, 'Account2 Amount')),
      location: cellText(cell(raw, 'Geographic Location')),
      tags: splitTags(cell(raw, 'Tags')),
      description: cellText(cell(raw, 'Description')),
      source: cellText(cell(raw, 'Source')),
      updatedAt: toWallString(cell(raw, 'Updated At')) ?? '',
      issues,
      raw: [...raw]
    });
  }
  return out;
}

/**
 * The cells that identify a row. If any of them differ between what was loaded and what is in the
 * sheet now, the row moved or was edited by someone else and the app refuses to write.
 */
export function rowSignature(raw: unknown[], index: Record<string, number>): string {
  const get = (h: string) => {
    const i = index[normalizeHeader(h)];
    return i === undefined ? '' : raw[i];
  };
  const id = cellText(get('ID'));
  return JSON.stringify([
    id,
    toWallString(get('Time')) ?? cellText(get('Time')),
    normalizeType(get('Type')),
    parseAmount(get('Amount')),
    cellText(get('Account')).toLowerCase(),
    cellText(get('Description'))
  ]);
}

/** Leading = + - @ would make Sheets treat text as a formula: prefix with an apostrophe (same as the Apps Script). */
export function asSheetText(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

export interface TxInput {
  id?: string;
  time: string;
  timezone?: string;
  type: string;
  category: string;
  subCategory: string;
  account: string;
  currency?: string;
  amount: number;
  account2?: string;
  account2Currency?: string;
  account2Amount?: number | null;
  location?: string;
  tags: string[];
  description: string;
  source?: string;
  updatedAt?: string;
}

/** Builds a row positioned to match the tab's own header row; unknown columns keep their old value. */
export function buildMonthRow(tx: TxInput, headers: string[], previous: unknown[] = []): unknown[] {
  const values: Record<string, unknown> = {
    [normalizeHeader('Time')]: tx.time,
    [normalizeHeader('Timezone')]: asSheetText(tx.timezone ?? '+05:30'),
    [normalizeHeader('Type')]: tx.type,
    [normalizeHeader('Category')]: asSheetText(tx.category),
    [normalizeHeader('Sub Category')]: asSheetText(tx.subCategory),
    [normalizeHeader('Account')]: asSheetText(tx.account),
    [normalizeHeader('Account Currency')]: tx.currency || 'INR',
    [normalizeHeader('Amount')]: Number(tx.amount),
    [normalizeHeader('Account2')]: asSheetText(tx.account2 ?? ''),
    [normalizeHeader('Account2 Currency')]: tx.account2Currency ?? '',
    [normalizeHeader('Account2 Amount')]: tx.account2Amount === null || tx.account2Amount === undefined ? '' : Number(tx.account2Amount),
    [normalizeHeader('Geographic Location')]: asSheetText(tx.location ?? ''),
    [normalizeHeader('Tags')]: asSheetText(tx.tags.join(';')),
    [normalizeHeader('Description')]: asSheetText(tx.description),
    [normalizeHeader('ID')]: tx.id ?? '',
    [normalizeHeader('Source')]: tx.source ?? '',
    [normalizeHeader('Updated At')]: tx.updatedAt ?? ''
  };

  return headers.map((header, i) => {
    const key = normalizeHeader(header);
    if (Object.prototype.hasOwnProperty.call(values, key)) return values[key];
    const old = previous[i];
    return old === undefined || old === null ? '' : typeof old === 'string' ? asSheetText(old) : old;
  });
}

export function newTxId(): string {
  const random = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `T${Date.now().toString(36).toUpperCase()}${random}`;
}

/* ------------------------------------------------------------------ */
/* Review / Rules / Categories / Accounts / Filters                    */
/* ------------------------------------------------------------------ */

export function parseReviewRows(values: unknown[][]): { items: ReviewItem[]; index: Record<string, number> } {
  if (!values.length) return { items: [], index: {} };
  const index = headerIndex(values[0]);
  // The Apps Script's header row starts with "Review ID", but older sheets left it blank.
  if (index[normalizeHeader('Review ID')] === undefined) index[normalizeHeader('Review ID')] = 0;
  const get = (row: unknown[], h: string) => {
    const i = index[normalizeHeader(h)];
    return i === undefined ? '' : row[i];
  };

  const items: ReviewItem[] = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r] ?? [];
    const id = cellText(get(row, 'Review ID'));
    if (!id) continue;

    let data: Record<string, any> = {};
    try {
      data = JSON.parse(cellText(get(row, 'Data')) || '{}');
    } catch {
      data = {};
    }

    const tx: ReviewTx | null = data.tx ?? null;
    const confidence = parseAmount(get(row, 'Confidence'));

    items.push({
      id,
      row: r + 1,
      status: cellText(get(row, 'Status')).toUpperCase(),
      createdAt: toWallString(get(row, 'Created At')) ?? cellText(get(row, 'Created At')),
      resolvedAt: toWallString(get(row, 'Resolved At')) ?? cellText(get(row, 'Resolved At')),
      kind: data.kind === 'duplicate_check' ? 'duplicate_check' : 'review',
      tx,
      preview: data.preview ?? null,
      merchant: data.merchant ?? cellText(get(row, 'Merchant')),
      reference: data.reference ?? cellText(get(row, 'Reference')),
      smsAccount: data.smsAccount ?? '',
      smsType: data.smsType ?? '',
      rawSms: data.rawSms ?? '',
      edited: !!data.edited,
      resolvedBy: data.resolvedBy ?? '',
      resolution: data.resolution ?? '',
      match: data.match ?? null,
      data,
      confidence: confidence ?? (tx && typeof tx.confidence === 'number' ? tx.confidence : null)
    });
  }
  return { items, index };
}

export function parseRules(values: unknown[][]): Rule[] {
  const rules: Rule[] = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r] ?? [];
    const key = cellText(row[0]);
    if (!key) continue;
    rules.push({
      row: r + 1,
      key,
      merchant: cellText(row[1]),
      smsType: cellText(row[2]),
      type: cellText(row[3]),
      category: cellText(row[4]),
      subCategory: cellText(row[5]),
      description: cellText(row[6]),
      uses: Number(row[7]) || 0,
      status: (cellText(row[8]) || 'ACTIVE').toUpperCase(),
      source: cellText(row[9]),
      lastUsed: toWallString(row[10]) ?? cellText(row[10])
    });
  }
  return rules;
}

export function emptyTree(): CategoryTree {
  return { Expense: [], Income: [], Transfer: [] };
}

function addToTree(tree: CategoryTree, type: string, category: string, sub: string) {
  const t = TX_TYPES.find((x) => x.toLowerCase() === type.toLowerCase());
  if (!t || !category) return;
  let node = tree[t].find((n) => n.name.toLowerCase() === category.toLowerCase());
  if (!node) {
    node = { name: category, subs: [] };
    tree[t].push(node);
  }
  if (sub && !node.subs.some((s) => s.toLowerCase() === sub.toLowerCase())) node.subs.push(sub);
}

/** Categories tab first; otherwise ezBookkeeping defaults. Categories used in rows are always added. */
export function buildCategoryTree(categoryRows: unknown[][] | null, txs: Tx[]): CategoryTree {
  const tree = emptyTree();
  const hasTab = !!categoryRows && categoryRows.length > 1;

  if (hasTab) {
    const index = headerIndex(categoryRows![0]);
    const get = (row: unknown[], h: string) => {
      const i = index[normalizeHeader(h)];
      return i === undefined ? '' : row[i];
    };
    for (let r = 1; r < categoryRows!.length; r++) {
      const row = categoryRows![r];
      const hidden = cellText(get(row, 'Hidden')).toLowerCase();
      if (hidden === 'true' || hidden === 'yes' || hidden === '1') continue;
      addToTree(tree, cellText(get(row, 'Type')), cellText(get(row, 'Category')), cellText(get(row, 'Sub Category')));
    }
  } else {
    for (const type of TX_TYPES) {
      for (const [name, subs] of DEFAULT_CATEGORIES[type]) {
        subs.forEach((s) => addToTree(tree, type, name, s));
      }
    }
  }

  for (const tx of txs) addToTree(tree, tx.type, tx.category, tx.subCategory);
  return tree;
}

export function buildAccounts(accountRows: unknown[][] | null, txs: Tx[]): Account[] {
  const map = new Map<string, Account>();
  if (accountRows && accountRows.length > 1) {
    const index = headerIndex(accountRows[0]);
    const ai = index[normalizeHeader('Account')] ?? 0;
    const ci = index[normalizeHeader('Currency')] ?? 1;
    const hi = index[normalizeHeader('Hidden')];
    for (let r = 1; r < accountRows.length; r++) {
      const row = accountRows[r];
      const name = cellText(row[ai]);
      const hidden = hi === undefined ? '' : cellText(row[hi]).toLowerCase();
      if (!name || hidden === 'true' || hidden === 'yes') continue;
      map.set(name.toLowerCase(), { name, currency: cellText(row[ci]) || 'INR' });
    }
  }
  for (const tx of txs) {
    for (const [name, cur] of [
      [tx.account, tx.currency],
      [tx.account2, tx.account2Currency]
    ] as const) {
      if (name && !map.has(name.toLowerCase())) map.set(name.toLowerCase(), { name, currency: cur || 'INR' });
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function parseFilters(values: unknown[][]): SavedFilter[] {
  const out: SavedFilter[] = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r] ?? [];
    const name = cellText(row[0]);
    if (!name) continue;
    out.push({ row: r + 1, name, spec: cellText(row[1]), createdAt: toWallString(row[2]) ?? '' });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Merchant rules: same keys and semantics as Memory.gs                */
/* ------------------------------------------------------------------ */

export function merchantKey(merchant: string): string {
  return String(merchant || '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\b\d+\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function merchantRuleKey(merchant: string, smsType: string): string {
  const name = merchantKey(merchant);
  if (!name) return '';
  const type = normalizeType(smsType);
  return `${TX_TYPES.includes(type as TxType) ? type : 'Expense'}|${name}`;
}
