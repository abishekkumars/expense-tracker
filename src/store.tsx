import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { canRenewSilently, completeSignIn, getToken, signIn, signOut, tokenMsLeft } from './lib/auth';
import { loadCache, saveCache } from './lib/cache';
import { setTimeZone } from './lib/dates';
import { createDemoSheets, DEMO_SHEET_ID } from './lib/demo';
import { setCurrency } from './lib/format';
import { SheetRepo, type Snapshot } from './lib/repo';
import { ACCENTS, effectiveClientId, loadSettings, saveSettings, sheetIdOf, type Settings } from './lib/settings';
import { AuthError, ConflictError, GoogleSheets, MemorySheets, type SheetsApi } from './lib/sheets';

export interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'error' | 'info';
  undo?: () => Promise<void> | void;
}

interface Store {
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => void;
  snapshot: Snapshot | null;
  loading: boolean;
  error: string | null;
  needsSignIn: boolean;
  signedIn: boolean;
  online: boolean;
  repo: SheetRepo | null;
  api: SheetsApi | null;
  spreadsheetId: string | null;
  reload: () => Promise<void>;
  /** Runs a write; shows a toast; reloads afterwards (also after a conflict). */
  run: (label: string, fn: (repo: SheetRepo, snap: Snapshot) => Promise<any>, opts?: { success?: string | ((result: any) => string); undo?: (result: any) => () => Promise<void>; after?: (result: any) => void }) => Promise<boolean>;
  toasts: Toast[];
  toast: (text: string, tone?: Toast['tone'], undo?: Toast['undo']) => void;
  dismiss: (id: number) => void;
  startSignIn: () => void;
  doSignOut: () => void;
  busy: string | null;
}

const Ctx = createContext<Store | null>(null);

let demoApi: MemorySheets | null = null;
function getDemoApi() {
  if (!demoApi) demoApi = createDemoSheets();
  return demoApi;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [tokenTick, setTokenTick] = useState(0);
  const toastId = useRef(1);

  setTimeZone(settings.timeZone);
  setCurrency(settings.currency);
  useTheme(settings.theme, settings.accent);

  const toast = useCallback((text: string, tone: Toast['tone'] = 'ok', undo?: Toast['undo']) => {
    const id = toastId.current++;
    setToasts((list) => [...list.slice(-2), { id, text, tone, undo }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), undo ? 10000 : tone === 'error' ? 8000 : 4000);
  }, []);

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  // Finish a Google sign-in redirect, once, at startup.
  useEffect(() => {
    const result = completeSignIn();
    if (result && 'error' in result) {
      if (result.silent) setNeedsSignIn(true);
      toast(result.error, result.silent ? 'info' : 'error');
    }
    if (result && 'ok' in result) {
      if (!result.silent) toast('Signed in with Google');
      setTokenTick((n) => n + 1);
    }
  }, [toast]);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  const spreadsheetId = settings.demo ? DEMO_SHEET_ID : sheetIdOf(settings);
  const signedIn = settings.demo || !!getToken();

  const api = useMemo<SheetsApi | null>(() => {
    if (settings.demo) return getDemoApi();
    return new GoogleSheets(() => getToken());
    // tokenTick: rebuild after sign-in
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.demo, tokenTick]);

  const repo = useMemo(() => (api && spreadsheetId ? new SheetRepo(api, spreadsheetId) : null), [api, spreadsheetId]);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const loadSeq = useRef(0);
  const reload = useCallback(async () => {
    if (!repo || !spreadsheetId) {
      setSnapshot(null);
      return;
    }
    const seq = ++loadSeq.current;
    setLoading(true);
    setError(null);
    try {
      const snap = await repo.load();
      if (seq !== loadSeq.current) return;
      setSnapshot(snap);
      setNeedsSignIn(false);
      if (!settings.demo) saveCache(snap);
    } catch (e) {
      if (seq !== loadSeq.current) return;
      if (e instanceof AuthError) setNeedsSignIn(true);
      else setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [repo, spreadsheetId, settings.demo]);

  /**
   * Google access lasts an hour. Renew it without asking (a quick redirect that comes straight back)
   * when the app opens, comes to the foreground or is about to run out. Never while a form is open.
   */
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const renewSilently = useCallback((): boolean => {
    if (settings.demo || !sheetIdOf(settings)) return false;
    const clientId = effectiveClientId(settings);
    if (!clientId || !canRenewSilently() || !navigator.onLine) return false;
    if (busyRef.current || document.body.classList.contains('modal-open')) return false;
    signIn(clientId, { silent: true });
    return true;
  }, [settings]);

  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'visible' && getToken() && tokenMsLeft() < 4 * 60_000) renewSilently();
    };
    const timer = window.setInterval(check, 30_000);
    return () => window.clearInterval(timer);
  }, [renewSilently]);

  // Show the cached copy immediately, then refresh from the sheet.
  useEffect(() => {
    if (!spreadsheetId) {
      setSnapshot(null);
      return;
    }
    if (!settings.demo) {
      const cached = loadCache(spreadsheetId);
      setSnapshot(cached);
      if (!getToken()) {
        if (!renewSilently()) setNeedsSignIn(true);
        return;
      }
    }
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spreadsheetId, settings.demo, reload]);

  // Refresh when the app comes back to the foreground (e.g. after paying with UPI).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || busy) return;
      if (!settings.demo && tokenMsLeft() < 5 * 60_000 && renewSilently()) return;
      if (signedIn) void reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reload, signedIn, busy, settings.demo, renewSilently]);

  const run = useCallback<Store['run']>(
    async (label, fn, opts = {}) => {
      if (!repo) {
        toast('Connect a sheet in Settings first.', 'error');
        return false;
      }
      if (!settings.demo && !online) {
        toast('You are offline. Changes need a connection.', 'error');
        return false;
      }
      setBusy(label);
      try {
        // Always act on the freshest data.
        const fresh = await repo.load();
        const result = await fn(repo, fresh);
        const message = typeof opts.success === 'function' ? opts.success(result) : opts.success;
        opts.after?.(result);
        toast(message ?? 'Saved', 'ok', opts.undo ? async () => {
          setBusy('Undoing');
          try {
            await opts.undo!(result)();
            toast('Undone', 'info');
          } catch (e) {
            toast(e instanceof Error ? e.message : String(e), 'error');
          } finally {
            setBusy(null);
            await reload();
          }
        } : undefined);
        return true;
      } catch (e) {
        if (e instanceof AuthError) {
          setNeedsSignIn(true);
          toast(e.message, 'error');
        } else if (e instanceof ConflictError) {
          toast(e.message, 'info');
        } else {
          toast(e instanceof Error ? e.message : String(e), 'error');
        }
        return false;
      } finally {
        setBusy(null);
        await reload();
      }
    },
    [repo, settings.demo, online, toast, reload]
  );

  const startSignIn = useCallback(() => {
    const clientId = effectiveClientId(settings);
    if (!clientId) {
      toast('Add your Google OAuth client ID in Settings › Advanced first.', 'error');
      location.hash = '#/settings';
      return;
    }
    signIn(clientId);
  }, [settings, toast]);

  const doSignOut = useCallback(() => {
    signOut();
    setTokenTick((n) => n + 1);
    setNeedsSignIn(true);
    toast('Signed out', 'info');
  }, [toast]);

  const value: Store = {
    settings,
    updateSettings,
    snapshot,
    loading,
    error,
    needsSignIn: !settings.demo && needsSignIn,
    signedIn,
    online,
    repo,
    api,
    spreadsheetId,
    reload,
    run,
    toasts,
    toast,
    dismiss,
    startSignIn,
    doSignOut,
    busy
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const store = useContext(Ctx);
  if (!store) throw new Error('useStore outside StoreProvider');
  return store;
}

/* ------------------------------------------------------------------ */
/* Tiny hash router: #/, #/transactions, #/insights, #/review, #/settings */
/* ------------------------------------------------------------------ */

export type Route = 'home' | 'transactions' | 'insights' | 'review' | 'memory' | 'settings';

function routeFromHash(): Route {
  const h = location.hash.replace(/^#\/?/, '').split('?')[0];
  return (['transactions', 'insights', 'review', 'memory', 'settings'] as Route[]).includes(h as Route) ? (h as Route) : 'home';
}

export function useRoute(): [Route, (r: Route) => void] {
  const [route, setRoute] = useState<Route>(routeFromHash);
  useEffect(() => {
    const on = () => {
      setRoute(routeFromHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = useCallback((r: Route) => {
    location.hash = r === 'home' ? '#/' : `#/${r}`;
    window.scrollTo({ top: 0 });
  }, []);
  return [route, go];
}

/* ------------------------------------------------------------------ */
/* Theme: dark / light / system + accent colour                        */
/* ------------------------------------------------------------------ */

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0x7c6cff;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function useTheme(theme: Settings['theme'], accent: string) {
  const [systemDark, setSystemDark] = useState(() => typeof window === 'undefined' || window.matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => setSystemDark(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  const resolved = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolved;
    const pick = ACCENTS.find((a) => a.color.toLowerCase() === accent.toLowerCase());
    const [r, g, b] = hexToRgb(accent);
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--accent-rgb', `${r}, ${g}, ${b}`);
    root.style.setProperty('--accent-2', pick?.second ?? accent);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'dark' ? '#0b1020' : '#f3f5fb');
    // Charts read colours from CSS; tell them to redraw.
    window.dispatchEvent(new Event('et-theme'));
  }, [resolved, accent]);
}
