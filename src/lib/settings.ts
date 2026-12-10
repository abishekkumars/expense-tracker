import { spreadsheetIdFromUrl } from './sheets';

export interface Settings {
  sheetUrl: string;
  clientId: string;
  timeZone: string;
  currency: string;
  supabaseUrl: string;
  supabaseKey: string;
  ezEmail: string;
  demo: boolean;
  /** Apps Script web app (AI + Telegram cards) */
  bridgeUrl: string;
  bridgeSecret: string;
  theme: Theme;
  accent: string;
}

export type Theme = 'system' | 'dark' | 'light';

export const ACCENTS: Array<{ name: string; color: string; second: string }> = [
  { name: 'Violet', color: '#7c6cff', second: '#22b8cf' },
  { name: 'Blue', color: '#3b82f6', second: '#06b6d4' },
  { name: 'Teal', color: '#14b8a6', second: '#3b82f6' },
  { name: 'Green', color: '#22c55e', second: '#14b8a6' },
  { name: 'Orange', color: '#f97316', second: '#eab308' },
  { name: 'Pink', color: '#ec4899', second: '#8b5cf6' },
  { name: 'Red', color: '#ef4444', second: '#f97316' }
];

const KEY = 'et.settings.v1';

export const ENV_CLIENT_ID: string = (import.meta.env?.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? '';

export function defaultSettings(): Settings {
  return {
    sheetUrl: '',
    clientId: '',
    timeZone: 'Asia/Kolkata',
    currency: 'INR',
    supabaseUrl: '',
    supabaseKey: '',
    ezEmail: '',
    demo: false,
    bridgeUrl: '',
    bridgeSecret: '',
    theme: 'dark',
    accent: '#7c6cff'
  };
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...defaultSettings(), ...JSON.parse(raw) };
  } catch {
    /* storage unavailable */
  }
  return defaultSettings();
}

export function saveSettings(settings: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* storage unavailable */
  }
}

export function effectiveClientId(settings: Settings): string {
  return settings.clientId.trim() || ENV_CLIENT_ID;
}

export function sheetIdOf(settings: Settings): string | null {
  return settings.sheetUrl ? spreadsheetIdFromUrl(settings.sheetUrl) : null;
}

export function sheetUrlFor(id: string): string {
  return `https://docs.google.com/spreadsheets/d/${id}/edit`;
}
