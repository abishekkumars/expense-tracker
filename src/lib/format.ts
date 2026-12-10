import { hasTime } from './dates';
import { MONTH_NAMES } from './schema';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

let currency = 'INR';
export function setCurrency(code: string) {
  currency = code || 'INR';
}

export function money(n: number, opts: { sign?: boolean; decimals?: boolean } = {}): string {
  const abs = Math.abs(n);
  let text: string;
  try {
    text = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: opts.decimals || abs % 1 ? 2 : 0,
      minimumFractionDigits: 0
    }).format(abs);
  } catch {
    text = `${currency} ${abs.toLocaleString('en-IN')}`;
  }
  if (n < 0) return `−${text}`;
  return opts.sign ? `+${text}` : text;
}

export function compactMoney(n: number): string {
  const abs = Math.abs(n);
  const symbol = currency === 'INR' ? '₹' : '';
  if (abs >= 1e7) return `${symbol}${(n / 1e7).toFixed(1)}Cr`;
  if (abs >= 1e5) return `${symbol}${(n / 1e5).toFixed(1)}L`;
  if (abs >= 1e3) return `${symbol}${(n / 1e3).toFixed(1)}k`;
  return `${symbol}${Math.round(n)}`;
}

/** "Tue, 9 Dec" (year added when it isn't the current one). */
export function dayLabel(wall: string, currentYear?: number): string {
  const d = new Date(Date.UTC(+wall.slice(0, 4), +wall.slice(5, 7) - 1, +wall.slice(8, 10)));
  const year = d.getUTCFullYear();
  return `${WEEKDAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]}${currentYear && currentYear !== year ? ' ' + year : ''}`;
}

export function timeLabel(wall: string): string {
  if (!hasTime(wall)) return '';
  const h = +wall.slice(11, 13);
  const m = wall.slice(14, 16);
  const suffix = h >= 12 ? 'pm' : 'am';
  return `${h % 12 || 12}:${m} ${suffix}`;
}

export function monthLabel(year: number, month: number, short = false): string {
  const full = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return short ? `${MONTH_NAMES[month - 1]} ${String(year).slice(2)}` : `${full[month - 1]} ${year}`;
}

export function dateTimeLabel(wall: string): string {
  return `${dayLabel(wall)}${hasTime(wall) ? ' · ' + timeLabel(wall) : ''}`;
}

export function plural(n: number, word: string, many = `${word}s`) {
  return `${n} ${n === 1 ? word : many}`;
}
