/**
 * All times are wall-clock times in the user's timezone (Asia/Kolkata by default), kept as
 * "YYYY-MM-DD HH:mm:ss" strings. They sort correctly as text and never shift between UTC and local.
 */

export interface WallTime {
  y: number;
  m: number;
  d: number;
  h: number;
  mi: number;
  s: number;
}

const MON: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function formatWall(t: WallTime): string {
  return `${pad(t.y, 4)}-${pad(t.m)}-${pad(t.d)} ${pad(t.h)}:${pad(t.mi)}:${pad(t.s)}`;
}

function valid(t: WallTime): WallTime | null {
  const check = new Date(Date.UTC(t.y, t.m - 1, t.d, t.h, t.mi, t.s));
  if (
    check.getUTCFullYear() !== t.y ||
    check.getUTCMonth() !== t.m - 1 ||
    check.getUTCDate() !== t.d ||
    t.h > 23 ||
    t.mi > 59 ||
    t.s > 59
  ) {
    return null;
  }
  return t;
}

/** Google Sheets serial number (days since 1899-12-30) -> wall time. */
export function fromSerial(serial: number): WallTime | null {
  if (!isFinite(serial) || serial <= 0) return null;
  const ms = Math.round((serial - 25569) * 86400000);
  const d = new Date(ms);
  return valid({
    y: d.getUTCFullYear(),
    m: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    h: d.getUTCHours(),
    mi: d.getUTCMinutes(),
    s: d.getUTCSeconds()
  });
}

/**
 * Parses every date shape seen in the sheet:
 *   "2026-12-01 0:00:00"      (Sheets' display of a date cell, hours not padded)
 *   "2026-10-07 19:33:25"     (text written by the bot)
 *   "10/7/2026 19:33:33"      (US locale date cell, e.g. Review "Created At")
 *   "7 oct 2026 09:54"        (natural dates from Telegram messages)
 *   45999.5                   (serial numbers)
 */
export function parseWall(value: unknown): WallTime | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return fromSerial(value);

  const text = String(value).trim().replace(/^'/, '');
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(text);
  if (m) {
    return valid({ y: +m[1], m: +m[2], d: +m[3], h: +(m[4] ?? 0), mi: +(m[5] ?? 0), s: +(m[6] ?? 0) });
  }

  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(text);
  if (m) {
    return valid({ y: +m[3], m: +m[1], d: +m[2], h: +(m[4] ?? 0), mi: +(m[5] ?? 0), s: +(m[6] ?? 0) });
  }

  m = /^(\d{1,2})\s+([a-z]{3})[a-z]*\s*(\d{4})?(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/i.exec(text);
  if (m && MON[m[2].toLowerCase()]) {
    const year = m[3] ? +m[3] : nowWall().y;
    return valid({ y: year, m: MON[m[2].toLowerCase()], d: +m[1], h: +(m[4] ?? 0), mi: +(m[5] ?? 0), s: +(m[6] ?? 0) });
  }

  if (/^\d+(\.\d+)?$/.test(text)) return fromSerial(Number(text));
  return null;
}

export function toWallString(value: unknown): string | null {
  const t = parseWall(value);
  return t ? formatWall(t) : null;
}

let zone = 'Asia/Kolkata';

export function setTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    zone = tz;
  } catch {
    zone = 'Asia/Kolkata';
  }
}

export function getTimeZone() {
  return zone;
}

/** Current wall-clock time in the configured timezone. */
export function nowWall(): WallTime {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23'
  }).formatToParts(new Date());
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { y: get('year'), m: get('month'), d: get('day'), h: get('hour') % 24, mi: get('minute'), s: get('second') };
}

export function nowString(): string {
  return formatWall(nowWall());
}

/** "+05:30" for the configured timezone right now. */
export function zoneOffset(): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(new Date());
  const name = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT+05:30';
  const m = /GMT([+-]\d{2}):?(\d{2})?/.exec(name);
  return m ? `${m[1]}:${m[2] ?? '00'}` : '+00:00';
}

/** Days since epoch for a "YYYY-MM-DD" prefix: handy for ranges and week maths. */
export function dayNumber(wall: string): number {
  return Math.floor(Date.UTC(+wall.slice(0, 4), +wall.slice(5, 7) - 1, +wall.slice(8, 10)) / 86400000);
}

export function dayString(dayNum: number): string {
  const d = new Date(dayNum * 86400000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function todayString(): string {
  return nowString().slice(0, 10);
}

/** 0 = Monday ... 6 = Sunday */
export function weekday(dayNum: number): number {
  return (new Date(dayNum * 86400000).getUTCDay() + 6) % 7;
}

export function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function hasTime(wall: string): boolean {
  return wall.slice(11) !== '00:00:00';
}
