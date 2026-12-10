import { beforeEach, describe, expect, it } from 'vitest';
import { parseWall, toWallString } from './dates';
import { applyFilter, emptySpec } from './filters';
import { reviewTxToInput, SheetRepo, txToInput, createTemplateSpreadsheet } from './repo';
import { MONTH_BASE_HEADERS, REVIEW_HEADERS, RULES_HEADERS } from './schema';
import { ConflictError, MemorySheets, parseA1 } from './sheets';

const ID = 'test-sheet-0000000000000000000000000000';

function sheet() {
  const api = new MemorySheets();
  api.load(ID, 'Test', {
    'Dec 2026': [
      [...MONTH_BASE_HEADERS],
      ['2026-12-01 0:00:00', '+05:30', 'Income', 'Occupational Earnings', 'Salary Income', 'ICICI', 'INR', 65000],
      ['2026-12-01 18:57:28', '+05:30', 'Expense', 'Food & Drink', 'Food', 'ICICI', 'INR', 130, '', '', '', '', '', 'Restaurant'],
      ['2026-12-01 11:57:49', '+05:30', 'Expense', 'Transportation', 'Fuel', 'ICICI', 'INR', '200', '', '', '', '', 'fuel;bike', 'Bike petrol']
    ],
    Review: [
      REVIEW_HEADERS,
      [
        'R0002',
        'PENDING',
        '12/9/2026 19:21:00',
        '2026-12-09 19:21:00',
        'Indian',
        'Expense',
        240,
        'CITY DIAGNOSTICS',
        '100000000002',
        'Miscellaneous',
        'Other Expense',
        'Lab',
        82,
        '',
        JSON.stringify({ kind: 'review', tx: { date: '2026-12-09 19:21:00', type: 'Expense', category: 'Miscellaneous', sub_category: 'Other Expense', category_id: '1', account: 'Indian', account_id: '9', amount: '240', description: 'Lab', confidence: 82 }, merchant: 'CITY DIAGNOSTICS', smsType: 'Expense', messageId: 77 })
      ]
    ],
    Rules: [RULES_HEADERS]
  });
  return api;
}

describe('dates', () => {
  it('parses every shape found in the sheet', () => {
    expect(toWallString('2026-12-01 0:00:00')).toBe('2026-12-01 00:00:00');
    expect(toWallString('10/7/2026 19:33:33')).toBe('2026-10-07 19:33:33');
    expect(toWallString('7 oct 2026 09:54')).toBe('2026-10-07 09:54:00');
    expect(toWallString("'2026-10-07 19:33:25")).toBe('2026-10-07 19:33:25');
    expect(parseWall('2026-02-30')).toBeNull();
    expect(toWallString(46000.5)).toBe('2025-12-09 12:00:00');
  });
});

describe('A1 ranges', () => {
  it('parses the ranges the app uses', () => {
    expect(parseA1("'Dec 2026'!A1:AZ")).toMatchObject({ tab: 'Dec 2026', c1: 0, r1: 0, c2: 51 });
    expect(parseA1("'Dec 2026'!A5:Q5")).toMatchObject({ r1: 4, r2: 4, c2: 16 });
    expect(parseA1("'It''s'!1:1")).toMatchObject({ tab: "It's", r1: 0, r2: 0 });
    expect(parseA1("'Review'!N3")).toMatchObject({ c1: 13, c2: 13, r1: 2, r2: 2 });
  });
});

describe('SheetRepo', () => {
  let api: MemorySheets;
  let repo: SheetRepo;
  beforeEach(() => {
    api = sheet();
    repo = new SheetRepo(api, ID);
  });

  it('loads month rows sorted newest first and reports missing setup', async () => {
    const snap = await repo.load();
    expect(snap.txs.map((t) => t.description)).toEqual(['Restaurant', 'Bike petrol', '']);
    expect(snap.txs[1].amount).toBe(200);
    expect(snap.txs[1].tags).toEqual(['fuel', 'bike']);
    expect(snap.monthsMissingColumns).toEqual(['Dec 2026']);
    expect(snap.missingTabs).toContain('Categories');
    expect(snap.review[0].status).toBe('PENDING');
  });

  it('edits a row in place, adding ID / Source / Updated At columns', async () => {
    const snap = await repo.load();
    const tx = snap.txs.find((t) => t.description === 'Restaurant')!;
    await repo.updateTx(tx, { ...txToInput(tx), amount: 150, tags: ['dinner'] }, snap);
    const rows = api.dump(ID)['Dec 2026'];
    expect(rows[0].slice(14)).toEqual(['ID', 'Source', 'Updated At']);
    expect(rows[2][7]).toBe(150);
    expect(rows[2][12]).toBe('dinner');
    expect(String(rows[2][14])).toMatch(/^T/);
    expect(rows[2][1]).toBe('+05:30');
  });

  it('refuses to write when the row changed underneath', async () => {
    const snap = await repo.load();
    const tx = snap.txs.find((t) => t.description === 'Restaurant')!;
    await api.update(ID, "'Dec 2026'!H3", [[999]]);
    await expect(repo.updateTx(tx, { ...txToInput(tx), amount: 1 }, snap)).rejects.toBeInstanceOf(ConflictError);
  });

  it('moves a row to another month (append first, then delete)', async () => {
    const snap = await repo.load();
    const tx = snap.txs.find((t) => t.description === 'Bike petrol')!;
    await repo.updateTx(tx, { ...txToInput(tx), time: '2026-11-30 10:00:00' }, snap);
    const dump = api.dump(ID);
    expect(dump['Nov 2026'][1][13]).toBe('Bike petrol');
    expect(dump['Dec 2026'].some((r) => r[13] === 'Bike petrol')).toBe(false);
  });

  it('deletes into the Deleted tab and can undo', async () => {
    const snap = await repo.load();
    const tx = snap.txs.find((t) => t.description === 'Restaurant')!;
    const record = await repo.deleteTx(tx, snap);
    let dump = api.dump(ID);
    expect(dump['Dec 2026'].length).toBe(3);
    expect(dump.Deleted[1][8]).toBe('Restaurant');
    await repo.undoDelete(record);
    dump = api.dump(ID);
    expect(dump['Dec 2026'].some((r) => r[13] === 'Restaurant')).toBe(true);
    expect(dump.Deleted.length).toBe(1);
  });

  it('saves a pending review item, marks it SAVED and learns the merchant', async () => {
    const snap = await repo.load();
    const item = snap.review[0];
    const input = { ...reviewTxToInput(item.tx), category: 'Medical & Healthcare', subCategory: 'Diagnosis & Treatment', description: 'Blood test' };
    await repo.reviewSave(item, input, true, snap);
    const dump = api.dump(ID);
    expect(dump.Review[1][1]).toBe('SAVED');
    expect(dump.Review[1][9]).toBe('Medical & Healthcare');
    const data = JSON.parse(String(dump.Review[1][14]));
    expect(data.tx.category_id).toBeNull();
    expect(data.messageId).toBe(77);
    expect(data.edited).toBe(true);
    expect(dump['Dec 2026'].some((r) => r[13] === 'Blood test')).toBe(true);
    expect(dump.Rules[1][0]).toBe('Expense|CITY DIAGNOSTICS');
    expect(dump.Rules[1][8]).toBe('ACTIVE');
  });

  it('saves with the AI transaction as the base, keeping its category ids', async () => {
    const snap = await repo.load();
    const item = snap.review[0];
    const aiTx = { ...item.tx, category: 'Medical & Healthcare', sub_category: 'Diagnosis & Treatment', category_id: '42', sub_category_id: '43', description: 'Blood test' };
    await repo.reviewSave(item, reviewTxToInput(aiTx), true, snap, aiTx);
    const data = JSON.parse(String(api.dump(ID).Review[1][14]));
    expect(data.tx.category_id).toBe('42');
    expect(data.tx.sub_category_id).toBe('43');
  });

  it('edits and forgets merchant memory', async () => {
    await api.update(ID, "'Rules'!A2", [['Expense|CITY FUELS', 'CITY FUELS', 'Expense', 'Expense', 'Transportation', 'Fuel', 'Petrol', 3, 'AMBIGUOUS', 'review-save', '2026-12-01 10:00:00']]);
    let snap = await repo.load();
    await repo.updateRule(snap.rules[0], { status: 'ACTIVE', subCategory: 'Parking' });
    snap = await repo.load();
    expect(snap.rules[0]).toMatchObject({ status: 'ACTIVE', subCategory: 'Parking', uses: 3 });
    await repo.deleteRule(snap.rules[0]);
    snap = await repo.load();
    expect(snap.rules).toHaveLength(0);
  });

  it('will not save a review item that Telegram already resolved', async () => {
    const snap = await repo.load();
    await api.update(ID, "'Review'!B2", [['IGNORED']]);
    await expect(repo.reviewSave(snap.review[0], reviewTxToInput(snap.review[0].tx), false, snap)).rejects.toBeInstanceOf(ConflictError);
  });

  it('saves and deletes named filters', async () => {
    await repo.saveFilter('Food', '{"q":"cat:food"}');
    await repo.saveFilter('Food', '{"q":"cat:food amount>100"}');
    let snap = await repo.load();
    expect(snap.filters).toHaveLength(1);
    expect(snap.filters[0].spec).toContain('amount>100');
    await repo.deleteFilter(snap.filters[0]);
    snap = await repo.load();
    expect(snap.filters).toHaveLength(0);
  });

  it('sets up a sheet without touching existing rows', async () => {
    const report = await repo.setupSheet();
    expect(report.join('\n')).toMatch(/Added tabs/);
    const snap = await repo.load();
    expect(snap.missingTabs).toEqual([]);
    expect(snap.txs).toHaveLength(3);
    expect(snap.hasCategoryTab).toBe(true);
  });

  it('backfills IDs', async () => {
    const snap = await repo.load();
    expect(await repo.backfillIds(snap)).toBe(3);
    const after = await repo.load();
    expect(after.rowsWithoutId).toBe(0);
  });
});

describe('template', () => {
  it('creates a complete new spreadsheet', async () => {
    const api = new MemorySheets();
    const meta = await createTemplateSpreadsheet(api, 'Expense Tracker', 'Asia/Kolkata');
    const snap = await new SheetRepo(api, meta.spreadsheetId).load();
    expect(snap.missingTabs).toEqual([]);
    expect(snap.months).toHaveLength(1);
    expect(snap.months[0].headers).toContain('ID');
    expect(snap.categories.Expense.length).toBeGreaterThan(5);
  });
});

describe('filters', () => {
  it('supports the query language', async () => {
    const snap = await new SheetRepo(sheet(), ID).load();
    const run = (q: string) => applyFilter(snap.txs, { ...emptySpec(), q }, '2026-12-09').map((t) => t.description);
    expect(run('amount>150')).toEqual(['Bike petrol', '']);
    expect(run('cat:food')).toEqual(['Restaurant']);
    expect(run('tag:bike')).toEqual(['Bike petrol']);
    expect(run('type:income')).toEqual(['']);
    expect(run('-petrol type:expense')).toEqual(['Restaurant']);
    expect(run('"food & drink"')).toEqual(['Restaurant']);
    expect(run('130')).toEqual(['Restaurant']);
    expect(run('200')).toEqual(['Bike petrol']);
    expect(run('-130 type:expense')).toEqual(['Bike petrol']);
    expect(run('65,000')).toEqual(['']);
  });
});
