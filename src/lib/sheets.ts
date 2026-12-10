/**
 * A small typed client over the Google Sheets REST API v4 (no googleapis bundle), plus an in-memory
 * implementation of the same interface used for demo mode and tests.
 */

export interface TabMeta {
  sheetId: number;
  title: string;
  rowCount: number;
  columnCount: number;
}

export interface SheetMeta {
  spreadsheetId: string;
  title: string;
  tabs: TabMeta[];
}

export interface ValueRange {
  range: string;
  values: unknown[][];
}

export interface SheetsApi {
  readonly kind: 'google' | 'memory';
  getMeta(id: string): Promise<SheetMeta>;
  batchGet(id: string, ranges: string[]): Promise<unknown[][][]>;
  get(id: string, range: string): Promise<unknown[][]>;
  /** USER_ENTERED semantics: "'" forces text, dates/numbers are parsed, exactly like the Apps Script. */
  update(id: string, range: string, values: unknown[][]): Promise<void>;
  batchUpdateValues(id: string, data: ValueRange[]): Promise<void>;
  /** Appends after the last row of the table; returns the 1-based sheet row of the first appended row. */
  append(id: string, range: string, values: unknown[][]): Promise<number>;
  batchUpdate(id: string, requests: object[]): Promise<{ replies?: Array<Record<string, any>> }>;
  create(title: string, tabs: string[], timeZone: string): Promise<SheetMeta>;
}

export class AuthError extends Error {
  constructor(message = 'Your Google sign-in has expired. Sign in again.') {
    super(message);
    this.name = 'AuthError';
  }
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

/** A row changed in the sheet since it was loaded: nothing was written. */
export class ConflictError extends Error {
  constructor(message = 'This row changed in the sheet since it was loaded. Reloaded the latest data; nothing was written.') {
    super(message);
    this.name = 'ConflictError';
  }
}

export function quoteTab(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

export function colLetter(index0: number): string {
  let n = index0 + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function rowRange(tab: string, row: number, width: number): string {
  return `${quoteTab(tab)}!A${row}:${colLetter(Math.max(width, 1) - 1)}${row}`;
}

/** Extracts a 1-based Google Sheets ID from a full URL or returns the input if it already is an ID. */
export function spreadsheetIdFromUrl(input: string): string | null {
  const text = input.trim();
  const m = /\/spreadsheets\/d\/([a-zA-Z0-9-_]{20,})/.exec(text);
  if (m) return m[1];
  if (/^[a-zA-Z0-9-_]{30,}$/.test(text)) return text;
  return null;
}

/* ------------------------------------------------------------------ */
/* Google implementation                                               */
/* ------------------------------------------------------------------ */

const BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const READ_OPTS = 'valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING';

export class GoogleSheets implements SheetsApi {
  readonly kind = 'google' as const;

  constructor(private token: () => string | null) {}

  private async call<T>(url: string, init: RequestInit = {}, retry = true): Promise<T> {
    const token = this.token();
    if (!token) throw new AuthError('Sign in with Google to load your sheet.');

    const response = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) }
    });

    if (response.status === 401) throw new AuthError();

    if ((response.status === 429 || response.status >= 500) && retry) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      return this.call<T>(url, init, false);
    }

    if (!response.ok) {
      let message = `Google Sheets error ${response.status}`;
      try {
        const body = await response.json();
        message = body?.error?.message ? `${body.error.message}` : message;
      } catch {
        /* keep default */
      }
      if (response.status === 403) message = `No access to this sheet. ${message}`;
      if (response.status === 404) message = 'Sheet not found. Check the sheet link in Settings.';
      throw new ApiError(response.status, message);
    }

    return (await response.json()) as T;
  }

  async getMeta(id: string): Promise<SheetMeta> {
    const fields = 'spreadsheetId,properties.title,sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))';
    const body = await this.call<any>(`${BASE}/${encodeURIComponent(id)}?fields=${encodeURIComponent(fields)}`);
    return toMeta(body);
  }

  async batchGet(id: string, ranges: string[]): Promise<unknown[][][]> {
    if (!ranges.length) return [];
    const query = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
    const body = await this.call<any>(`${BASE}/${encodeURIComponent(id)}/values:batchGet?${query}&${READ_OPTS}`);
    return (body.valueRanges ?? []).map((vr: any) => (vr.values ?? []) as unknown[][]);
  }

  async get(id: string, range: string): Promise<unknown[][]> {
    const body = await this.call<any>(`${BASE}/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}?${READ_OPTS}`);
    return (body.values ?? []) as unknown[][];
  }

  async update(id: string, range: string, values: unknown[][]): Promise<void> {
    await this.call(`${BASE}/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`, {
      method: 'PUT',
      body: JSON.stringify({ range, majorDimension: 'ROWS', values })
    });
  }

  async batchUpdateValues(id: string, data: ValueRange[]): Promise<void> {
    if (!data.length) return;
    await this.call(`${BASE}/${encodeURIComponent(id)}/values:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: data.map((d) => ({ ...d, majorDimension: 'ROWS' })) })
    });
  }

  async append(id: string, range: string, values: unknown[][]): Promise<number> {
    const body = await this.call<any>(
      `${BASE}/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      { method: 'POST', body: JSON.stringify({ majorDimension: 'ROWS', values }) }
    );
    const updated: string = body?.updates?.updatedRange ?? '';
    const m = /![A-Z]+(\d+)/.exec(updated);
    return m ? Number(m[1]) : -1;
  }

  async batchUpdate(id: string, requests: object[]) {
    if (!requests.length) return {};
    return this.call<any>(`${BASE}/${encodeURIComponent(id)}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({ requests })
    });
  }

  async create(title: string, tabs: string[], timeZone: string): Promise<SheetMeta> {
    const body = await this.call<any>(BASE, {
      method: 'POST',
      body: JSON.stringify({
        properties: { title, locale: 'en_US', timeZone },
        sheets: tabs.map((t) => ({ properties: { title: t, gridProperties: { frozenRowCount: 1 } } }))
      })
    });
    return toMeta(body);
  }
}

function toMeta(body: any): SheetMeta {
  return {
    spreadsheetId: body.spreadsheetId,
    title: body.properties?.title ?? '',
    tabs: (body.sheets ?? []).map((s: any) => ({
      sheetId: s.properties.sheetId,
      title: s.properties.title,
      rowCount: s.properties.gridProperties?.rowCount ?? 0,
      columnCount: s.properties.gridProperties?.columnCount ?? 0
    }))
  };
}

/* ------------------------------------------------------------------ */
/* In-memory implementation (demo mode + tests)                        */
/* ------------------------------------------------------------------ */

interface MemTab {
  sheetId: number;
  title: string;
  data: unknown[][];
}

interface MemBook {
  title: string;
  tabs: MemTab[];
}

interface ParsedRange {
  tab: string;
  c1: number;
  r1: number;
  c2: number;
  r2: number;
}

export function parseA1(range: string): ParsedRange {
  const m = /^(?:'((?:[^']|'')+)'|([^!]+))(?:!([A-Z]+)?(\d+)?(?::([A-Z]+)?(\d+)?)?)?$/.exec(range);
  if (!m) throw new Error(`Bad range: ${range}`);
  const tab = m[1] !== undefined ? m[1].replace(/''/g, "'") : m[2];
  const bang = range.lastIndexOf('!');
  if (bang === -1 || (!m[3] && !m[4])) return { tab, c1: 0, r1: 0, c2: 1e6, r2: 1e7 };
  const c1 = m[3] ? colIndex(m[3]) : 0;
  const r1 = m[4] ? Number(m[4]) - 1 : 0;
  if (!range.slice(bang).includes(':')) return { tab, c1, r1, c2: c1, r2: r1 };
  const c2 = m[5] ? colIndex(m[5]) : 1e6;
  const r2 = m[6] ? Number(m[6]) - 1 : 1e7;
  return { tab, c1, r1, c2, r2 };
}

function userEntered(value: unknown): unknown {
  if (typeof value !== 'string') return value ?? '';
  if (value.startsWith("'")) return value.slice(1);
  if (/^-?\d+(\.\d+)?$/.test(value.trim())) return Number(value);
  return value;
}

function trimRows(rows: unknown[][]): unknown[][] {
  const out = rows.map((row) => {
    let end = row.length;
    while (end > 0 && (row[end - 1] === '' || row[end - 1] === undefined || row[end - 1] === null)) end--;
    return row.slice(0, end).map((v) => (v === undefined || v === null ? '' : v));
  });
  let last = out.length;
  while (last > 0 && out[last - 1].length === 0) last--;
  return out.slice(0, last);
}

export class MemorySheets implements SheetsApi {
  readonly kind = 'memory' as const;
  private books = new Map<string, MemBook>();
  private nextSheetId = 1000;
  private nextBook = 1;
  public calls: string[] = [];

  load(id: string, title: string, tabs: Record<string, unknown[][]>) {
    this.books.set(id, {
      title,
      tabs: Object.entries(tabs).map(([t, data]) => ({ sheetId: this.nextSheetId++, title: t, data: data.map((r) => [...r]) }))
    });
  }

  dump(id: string): Record<string, unknown[][]> {
    const book = this.book(id);
    return Object.fromEntries(book.tabs.map((t) => [t.title, trimRows(t.data)]));
  }

  private book(id: string): MemBook {
    const book = this.books.get(id);
    if (!book) throw new ApiError(404, 'Sheet not found. Check the sheet link in Settings.');
    return book;
  }

  private tab(id: string, title: string): MemTab {
    const tab = this.book(id).tabs.find((t) => t.title === title);
    if (!tab) throw new ApiError(400, `Unable to parse range: ${title}`);
    return tab;
  }

  async getMeta(id: string): Promise<SheetMeta> {
    this.calls.push('getMeta');
    const book = this.book(id);
    return {
      spreadsheetId: id,
      title: book.title,
      tabs: book.tabs.map((t) => ({ sheetId: t.sheetId, title: t.title, rowCount: Math.max(1000, t.data.length), columnCount: 26 }))
    };
  }

  async batchGet(id: string, ranges: string[]) {
    this.calls.push('batchGet');
    return Promise.all(ranges.map((r) => this.read(id, r)));
  }

  async get(id: string, range: string) {
    this.calls.push('get');
    return this.read(id, range);
  }

  private read(id: string, range: string): unknown[][] {
    const p = parseA1(range);
    const tab = this.tab(id, p.tab);
    const rows = tab.data.slice(p.r1, Math.min(p.r2 + 1, tab.data.length)).map((row) => row.slice(p.c1, Math.min(p.c2 + 1, 1e6)));
    return trimRows(rows);
  }

  private write(id: string, range: string, values: unknown[][]) {
    const p = parseA1(range);
    const tab = this.tab(id, p.tab);
    values.forEach((row, i) => {
      const r = p.r1 + i;
      while (tab.data.length <= r) tab.data.push([]);
      row.forEach((value, j) => {
        const target = tab.data[r];
        while (target.length <= p.c1 + j) target.push('');
        target[p.c1 + j] = userEntered(value);
      });
    });
  }

  async update(id: string, range: string, values: unknown[][]) {
    this.calls.push('update');
    this.write(id, range, values);
  }

  async batchUpdateValues(id: string, data: ValueRange[]) {
    this.calls.push('batchUpdateValues');
    data.forEach((d) => this.write(id, d.range, d.values));
  }

  async append(id: string, range: string, values: unknown[][]) {
    this.calls.push('append');
    const p = parseA1(range);
    const tab = this.tab(id, p.tab);
    const first = trimRows(tab.data).length + 1;
    this.write(id, `${quoteTab(p.tab)}!A${first}`, values);
    return first;
  }

  async batchUpdate(id: string, requests: object[]) {
    this.calls.push('batchUpdate');
    const book = this.book(id);
    const replies: Array<Record<string, any>> = [];
    for (const request of requests as Array<Record<string, any>>) {
      if (request.addSheet) {
        const title = request.addSheet.properties.title;
        if (book.tabs.some((t) => t.title === title)) throw new ApiError(400, `A sheet with the name "${title}" already exists.`);
        const tab = { sheetId: this.nextSheetId++, title, data: [] };
        book.tabs.push(tab);
        replies.push({ addSheet: { properties: { sheetId: tab.sheetId, title } } });
      } else if (request.deleteDimension) {
        const { sheetId, startIndex, endIndex } = request.deleteDimension.range;
        const tab = book.tabs.find((t) => t.sheetId === sheetId);
        if (!tab) throw new ApiError(400, 'No sheet with that id');
        tab.data.splice(startIndex, endIndex - startIndex);
        replies.push({});
      } else {
        replies.push({});
      }
    }
    return { replies };
  }

  async create(title: string, tabs: string[], _timeZone: string): Promise<SheetMeta> {
    this.calls.push('create');
    const id = `memory-sheet-${this.nextBook++}-xxxxxxxxxxxxxxxxxxxxxxxx`;
    this.load(id, title, Object.fromEntries(tabs.map((t) => [t, []])));
    return this.getMeta(id);
  }
}
