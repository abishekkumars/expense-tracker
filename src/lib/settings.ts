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
}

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
    demo: false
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
