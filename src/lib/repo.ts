/**
 * Everything the app reads from and writes to the spreadsheet.
 *
 * Writing rules (rows have no stable position: the bot appends, rows aren't sorted):
 *   - every edit/delete first re-reads the row and compares its signature; if it changed, nothing is
 *     written (ConflictError) and the UI reloads;
 *   - a move to another month appends the new row BEFORE deleting the old one, so a failure can
 *     duplicate a row but never lose one;
 *   - review items are claimed with status SAVING (the Apps Script uses the same status), and put
 *     back to PENDING if the save fails.
 */

import { formatWall, nowString, parseWall, toWallString, zoneOffset } from './dates';
import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES } from './defaults';
import {
  asSheetText,
  buildAccounts,
  buildCategoryTree,
  buildMonthRow,
  cellText,
  merchantKey,
  merchantRuleKey,
  newTxId,
  normalizeType,
  parseAmount,
  parseFilters,
  parseMonthRows,
  parseReviewRows,
  parseRules,
  rowSignature,
  splitTags,
  type Account,
  type CategoryTree,
  type MonthTab,
  type ReviewItem,
  type ReviewTx,
  type Rule,
  type SavedFilter,
  type Tx,
  type TxInput
} from './model';
import {
  DELETED_HEADERS,
  FILTER_HEADERS,
  MONTH_EXTRA_HEADERS,
  MONTH_HEADERS,
  REVIEW_STATUS,
  RULES_HEADERS,
  SPECIAL_TABS,
  TAB,
  TX_TYPES,
  headerIndex,
  monthTabName,
  normalizeHeader,
  parseMonthTab
} from './schema';
import { ConflictError, colLetter, quoteTab, rowRange, type SheetMeta, type SheetsApi } from './sheets';

export interface Snapshot {
  spreadsheetId: string;
  title: string;
  loadedAt: string;
  tabs: string[];
  months: MonthTab[];
  txs: Tx[];
  review: ReviewItem[];
  reviewIndex: Record<string, number>;
  rules: Rule[];
  categories: CategoryTree;
  hasCategoryTab: boolean;
  accounts: Account[];
  filters: SavedFilter[];
  /** Special tabs the app would like that this sheet doesn't have yet. */
  missingTabs: string[];
  /** Month tabs without the ID / Source / Updated At columns. */
  monthsMissingColumns: string[];
  rowsWithoutId: number;
  sheetIds: Record<string, number>;
}

const WIDE = 'A1:AZ';

export class SheetRepo {
  constructor(
    public api: SheetsApi,
    public spreadsheetId: string
  ) {}

  /* ---------------------------------------------------------------- */
  /* Load                                                              */
  /* ---------------------------------------------------------------- */

  async load(): Promise<Snapshot> {
    const meta = await this.api.getMeta(this.spreadsheetId);
    const sheetIds = Object.fromEntries(meta.tabs.map((t) => [t.title, t.sheetId]));

    const monthMetas = meta.tabs
      .map((t) => ({ t, m: parseMonthTab(t.title) }))
      .filter((x): x is { t: (typeof meta.tabs)[number]; m: { year: number; month: number } } => !!x.m)
      .sort((a, b) => a.m.year * 12 + a.m.month - (b.m.year * 12 + b.m.month));

    const specials = Object.keys(SPECIAL_TABS).filter((title) => title in sheetIds);
    const ranges = [...monthMetas.map((x) => `${quoteTab(x.t.title)}!${WIDE}`), ...specials.map((s) => `${quoteTab(s)}!${WIDE}`)];
    const values = await this.api.batchGet(this.spreadsheetId, ranges);

    const months: MonthTab[] = [];
    const txs: Tx[] = [];
    const monthsMissingColumns: string[] = [];

    monthMetas.forEach((x, i) => {
      const data = values[i] ?? [];
      const headers = (data[0] ?? []).map((h) => cellText(h));
      const tab: MonthTab = { title: x.t.title, year: x.m.year, month: x.m.month, sheetId: x.t.sheetId, headers, index: headerIndex(headers) };
      months.push(tab);
      if (headers.length && MONTH_EXTRA_HEADERS.some((h) => tab.index[normalizeHeader(h)] === undefined)) monthsMissingColumns.push(tab.title);
      txs.push(...parseMonthRows(tab, data));
    });

    const special = (title: string): unknown[][] | null => {
      const i = specials.indexOf(title);
      return i === -1 ? null : values[monthMetas.length + i] ?? [];
    };

    const reviewParsed = parseReviewRows(special(TAB.review) ?? []);
    const categoryRows = special(TAB.categories);

    txs.sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : b.row - a.row));

    return {
      spreadsheetId: this.spreadsheetId,
      title: meta.title,
      loadedAt: nowString(),
      tabs: meta.tabs.map((t) => t.title),
      months,
      txs,
      review: reviewParsed.items,
      reviewIndex: reviewParsed.index,
      rules: parseRules(special(TAB.rules) ?? []),
      categories: buildCategoryTree(categoryRows, txs),
      hasCategoryTab: !!categoryRows && categoryRows.length > 1,
      accounts: buildAccounts(special(TAB.accounts), txs),
      filters: parseFilters(special(TAB.filters) ?? []),
      missingTabs: Object.keys(SPECIAL_TABS).filter((t) => !(t in sheetIds)),
      monthsMissingColumns,
      rowsWithoutId: txs.filter((t) => !t.id).length,
      sheetIds
    };
  }

  /* ---------------------------------------------------------------- */
  /* Tabs and columns                                                  */
  /* ---------------------------------------------------------------- */

  /** Adds missing special tabs with their header rows (frozen + bold). Returns the titles added. */
  async ensureSpecialTabs(titles: string[]): Promise<string[]> {
    const meta = await this.api.getMeta(this.spreadsheetId);
    const existing = new Set(meta.tabs.map((t) => t.title));
    const toAdd = titles.filter((t) => !existing.has(t));
    if (!toAdd.length) return [];

    const reply = await this.api.batchUpdate(
      this.spreadsheetId,
      toAdd.map((title) => ({ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } }))
    );
    await this.api.batchUpdateValues(
      this.spreadsheetId,
      toAdd.map((title) => ({ range: `${quoteTab(title)}!A1`, values: [SPECIAL_TABS[title]] }))
    );
    const ids: number[] = (reply.replies ?? []).map((r) => r.addSheet?.properties?.sheetId).filter((x) => typeof x === 'number');
    await this.boldHeaders(ids);
    return toAdd;
  }

  private async boldHeaders(sheetIds: number[]) {
    if (!sheetIds.length) return;
    await this.api.batchUpdate(
      this.spreadsheetId,
      sheetIds.map((sheetId) => ({
        repeatCell: {
          range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
          cell: { userEnteredFormat: { textFormat: { bold: true } } },
          fields: 'userEnteredFormat.textFormat.bold'
        }
      }))
    );
  }

  /** Makes sure a month tab exists and has every column this app writes. Returns its fresh layout. */
  async ensureMonthTab(year: number, month: number, snapshot?: Snapshot): Promise<MonthTab> {
    const title = monthTabName(year, month);
    let tab = snapshot?.months.find((m) => m.title === title);

    if (!tab) {
      const meta = await this.api.getMeta(this.spreadsheetId);
      const found = meta.tabs.find((t) => t.title === title);
      let sheetId: number;
      if (found) {
        sheetId = found.sheetId;
      } else {
        const reply = await this.api.batchUpdate(this.spreadsheetId, [
          { addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } }
        ]);
        sheetId = reply.replies?.[0]?.addSheet?.properties?.sheetId;
        await this.boldHeaders([sheetId]);
      }
      const header = await this.api.get(this.spreadsheetId, `${quoteTab(title)}!1:1`);
      const headers = (header[0] ?? []).map(cellText);
      tab = { title, year, month, sheetId, headers, index: headerIndex(headers) };
    }

    return this.ensureMonthColumns(tab);
  }

  /** Lays down the header row on an empty tab, or appends the ID / Source / Updated At columns. */
  async ensureMonthColumns(tab: MonthTab): Promise<MonthTab> {
    const current = await this.api.get(this.spreadsheetId, `${quoteTab(tab.title)}!1:1`);
    const headers = (current[0] ?? []).map(cellText);
    while (headers.length && !headers[headers.length - 1]) headers.pop();

    if (!headers.length) {
      await this.api.update(this.spreadsheetId, `${quoteTab(tab.title)}!A1`, [MONTH_HEADERS]);
      return { ...tab, headers: [...MONTH_HEADERS], index: headerIndex(MONTH_HEADERS) };
    }

    const index = headerIndex(headers);
    const missing = MONTH_EXTRA_HEADERS.filter((h) => index[normalizeHeader(h)] === undefined);
    if (missing.length) {
      await this.api.update(this.spreadsheetId, `${quoteTab(tab.title)}!${colLetter(headers.length)}1`, [missing]);
      headers.push(...missing);
    }
    return { ...tab, headers, index: headerIndex(headers) };
  }

  private async verifyRow(tab: MonthTab, tx: Tx): Promise<unknown[]> {
    const width = Math.max(tab.headers.length, tx.raw.length, 1);
    const current = (await this.api.get(this.spreadsheetId, rowRange(tab.title, tx.row, width)))[0] ?? [];
    if (rowSignature(current, tab.index) !== rowSignature(tx.raw, tab.index)) throw new ConflictError();
    return current;
  }

  /* ---------------------------------------------------------------- */
  /* Transactions                                                      */
  /* ---------------------------------------------------------------- */

  private monthOf(time: string) {
    const t = parseWall(time);
    if (!t) throw new Error(`Invalid date: ${time}`);
    return { year: t.y, month: t.m };
  }

  async addTx(input: TxInput, snapshot?: Snapshot): Promise<{ tab: string; row: number; id: string }> {
    const { year, month } = this.monthOf(input.time);
    const tab = await this.ensureMonthTab(year, month, snapshot);
    const id = input.id || newTxId();
    const row = buildMonthRow(
      { ...input, id, timezone: input.timezone || zoneOffset(), source: input.source || 'app', updatedAt: nowString() },
      tab.headers
    );
    const at = await this.api.append(this.spreadsheetId, `${quoteTab(tab.title)}!A1`, [row]);
    return { tab: tab.title, row: at, id };
  }

  async updateTx(tx: Tx, input: TxInput, snapshot: Snapshot): Promise<void> {
    const loaded = snapshot.months.find((m) => m.title === tx.tab);
    if (!loaded) throw new ConflictError('The month tab for this row is gone. Reloaded.');
    const tab = await this.ensureMonthColumns(loaded);
    await this.verifyRow(tab, tx);

    const id = tx.id || newTxId();
    const merged: TxInput = { ...input, id, source: tx.source || input.source || 'app', updatedAt: nowString(), timezone: input.timezone || tx.timezone || zoneOffset() };
    const target = this.monthOf(input.time);

    if (target.year === tab.year && target.month === tab.month) {
      await this.api.update(this.spreadsheetId, rowRange(tab.title, tx.row, tab.headers.length), [buildMonthRow(merged, tab.headers, tx.raw)]);
      return;
    }

    // Moving to another month: add the new row first, then remove the old one.
    await this.addTx(merged, snapshot);
    await this.deleteRows(tab.sheetId, [tx.row]);
  }

  async deleteTx(tx: Tx, snapshot: Snapshot): Promise<DeletedRecord> {
    const tab = snapshot.months.find((m) => m.title === tx.tab);
    if (!tab) throw new ConflictError('The month tab for this row is gone. Reloaded.');
    const current = await this.verifyRow(tab, tx);

    await this.ensureSpecialTabs([TAB.deleted]);
    const rowData = JSON.stringify({ headers: tab.headers, values: current });
    const deletedRow = await this.api.append(this.spreadsheetId, `${quoteTab(TAB.deleted)}!A1`, [
      [nowString(), tx.tab, tx.time, tx.type, asSheetText(tx.category), asSheetText(tx.subCategory), asSheetText(tx.account), tx.amount, asSheetText(tx.description), rowData]
    ]);

    await this.deleteRows(tab.sheetId, [tx.row]);
    return { tab: tx.tab, headers: tab.headers, values: current, deletedRow, rowData };
  }

  /** Puts a deleted row back (at the end of its month tab) and removes it from the Deleted tab. */
  async undoDelete(record: DeletedRecord): Promise<void> {
    const values = record.values.map((v) => (typeof v === 'string' ? asSheetText(v) : v));
    await this.api.append(this.spreadsheetId, `${quoteTab(record.tab)}!A1`, [values]);

    const meta = await this.api.getMeta(this.spreadsheetId);
    const deletedId = meta.tabs.find((t) => t.title === TAB.deleted)?.sheetId;
    if (deletedId === undefined || record.deletedRow < 2) return;
    const check = await this.api.get(this.spreadsheetId, rowRange(TAB.deleted, record.deletedRow, DELETED_HEADERS.length));
    if (cellText(check[0]?.[DELETED_HEADERS.length - 1]) === record.rowData) await this.deleteRows(deletedId, [record.deletedRow]);
  }

  private async deleteRows(sheetId: number, rows: number[]) {
    // Highest first so earlier deletions don't shift later ones.
    const sorted = [...rows].sort((a, b) => b - a);
    await this.api.batchUpdate(
      this.spreadsheetId,
      sorted.map((row) => ({ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: row - 1, endIndex: row } } }))
    );
  }

  /** Writes an ID into every month row that has none (and adds the ID / Source / Updated At columns). */
  async backfillIds(snapshot: Snapshot): Promise<number> {
    let filled = 0;
    const data: Array<{ range: string; values: unknown[][] }> = [];

    for (const loaded of snapshot.months) {
      const tab = await this.ensureMonthColumns(loaded);
      const col = tab.index[normalizeHeader('ID')];
      const rows = snapshot.txs.filter((t) => t.tab === tab.title).sort((a, b) => a.row - b.row);
      if (!rows.length || col === undefined) continue;
      const last = rows[rows.length - 1].row;
      const column: unknown[][] = [];
      const byRow = new Map(rows.map((t) => [t.row, t]));
      for (let r = 2; r <= last; r++) {
        const t = byRow.get(r);
        if (!t) column.push(['']);
        else if (t.id) column.push([t.id]);
        else {
          column.push([newTxId()]);
          filled++;
        }
      }
      data.push({ range: `${quoteTab(tab.title)}!${colLetter(col)}2:${colLetter(col)}${last}`, values: column });
    }

    await this.api.batchUpdateValues(this.spreadsheetId, data);
    return filled;
  }

  /* ---------------------------------------------------------------- */
  /* Review queue                                                      */
  /* ---------------------------------------------------------------- */

  private async readReviewRow(item: ReviewItem) {
    const rows = await this.api.get(this.spreadsheetId, `${quoteTab(TAB.review)}!A1:Z1`);
    const header = rows[0] ?? [];
    const width = Math.max(header.length, 15);
    const current = (await this.api.get(this.spreadsheetId, rowRange(TAB.review, item.row, width)))[0] ?? [];
    const parsed = parseReviewRows([header, ...Array(item.row - 2).fill([]), current]);
    const fresh = parsed.items.find((i) => i.row === item.row);
    if (!fresh || fresh.id !== item.id) throw new ConflictError(`${item.id} moved in the Review tab. Reloaded.`);
    return { fresh, index: parsed.index };
  }

  private async writeReviewCells(item: ReviewItem, index: Record<string, number>, cells: Record<string, unknown>) {
    const data = Object.entries(cells)
      .map(([header, value]) => {
        const col = index[normalizeHeader(header)];
        return col === undefined ? null : { range: `${quoteTab(TAB.review)}!${colLetter(col)}${item.row}`, values: [[value]] };
      })
      .filter((x): x is { range: string; values: unknown[][] } => !!x);
    await this.api.batchUpdateValues(this.spreadsheetId, data);
  }

  private dataJson(item: ReviewItem, patch: Record<string, unknown>) {
    return JSON.stringify({ ...item.data, ...patch });
  }

  /** Claims a pending item by setting SAVING, exactly like the Apps Script does under its lock. */
  private async claim(item: ReviewItem, kind: ReviewItem['kind']) {
    const { fresh, index } = await this.readReviewRow(item);
    if (fresh.kind !== kind) throw new ConflictError(`${item.id} is a different kind of review item. Reloaded.`);
    if (fresh.status !== REVIEW_STATUS.PENDING) throw new ConflictError(`${item.id} is already ${fresh.status.toLowerCase()} (Telegram or another device). Reloaded.`);
    await this.writeReviewCells(fresh, index, { Status: REVIEW_STATUS.SAVING });
    return { fresh, index };
  }

  private async release(item: ReviewItem, index: Record<string, number>) {
    try {
      await this.writeReviewCells(item, index, { Status: REVIEW_STATUS.PENDING });
    } catch {
      /* the original error is more useful */
    }
  }

  /** Save (optionally edited) to its month tab; status SAVED; learns the merchant rule. */
  async reviewSave(item: ReviewItem, input: TxInput, edited: boolean, snapshot: Snapshot, baseTx?: ReviewTx): Promise<string> {
    const { fresh, index } = await this.claim(item, 'review');
    let saved;
    try {
      saved = await this.addTx({ ...input, source: 'review' }, snapshot);
    } catch (error) {
      await this.release(fresh, index);
      throw error;
    }

    // baseTx: the AI's re-categorised transaction (keeps its category ids).
    const tx = mergeReviewTx(baseTx ?? fresh.tx ?? {}, input);
    await this.writeReviewCells(fresh, index, {
      Status: REVIEW_STATUS.SAVED,
      'Resolved At': nowString(),
      Category: asSheetText(input.category),
      'Sub Category': asSheetText(input.subCategory),
      Description: asSheetText(input.description),
      Data: this.dataJson(fresh, { tx, edited: fresh.edited || edited, resolvedBy: 'app' })
    });

    if (fresh.merchant) await this.learnRule(fresh.merchant, fresh.smsType || input.type, input, edited || fresh.edited ? 'review-edit' : 'review-save');
    return saved.tab;
  }

  async reviewIgnore(item: ReviewItem): Promise<void> {
    const { fresh, index } = await this.readReviewRow(item);
    if (fresh.status !== REVIEW_STATUS.PENDING) throw new ConflictError(`${item.id} is already ${fresh.status.toLowerCase()}. Reloaded.`);
    await this.writeReviewCells(fresh, index, {
      Status: REVIEW_STATUS.IGNORED,
      'Resolved At': nowString(),
      Data: this.dataJson(fresh, { resolvedBy: 'app' })
    });
  }

  /** "Same — skip": the SMS is a payment already entered by hand. */
  async reviewSkipDuplicate(item: ReviewItem): Promise<void> {
    const { fresh, index } = await this.readReviewRow(item);
    if (fresh.kind !== 'duplicate_check') throw new ConflictError('This item has no Same/Different choice.');
    if (fresh.status !== REVIEW_STATUS.PENDING) throw new ConflictError(`${item.id} is already ${fresh.status.toLowerCase()}. Reloaded.`);

    let resolution = 'Kept your existing entry; the SMS was not saved.';
    const rows = fresh.match?.rows ?? [];
    if (fresh.merchant && rows.length === 1 && rows[0].category) {
      const rule = await this.learnRule(
        fresh.merchant,
        fresh.smsType || fresh.preview?.type || 'Expense',
        {
          time: nowString(),
          type: normalizeType(fresh.preview?.type || 'Expense'),
          category: rows[0].category ?? '',
          subCategory: rows[0].subCategory ?? '',
          account: '',
          amount: 0,
          tags: [],
          description: rows[0].description ?? ''
        },
        'manual-duplicate'
      );
      if (rule) resolution += `\nRemembered: ${rule.merchant} → ${rows[0].category}${rows[0].subCategory ? ' / ' + rows[0].subCategory : ''}`;
    }

    await this.writeReviewCells(fresh, index, {
      Status: REVIEW_STATUS.DUPLICATE,
      'Resolved At': nowString(),
      Data: this.dataJson(fresh, { resolution, resolvedBy: 'app' })
    });
  }

  /** "Different — save": save the SMS as its own transaction with the category you picked. */
  async reviewSaveDifferent(item: ReviewItem, input: TxInput, snapshot: Snapshot): Promise<string> {
    const { fresh, index } = await this.claim(item, 'duplicate_check');
    let saved;
    try {
      saved = await this.addTx({ ...input, source: 'review' }, snapshot);
    } catch (error) {
      await this.release(fresh, index);
      throw error;
    }
    await this.writeReviewCells(fresh, index, {
      Status: REVIEW_STATUS.SAVED,
      'Resolved At': nowString(),
      Data: this.dataJson(fresh, { resolution: 'Saved as a separate transaction from the Expense Tracker app.', resolvedBy: 'app', tx: mergeReviewTx(fresh.preview ?? {}, input) })
    });
    if (fresh.merchant) await this.learnRule(fresh.merchant, fresh.smsType || input.type, input, 'review-save');
    return saved.tab;
  }

  /* ---------------------------------------------------------------- */
  /* Merchant rules (same semantics as Memory.gs learnMerchantRule_)   */
  /* ---------------------------------------------------------------- */

  async learnRule(merchant: string, smsType: string, tx: TxInput, source: string): Promise<Rule | null> {
    try {
      const key = merchantRuleKey(merchant, smsType);
      if (!key || !tx.category) return null;
      await this.ensureSpecialTabs([TAB.rules]);
      const rules = parseRules(await this.api.get(this.spreadsheetId, `${quoteTab(TAB.rules)}!A1:K`));
      const now = nowString();
      let rule = rules.find((r) => r.key === key) ?? null;

      if (!rule) {
        rule = {
          row: 0,
          key,
          merchant: merchantKey(merchant),
          smsType: key.split('|')[0],
          type: tx.type || 'Expense',
          category: tx.category,
          subCategory: tx.subCategory,
          description: tx.description,
          uses: 1,
          status: 'ACTIVE',
          source,
          lastUsed: now
        };
      } else {
        if (rule.status === 'DISABLED') return rule;
        const same =
          rule.type.toLowerCase() === tx.type.toLowerCase() &&
          rule.category.toLowerCase() === tx.category.toLowerCase() &&
          rule.subCategory.toLowerCase() === tx.subCategory.toLowerCase();
        if (!same) rule.status = 'AMBIGUOUS';
        rule.type = tx.type || rule.type;
        rule.category = tx.category || rule.category;
        rule.subCategory = tx.subCategory;
        rule.description = tx.description || rule.description;
        rule.uses += 1;
        rule.source = source;
        rule.lastUsed = now;
      }

      const values = [
        [rule.key, asSheetText(rule.merchant), rule.smsType, rule.type, rule.category, rule.subCategory, asSheetText(rule.description), rule.uses, rule.status, rule.source, rule.lastUsed]
      ];
      if (rule.row) await this.api.update(this.spreadsheetId, rowRange(TAB.rules, rule.row, RULES_HEADERS.length), values);
      else rule.row = await this.api.append(this.spreadsheetId, `${quoteTab(TAB.rules)}!A1`, values);
      return rule;
    } catch {
      // Same as the Apps Script: learning must never break a save that already succeeded.
      return null;
    }
  }

  /** Edits a merchant rule ("memory") in place. */
  async updateRule(rule: Rule, patch: Partial<Pick<Rule, 'type' | 'category' | 'subCategory' | 'description' | 'status'>>): Promise<void> {
    const current = await this.api.get(this.spreadsheetId, rowRange(TAB.rules, rule.row, RULES_HEADERS.length));
    if (cellText(current[0]?.[0]) !== rule.key) throw new ConflictError('The Rules sheet changed. Reloaded.');
    const next = { ...rule, ...patch };
    await this.api.update(this.spreadsheetId, rowRange(TAB.rules, rule.row, RULES_HEADERS.length), [
      [next.key, asSheetText(next.merchant), next.smsType, next.type, next.category, next.subCategory, asSheetText(next.description), next.uses, next.status, patch.status && Object.keys(patch).length === 1 ? next.source : 'app-edit', next.lastUsed]
    ]);
  }

  async deleteRule(rule: Rule): Promise<void> {
    const meta = await this.api.getMeta(this.spreadsheetId);
    const sheetId = meta.tabs.find((t) => t.title === TAB.rules)?.sheetId;
    if (sheetId === undefined) return;
    const current = await this.api.get(this.spreadsheetId, rowRange(TAB.rules, rule.row, 1));
    if (cellText(current[0]?.[0]) !== rule.key) throw new ConflictError('The Rules sheet changed. Reloaded.');
    await this.deleteRows(sheetId, [rule.row]);
  }

  /* ---------------------------------------------------------------- */
  /* Saved filters                                                     */
  /* ---------------------------------------------------------------- */

  async saveFilter(name: string, spec: string): Promise<void> {
    await this.ensureSpecialTabs([TAB.filters]);
    const filters = parseFilters(await this.api.get(this.spreadsheetId, `${quoteTab(TAB.filters)}!A1:D`));
    const existing = filters.find((f) => f.name.toLowerCase() === name.toLowerCase());
    const now = nowString();
    if (existing) {
      await this.api.update(this.spreadsheetId, rowRange(TAB.filters, existing.row, FILTER_HEADERS.length), [
        [asSheetText(existing.name), spec, existing.createdAt || now, now]
      ]);
    } else {
      await this.api.append(this.spreadsheetId, `${quoteTab(TAB.filters)}!A1`, [[asSheetText(name), spec, now, now]]);
    }
  }

  async deleteFilter(filter: SavedFilter): Promise<void> {
    const meta = await this.api.getMeta(this.spreadsheetId);
    const sheetId = meta.tabs.find((t) => t.title === TAB.filters)?.sheetId;
    if (sheetId === undefined) return;
    const current = await this.api.get(this.spreadsheetId, rowRange(TAB.filters, filter.row, 2));
    if (cellText(current[0]?.[0]) !== filter.name) throw new ConflictError('Saved filters changed on another device. Reloaded.');
    await this.deleteRows(sheetId, [filter.row]);
  }

  /* ---------------------------------------------------------------- */
  /* Template / setup                                                  */
  /* ---------------------------------------------------------------- */

  /**
   * Non-destructive setup: adds missing tabs and columns, seeds Categories / Accounts when empty.
   * Safe to run on your live sheet: it never changes or removes existing rows.
   */
  async setupSheet(): Promise<string[]> {
    const report: string[] = [];
    const added = await this.ensureSpecialTabs(Object.keys(SPECIAL_TABS));
    if (added.length) report.push(`Added tabs: ${added.join(', ')}`);

    let snapshot = await this.load();
    const now = parseWall(nowString())!;
    if (!snapshot.months.some((m) => m.year === now.y && m.month === now.m)) {
      await this.ensureMonthTab(now.y, now.m, snapshot);
      report.push(`Added month tab ${monthTabName(now.y, now.m)}`);
    }

    snapshot = await this.load();
    for (const month of snapshot.months) {
      const before = month.headers.length;
      const after = await this.ensureMonthColumns(month);
      if (after.headers.length !== before) report.push(`${month.title}: added ${after.headers.slice(before).join(', ') || 'header row'}`);
    }

    if (!snapshot.hasCategoryTab) {
      const rows = categoryRowsFromTree(snapshot.categories);
      await this.api.update(this.spreadsheetId, `${quoteTab(TAB.categories)}!A2`, rows);
      report.push(`Categories: added ${rows.length} rows (defaults + categories already used)`);
    }

    const accountValues = await this.api.get(this.spreadsheetId, `${quoteTab(TAB.accounts)}!A1:D`);
    if (accountValues.length < 2) {
      const rows = snapshot.accounts.length ? snapshot.accounts.map((a) => [asSheetText(a.name), a.currency, '', '']) : DEFAULT_ACCOUNTS.map(([n, c]) => [n, c, '', '']);
      await this.api.update(this.spreadsheetId, `${quoteTab(TAB.accounts)}!A2`, rows);
      report.push(`Accounts: added ${rows.length} rows`);
    }

    if (!report.length) report.push('Everything is already set up. Nothing changed.');
    return report;
  }

  /** Replaces the Categories or Accounts tab content (used by the Supabase sync). */
  async replaceTab(title: string, headers: string[], rows: unknown[][]): Promise<void> {
    await this.ensureSpecialTabs([title]);
    const old = await this.api.get(this.spreadsheetId, `${quoteTab(title)}!A1:Z`);
    const width = Math.max(headers.length, ...old.map((r) => r.length));
    const blank = Array(width).fill('');
    const padded = [headers, ...rows].map((r) => [...r, ...blank].slice(0, width));
    while (padded.length < old.length) padded.push([...blank]);
    await this.api.update(this.spreadsheetId, `${quoteTab(title)}!A1`, padded);
  }
}

export interface DeletedRecord {
  tab: string;
  headers: string[];
  values: unknown[];
  deletedRow: number;
  rowData: string;
}

/** Creates a brand-new spreadsheet with every tab and column, then seeds it. */
export async function createTemplateSpreadsheet(api: SheetsApi, title: string, timeZone: string): Promise<SheetMeta> {
  const now = parseWall(nowString())!;
  const month = monthTabName(now.y, now.m);
  const meta = await api.create(title, [month, ...Object.keys(SPECIAL_TABS)], timeZone);
  await api.batchUpdateValues(meta.spreadsheetId, [
    { range: `${quoteTab(month)}!A1`, values: [MONTH_HEADERS] },
    ...Object.entries(SPECIAL_TABS).map(([tab, headers]) => ({ range: `${quoteTab(tab)}!A1`, values: [headers] }))
  ]);
  const repo = new SheetRepo(api, meta.spreadsheetId);
  await repo['boldHeaders'](meta.tabs.map((t) => t.sheetId));
  await repo.setupSheet();
  return meta;
}

export function categoryRowsFromTree(tree: CategoryTree): unknown[][] {
  const rows: unknown[][] = [];
  for (const type of TX_TYPES) {
    for (const node of tree[type]) {
      if (!node.subs.length) rows.push([type, node.name, '', '', '', '']);
      node.subs.forEach((sub) => rows.push([type, node.name, sub, '', '', '']));
    }
  }
  return rows;
}

export function defaultCategoryRows(): unknown[][] {
  const rows: unknown[][] = [];
  for (const type of TX_TYPES) for (const [name, subs] of DEFAULT_CATEGORIES[type]) subs.forEach((s) => rows.push([type, name, s, '', '', '']));
  return rows;
}

/* ------------------------------------------------------------------ */
/* Review helpers                                                      */
/* ------------------------------------------------------------------ */

/** The Apps Script tx object (Data JSON) -> the app's input form. */
export function reviewTxToInput(rtx: ReviewTx | null): TxInput {
  const r = rtx ?? {};
  const time = toWallString(r.date) ?? nowString();
  return {
    time,
    timezone: cellText(r.timezone) || zoneOffset(),
    type: normalizeType(r.type || 'Expense') || 'Expense',
    category: cellText(r.category),
    subCategory: cellText(r.sub_category),
    account: cellText(r.account),
    currency: cellText(r.account_currency) || 'INR',
    amount: parseAmount(r.amount) ?? 0,
    account2: cellText(r.account2),
    account2Currency: cellText(r.account2_currency),
    account2Amount: parseAmount(r.account2_amount),
    location: cellText(r.geographic_location),
    tags: splitTags(r.tags),
    description: cellText(r.description)
  };
}

/** Writes the edited fields back into the Apps Script tx object, keeping everything else (ids, timezone name). */
export function mergeReviewTx(rtx: ReviewTx, input: TxInput): ReviewTx {
  const out: ReviewTx = { ...rtx };
  if (cellText(rtx.category) !== input.category) out.category_id = null;
  if (cellText(rtx.sub_category) !== input.subCategory) out.sub_category_id = null;
  out.date = input.time;
  out.type = input.type;
  out.category = input.category;
  out.sub_category = input.subCategory;
  out.description = input.description;
  out.tags = input.tags.join(';');
  out.amount = String(input.amount);
  out.account = input.account;
  return out;
}

export function txToInput(tx: Tx): TxInput {
  return {
    id: tx.id,
    time: tx.time,
    timezone: tx.timezone,
    type: tx.type,
    category: tx.category,
    subCategory: tx.subCategory,
    account: tx.account,
    currency: tx.currency,
    amount: tx.amount,
    account2: tx.account2,
    account2Currency: tx.account2Currency,
    account2Amount: tx.account2Amount,
    location: tx.location,
    tags: [...tx.tags],
    description: tx.description,
    source: tx.source
  };
}

export { formatWall };
