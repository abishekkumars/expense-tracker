/**
 * Google OAuth 2.0 for client-side web apps, using a full-page redirect (response_type=token).
 *
 * A redirect (not Google's pop-up) is used on purpose: pop-ups are unreliable when the app runs
 * from the iPhone home screen. Google gives browser apps an access token that lasts about an hour
 * and no refresh token, so the app renews it silently: a redirect with prompt=none (and the
 * account as login_hint) comes straight back with a new token while the Google session is alive,
 * without showing any screen.
 */

export const SCOPE = 'https://www.googleapis.com/auth/spreadsheets email';

const TOKEN_KEY = 'et.token.v1';
const STATE_KEY = 'et.oauth.state';
const RETURN_KEY = 'et.oauth.return';
const SILENT_KEY = 'et.oauth.silent';
const EMAIL_KEY = 'et.google.email';
const ATTEMPT_KEY = 'et.oauth.silentAt';
const BLOCKED_KEY = 'et.oauth.silentBlocked';
const SIGNED_KEY = 'et.oauth.signedIn';

interface StoredToken {
  token: string;
  expiresAt: number;
}

const ls = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* ignore */
    }
  },
  del: (k: string) => {
    try {
      localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  }
};

function read(): StoredToken | null {
  try {
    const raw = ls.get(TOKEN_KEY);
    return raw ? (JSON.parse(raw) as StoredToken) : null;
  } catch {
    return null;
  }
}

/** A token that still has at least a minute left, or null. */
export function getToken(): string | null {
  const stored = read();
  if (!stored || stored.expiresAt - Date.now() < 60_000) return null;
  return stored.token;
}

export function tokenExpiresAt(): number | null {
  return read()?.expiresAt ?? null;
}

/** Milliseconds of access left (0 when there is no usable token). */
export function tokenMsLeft(): number {
  const stored = read();
  return stored ? Math.max(0, stored.expiresAt - Date.now()) : 0;
}

export function googleEmail(): string | null {
  return ls.get(EMAIL_KEY);
}

export function signOut() {
  const stored = read();
  [TOKEN_KEY, EMAIL_KEY, SIGNED_KEY, ATTEMPT_KEY].forEach(ls.del);
  if (stored) {
    // Revoke so the token can't be reused even if it was copied.
    fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `token=${encodeURIComponent(stored.token)}`
    }).catch(() => undefined);
  }
}

export function redirectUri(): string {
  return `${location.origin}${location.pathname}`;
}

/**
 * Whether a silent renewal is worth trying now: the user signed in before (and didn't sign out),
 * the last silent try didn't need them, and we haven't just tried (prevents redirect loops).
 */
export function canRenewSilently(): boolean {
  const signedBefore = ls.get(SIGNED_KEY) === '1' || read() !== null;
  if (!signedBefore || ls.get(BLOCKED_KEY) === '1') return false;
  const last = Number(ls.get(ATTEMPT_KEY) ?? 0);
  return Date.now() - last > 2 * 60_000;
}

/** Leaves the app for Google's sign-in page; comes back to the same screen. */
export function signIn(clientId: string, opts: { consent?: boolean; silent?: boolean } = {}) {
  const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  ls.set(STATE_KEY, state);
  ls.set(RETURN_KEY, location.hash.startsWith('#/') ? location.hash : '#/');
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: SCOPE,
    include_granted_scopes: 'true',
    state
  });
  const email = googleEmail();
  if (email) params.set('login_hint', email);
  if (opts.silent) {
    params.set('prompt', 'none');
    ls.set(SILENT_KEY, '1');
    ls.set(ATTEMPT_KEY, String(Date.now()));
  } else {
    ls.del(SILENT_KEY);
    if (opts.consent) params.set('prompt', 'consent');
  }
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
}

/** Remembers which Google account is signed in, so silent renewals pick the same one. */
async function rememberEmail(token: string) {
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return;
    const info = (await res.json()) as { email?: string };
    if (info.email) ls.set(EMAIL_KEY, info.email);
  } catch {
    /* ignore */
  }
}

export type SignInResult = { ok: true; silent: boolean } | { error: string; silent: boolean };

/**
 * Call once at startup. If the URL carries an OAuth response, stores the token, restores the screen
 * the user was on and returns the result. Otherwise returns null.
 */
export function completeSignIn(): SignInResult | null {
  const hash = location.hash.startsWith('#') ? location.hash.slice(1) : '';
  if (!/(^|&)(access_token|error)=/.test(hash)) return null;

  const params = new URLSearchParams(hash);
  const expected = ls.get(STATE_KEY);
  const back = ls.get(RETURN_KEY) || '#/';
  const silent = ls.get(SILENT_KEY) === '1';
  [STATE_KEY, RETURN_KEY, SILENT_KEY].forEach(ls.del);

  history.replaceState(null, '', `${location.pathname}${location.search}${back}`);

  const error = params.get('error');
  if (error) {
    // interaction_required, login_required, consent_required…: the user has to sign in once by hand.
    if (silent) ls.set(BLOCKED_KEY, '1');
    return { error: silent ? 'Google needs you to sign in again.' : `Google sign-in failed: ${error}`, silent };
  }
  if (!expected || params.get('state') !== expected) return { error: 'Sign-in response did not match this app. Try again.', silent };
  if (!(params.get('scope') ?? '').includes('spreadsheets')) return { error: 'Google sign-in did not grant Sheets access. Tick the Sheets permission and try again.', silent };

  const token = params.get('access_token');
  const expiresIn = Number(params.get('expires_in') ?? '3600');
  if (!token) return { error: 'Google sign-in returned no token.', silent };

  try {
    localStorage.setItem(TOKEN_KEY, JSON.stringify({ token, expiresAt: Date.now() + expiresIn * 1000 } satisfies StoredToken));
  } catch {
    return { error: 'This browser blocks storage, so sign-in cannot be kept.', silent };
  }
  ls.set(SIGNED_KEY, '1');
  ls.del(BLOCKED_KEY);
  void rememberEmail(token);
  return { ok: true, silent };
}
