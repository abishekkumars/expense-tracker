import type { Snapshot } from './repo';

/** Last loaded snapshot per spreadsheet, so the app opens instantly and works offline (read-only). */

const PREFIX = 'et.cache.v1.';

export function loadCache(spreadsheetId: string): Snapshot | null {
  try {
    const raw = localStorage.getItem(PREFIX + spreadsheetId);
    return raw ? (JSON.parse(raw) as Snapshot) : null;
  } catch {
    return null;
  }
}

export function saveCache(snapshot: Snapshot) {
  try {
    localStorage.setItem(PREFIX + snapshot.spreadsheetId, JSON.stringify(snapshot));
  } catch {
    // Storage full or blocked: the app still works, it just won't open offline.
  }
}

export function clearCache() {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(PREFIX))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}
