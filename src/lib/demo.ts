/** Sample spreadsheet for demo mode: same tabs and columns as the real sheet, kept in memory. */

import { addMonths, daysInMonth, formatWall, nowWall } from './dates';
import { CATEGORY_HEADERS, FILTER_HEADERS, MONTH_HEADERS, REVIEW_HEADERS, RULES_HEADERS, ACCOUNT_HEADERS, DELETED_HEADERS, monthTabName } from './schema';
import { MemorySheets } from './sheets';
import { categoryRowsFromTree } from './repo';
import { buildCategoryTree } from './model';

export const DEMO_SHEET_ID = 'demo-sheet-000000000000000000000000000';

type Row = [string, string, string, string, string, number, string, string];
// [time, type, category, sub, account, amount, description, tags]

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const FOOD = ['Lunch', 'Dinner', 'Biryani', 'Dosa', 'Parotta', 'Fried rice', 'Waffle', 'Swiggy order'];
const SNACK = ['Snacks', 'Corn snack', 'Ice cream', 'Banana', 'Mushroom snacks'];
const GROCERY = ['Zepto groceries', 'Eggs', 'Vegetables', 'Fruits', 'Corner store', 'Milk and bread'];

function monthRows(year: number, month: number, lastDay: number, rnd: () => number): Row[] {
  const p = (n: number) => String(n).padStart(2, '0');
  const at = (d: number, h: number, mi: number) => `${year}-${p(month)}-${p(d)} ${p(h)}:${p(mi)}:${p(Math.floor(rnd() * 60))}`;
  const pick = <T,>(list: T[]) => list[Math.floor(rnd() * list.length)];
  const rows: Row[] = [];

  rows.push([`${year}-${p(month)}-01 00:00:00`, 'Income', 'Occupational Earnings', 'Salary Income', 'ICICI', 65000, 'Salary', '']);
  if (lastDay >= 1) rows.push([at(1, 11, 57), 'Expense', 'Money Transfer', 'Family Expense', 'ICICI', 10000, 'Family transfer', 'family']);
  if (lastDay >= 2) rows.push([at(2, 13, 1), 'Expense', 'Housing & Houseware', 'Rent & Mortgage', 'ICICI', 15000, 'Home rent', 'home']);
  if (lastDay >= 3) rows.push([at(3, 2, 18), 'Expense', 'Entertainment', 'Subscriptions', 'HDFC', 1109, 'PlayStation Plus', 'subscription']);
  if (lastDay >= 20) rows.push([at(20, 20, 55), 'Expense', 'Communication', 'Telephone Bill', 'HDFC', 1074.98, 'Airtel mobile bill', 'bills']);

  for (let d = 1; d <= lastDay; d++) {
    const n = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const r = rnd();
      const h = 8 + Math.floor(rnd() * 14);
      const mi = Math.floor(rnd() * 60);
      const acct = rnd() < 0.65 ? 'ICICI' : rnd() < 0.7 ? 'Indian' : 'HDFC';
      if (r < 0.35) rows.push([at(d, h, mi), 'Expense', 'Food & Drink', 'Food', acct, 30 + Math.round(rnd() * 400), pick(FOOD), '']);
      else if (r < 0.5) rows.push([at(d, h, mi), 'Expense', 'Food & Drink', 'Fruit & Snack', acct, 20 + Math.round(rnd() * 200), pick(SNACK), '']);
      else if (r < 0.6) rows.push([at(d, h, mi), 'Expense', 'Food & Drink', 'Drink', acct, 10 + Math.round(rnd() * 60), 'Tea at Chai Corner', '']);
      else if (r < 0.75) rows.push([at(d, h, mi), 'Expense', 'Housing & Houseware', 'Grocery', acct, 50 + Math.round(rnd() * 600), pick(GROCERY), 'groceries']);
      else if (r < 0.86) rows.push([at(d, h, mi), 'Expense', 'Transportation', 'Fuel', acct, rnd() < 0.8 ? 200 : 1000, rnd() < 0.8 ? 'Bike petrol' : 'Fuel diesel', 'fuel']);
      else if (r < 0.9) rows.push([at(d, h, mi), 'Expense', 'Communication', 'Express Fee', acct, 200 + Math.round(rnd() * 3) * 500, 'Fastag recharge', 'travel']);
      else if (r < 0.93) rows.push([at(d, h, mi), 'Expense', 'Medical & Healthcare', 'Medications', acct, 80 + Math.round(rnd() * 500), 'Pharmacy', 'health']);
      else if (r < 0.95) rows.push([at(d, h, mi), 'Expense', 'Clothing & Appearance', 'Clothing', acct, 300 + Math.round(rnd() * 1500), 'Clothing store', '']);
      else if (r < 0.97) rows.push([at(d, h, mi), 'Income', 'Miscellaneous', 'Other Income', 'Indian', 500 + Math.round(rnd() * 4) * 500, 'Other income', '']);
      else rows.push([at(d, h, mi), 'Expense', 'Entertainment', 'Movies & Shows', acct, 300 + Math.round(rnd() * 600), 'Movie tickets', 'fun']);
    }
  }
  return rows;
}

function toSheetRow(r: Row, i: number): unknown[] {
  // Unpadded hour, exactly how Google Sheets displays the bot's date cells.
  const time = r[0].replace(/ 0(\d):/, ' $1:');
  const row: unknown[] = [time, '+05:30', r[1], r[2], r[3], r[4], 'INR', r[5], '', '', '', '', r[7], r[6]];
  // Some rows have an ID (written by this app), older ones don't, like a real sheet.
  row.push(i % 3 === 0 ? `TDEMO${i}` : '', i % 3 === 0 ? 'app' : '', '');
  return row;
}

function reviewRow(id: string, status: string, created: string, kind: 'review' | 'duplicate_check', tx: Record<string, unknown>, extra: Record<string, unknown>) {
  const data = { kind, tx: kind === 'review' ? tx : null, preview: kind === 'review' ? null : tx, edited: false, messageId: null, resolvedBy: '', resolution: '', manual: null, sms: null, match: null, ...extra };
  return [id, status, created, tx.date, tx.account, tx.type, tx.amount, extra.merchant, extra.reference, tx.category ?? '', tx.sub_category ?? '', tx.description ?? '', tx.confidence ?? '', '', JSON.stringify(data)];
}

export function createDemoSheets(): MemorySheets {
  const api = new MemorySheets();
  const now = nowWall();
  const rnd = seeded(20261209);
  const tabs: Record<string, unknown[][]> = {};
  let counter = 0;

  for (let back = 3; back >= 0; back--) {
    const { year, month } = addMonths(now.y, now.m, -back);
    const last = back === 0 ? now.d : daysInMonth(year, month);
    const rows = monthRows(year, month, last, rnd).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    // Like the real sheet, a few rows were entered late and sit out of time order.
    for (let i = 5; i + 1 < rows.length; i += 9) [rows[i], rows[i + 1]] = [rows[i + 1], rows[i]];
    tabs[monthTabName(year, month)] = [[...MONTH_HEADERS], ...rows.map((r) => toSheetRow(r, counter++))];
  }

  const p = (n: number) => String(n).padStart(2, '0');
  const today = `${now.y}-${p(now.m)}-${p(now.d)}`;
  const t = (h: number, m: number) => `${today} ${p(h)}:${p(m)}:12`;

  tabs.Review = [
    REVIEW_HEADERS,
    reviewRow('R0001', 'SAVED', formatWall({ ...now, h: 9, mi: 1, s: 0 }), 'review', { date: t(9, 0), type: 'Expense', category: 'Housing & Houseware', sub_category: 'Grocery', account: 'ICICI', amount: '364', description: 'Grocery purchase at Zepto', confidence: 95, account_currency: 'INR' }, { merchant: 'ZEPTO', reference: '100000000001', smsAccount: 'XX123', smsType: 'Expense', rawSms: 'ICICI Bank Acct XX123 debited for Rs 364.00; ZEPTO credited. UPI:100000000001.' }),
    reviewRow('R0002', 'PENDING', formatWall({ ...now, h: 19, mi: 21, s: 0 }), 'review', { date: t(19, 21), type: 'Expense', category: 'Miscellaneous', sub_category: 'Other Expense', account: 'Indian', amount: '240', description: 'City Diagnostics lab test', confidence: 82, account_currency: 'INR' }, { merchant: 'CITY DIAGNOSTICS', reference: '100000000002', smsAccount: '*4567', smsType: 'Expense', rawSms: 'Your A/c *4567 is debited Rs.240.00 to CITY DIAGNOSTICS. UPI:100000000002 - Indian Bank' }),
    reviewRow('R0003', 'PENDING', formatWall({ ...now, h: 20, mi: 5, s: 0 }), 'review', { date: t(20, 4), type: 'Expense', category: 'Miscellaneous', sub_category: 'Other Expense', account: 'ICICI', amount: '597', description: 'Payment to GREEN LEAF STORES', confidence: 70, account_currency: 'INR' }, { merchant: 'GREEN LEAF STORES', reference: '100000000003', smsAccount: 'XX123', smsType: 'Expense', rawSms: 'ICICI Bank Acct XX123 debited for Rs 597.00; GREEN LEAF STORES credited. UPI:100000000003.' }),
    reviewRow('R0004', 'PENDING', formatWall({ ...now, h: 21, mi: 10, s: 0 }), 'duplicate_check', { date: t(21, 9), type: 'Expense', account: 'ICICI', amount: 65, description: 'Possible duplicate of: Tea at Chai Corner' }, { merchant: 'CHAI CORNER', reference: '100000000004', smsAccount: 'XX123', smsType: 'Expense', rawSms: 'ICICI Bank Acct XX123 debited for Rs 65.00; CHAI CORNER credited. UPI:100000000004.', match: { sheet: monthTabName(now.y, now.m), rows: [{ time: '21:05', description: 'Tea at Chai Corner', category: 'Food & Drink', subCategory: 'Drink' }] } })
  ];

  tabs.Rules = [
    RULES_HEADERS,
    ['Expense|ZEPTO', 'ZEPTO', 'Expense', 'Expense', 'Housing & Houseware', 'Grocery', 'Grocery purchase at Zepto', 4, 'ACTIVE', 'import', today + ' 19:59:32'],
    ['Expense|CITY FUELS', 'CITY FUELS', 'Expense', 'Expense', 'Transportation', 'Fuel', 'Bike petrol', 6, 'ACTIVE', 'import', today + ' 19:53:33']
  ];

  const tree = buildCategoryTree(null, []);
  tree.Expense.push({ name: 'Money Transfer', subs: ['Family Expense'] });
  tabs.Categories = [CATEGORY_HEADERS, ...categoryRowsFromTree(tree)];
  tabs.Accounts = [ACCOUNT_HEADERS, ['ICICI', 'INR', '', ''], ['Indian', 'INR', '', ''], ['HDFC', 'INR', '', '']];
  tabs.Filters = [
    FILTER_HEADERS,
    ['Food this month', JSON.stringify({ q: '', period: 'thisMonth', from: '', to: '', types: ['Expense'], categories: ['Food & Drink'], accounts: [], tags: [], min: null, max: null, sort: 'newest' }), today, today],
    ['Big spends', JSON.stringify({ q: 'amount>=1000 type:expense', period: 'last90', from: '', to: '', types: [], categories: [], accounts: [], tags: [], min: null, max: null, sort: 'amountDesc' }), today, today]
  ];
  tabs.Deleted = [DELETED_HEADERS];

  api.load(DEMO_SHEET_ID, 'Expense Tracker (demo)', tabs);
  return api;
}
