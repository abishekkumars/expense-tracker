/**
 * Sheet layout. The first 14 month-tab columns are ezBookkeeping's import format, exactly as the
 * Apps Script bot writes them. The Apps Script writes rows BY COLUMN NAME, so extra columns added at
 * the end (ID, Source, Updated At) never break it: it just leaves them blank.
 */

export const MONTH_BASE_HEADERS = [
  'Time',
  'Timezone',
  'Type',
  'Category',
  'Sub Category',
  'Account',
  'Account Currency',
  'Amount',
  'Account2',
  'Account2 Currency',
  'Account2 Amount',
  'Geographic Location',
  'Tags',
  'Description'
] as const;

/** Columns this app adds to every month tab. */
export const MONTH_EXTRA_HEADERS = ['ID', 'Source', 'Updated At'] as const;

export const MONTH_HEADERS = [...MONTH_BASE_HEADERS, ...MONTH_EXTRA_HEADERS];

/** Same as the Apps Script REVIEW_HEADERS (Review.gs). */
export const REVIEW_HEADERS = [
  'Review ID',
  'Status',
  'Created At',
  'Time',
  'Account',
  'Type',
  'Amount',
  'Merchant',
  'Reference',
  'Category',
  'Sub Category',
  'Description',
  'Confidence',
  'Resolved At',
  'Data'
];

/** Same as the Apps Script RULES_HEADERS (Memory.gs). */
export const RULES_HEADERS = [
  'Key',
  'Merchant',
  'SMS Type',
  'Type',
  'Category',
  'Sub Category',
  'Description',
  'Uses',
  'Status',
  'Source',
  'Last Used'
];

export const CATEGORY_HEADERS = ['Type', 'Category', 'Sub Category', 'Category ID', 'Sub Category ID', 'Hidden'];
export const ACCOUNT_HEADERS = ['Account', 'Currency', 'Account ID', 'Hidden'];
export const FILTER_HEADERS = ['Name', 'Filter', 'Created At', 'Updated At'];
export const DELETED_HEADERS = ['Deleted At', 'From Tab', 'Time', 'Type', 'Category', 'Sub Category', 'Account', 'Amount', 'Description', 'Row Data'];

export const TAB = {
  review: 'Review',
  rules: 'Rules',
  categories: 'Categories',
  accounts: 'Accounts',
  filters: 'Filters',
  deleted: 'Deleted'
} as const;

export const SPECIAL_TABS: Record<string, string[]> = {
  [TAB.review]: REVIEW_HEADERS,
  [TAB.rules]: RULES_HEADERS,
  [TAB.categories]: CATEGORY_HEADERS,
  [TAB.accounts]: ACCOUNT_HEADERS,
  [TAB.filters]: FILTER_HEADERS,
  [TAB.deleted]: DELETED_HEADERS
};

export const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const MONTH_TAB_RE = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4})$/;

/** "Dec 2026" -> { year: 2026, month: 12 }, anything else -> null. */
export function parseMonthTab(title: string): { year: number; month: number } | null {
  const match = MONTH_TAB_RE.exec(title.trim());
  if (!match) return null;
  return { year: Number(match[2]), month: MONTH_NAMES.indexOf(match[1]) + 1 };
}

export function monthTabName(year: number, month: number): string {
  return `${MONTH_NAMES[month - 1]} ${year}`;
}

/** Same normalization the Apps Script (and ezBookkeeping) use to match column names. */
export function normalizeHeader(name: unknown): string {
  return String(name ?? '').toLowerCase().replace(/[\s_-]/g, '');
}

export function headerIndex(headers: unknown[]): Record<string, number> {
  const index: Record<string, number> = {};
  headers.forEach((header, i) => {
    const key = normalizeHeader(header);
    if (key && index[key] === undefined) index[key] = i;
  });
  return index;
}

export const TX_TYPES = ['Expense', 'Income', 'Transfer'] as const;
export type TxType = (typeof TX_TYPES)[number];

export const REVIEW_STATUS = {
  PENDING: 'PENDING',
  SAVED: 'SAVED',
  IGNORED: 'IGNORED',
  RESOLVED: 'RESOLVED',
  DUPLICATE: 'DUPLICATE',
  SAVING: 'SAVING'
} as const;
