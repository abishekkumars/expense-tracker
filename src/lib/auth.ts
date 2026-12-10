/**
 * Google OAuth 2.0 for client-side web apps, using a full-page redirect (response_type=token).
 *
 * A redirect (not Google's pop-up) is used on purpose: pop-ups are unreliable when the app runs
 * from the iPhone home screen. The access token lives only in this browser, for about an hour.
 */

export const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

const TOKEN_KEY = 'et.token.v1';
const STATE_KEY = 'et.oauth.state';
const RETURN_KEY = 'et.oauth.return';

interface StoredToken {
  token: string;
  expiresAt: number;
}

function read(): StoredToken | null {
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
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

export function signOut() {
  const stored = read();
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
  if (stored) {
    // Revoke so the token can't be reused even if it was copied.
    fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(stored.token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    }).catch(() => undefined);
  }
}

export function redirectUri(): string {
  return `${location.origin}${location.pathname}`;
}

/** Leaves the app for Google's sign-in page; comes back to the same screen. */
export function signIn(clientId: string, opts: { consent?: boolean } = {}) {
  const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    localStorage.setItem(STATE_KEY, state);
    localStorage.setItem(RETURN_KEY, location.hash.startsWith('#/') ? location.hash : '#/');
  } catch {
    /* ignore */
  }
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: SCOPE,
    include_granted_scopes: 'true',
    state
  });
  if (opts.consent) params.set('prompt', 'consent');
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
}

/**
 * Call once at startup. If the URL carries an OAuth response, stores the token, restores the screen
 * the user was on and returns { ok } or { error }. Otherwise returns null.
 */
export function completeSignIn(): { ok: true } | { error: string } | null {
  const hash = location.hash.startsWith('#') ? location.hash.slice(1) : '';
  if (!/(^|&)(access_token|error)=/.test(hash)) return null;

  const params = new URLSearchParams(hash);
  let expected: string | null = null;
  let back = '#/';
  try {
    expected = localStorage.getItem(STATE_KEY);
    back = localStorage.getItem(RETURN_KEY) || '#/';
    localStorage.removeItem(STATE_KEY);
    localStorage.removeItem(RETURN_KEY);
  } catch {
    /* ignore */
  }

  history.replaceState(null, '', `${location.pathname}${location.search}${back}`);

  if (params.get('error')) return { error: `Google sign-in failed: ${params.get('error')}` };
  if (!expected || params.get('state') !== expected) return { error: 'Sign-in response did not match this app. Try again.' };
  if (!(params.get('scope') ?? '').includes('spreadsheets')) return { error: 'Google sign-in did not grant Sheets access. Tick the Sheets permission and try again.' };

  const token = params.get('access_token');
  const expiresIn = Number(params.get('expires_in') ?? '3600');
  if (!token) return { error: 'Google sign-in returned no token.' };

  try {
    localStorage.setItem(TOKEN_KEY, JSON.stringify({ token, expiresAt: Date.now() + expiresIn * 1000 } satisfies StoredToken));
  } catch {
    return { error: 'This browser blocks storage, so sign-in cannot be kept.' };
  }
  return { ok: true };
}
