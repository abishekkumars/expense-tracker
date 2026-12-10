import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { redirectUri, tokenExpiresAt } from '../lib/auth';
import { clearCache } from '../lib/cache';
import { plural } from '../lib/format';
import { createTemplateSpreadsheet } from '../lib/repo';
import { ACCOUNT_HEADERS, CATEGORY_HEADERS, TAB } from '../lib/schema';
import { ACCENTS, effectiveClientId, ENV_CLIENT_ID, sheetUrlFor, type Theme } from '../lib/settings';
import { bridgeReady, pingBridge } from '../lib/bridge';
import { spreadsheetIdFromUrl } from '../lib/sheets';
import { fetchEzbookkeepingLists } from '../lib/supabase';
import { useStore } from '../store';

export function Settings() {
  const store = useStore();
  const { settings, updateSettings, snapshot, signedIn, needsSignIn, startSignIn, doSignOut, run, busy, api, toast, spreadsheetId, reload, loading, error } = store;
  const [link, setLink] = useState(settings.sheetUrl);
  const [report, setReport] = useState<string[] | null>(null);
  const [newTitle, setNewTitle] = useState('Expense Tracker');
  const [adv, setAdv] = useState(false);
  const [supa, setSupa] = useState({ url: settings.supabaseUrl, key: settings.supabaseKey, email: settings.ezEmail });
  const [bridge, setBridge] = useState({ url: settings.bridgeUrl, secret: settings.bridgeSecret });
  const [bridgeStatus, setBridgeStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);

  const testBridge = async () => {
    updateSettings({ bridgeUrl: bridge.url.trim(), bridgeSecret: bridge.secret.trim() });
    setTesting(true);
    try {
      setBridgeStatus({ ok: true, text: await pingBridge(bridge) });
    } catch (e) {
      setBridgeStatus({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setTesting(false);
    }
  };

  useEffect(() => setLink(settings.sheetUrl), [settings.sheetUrl]);

  const linkId = spreadsheetIdFromUrl(link);
  const linkChanged = link.trim() !== settings.sheetUrl;
  const clientId = effectiveClientId(settings);
  const expires = tokenExpiresAt();

  const connect = () => {
    if (!linkId) {
      toast('That doesn’t look like a Google Sheets link.', 'error');
      return;
    }
    updateSettings({ sheetUrl: link.trim(), demo: false });
    setReport(null);
  };

  const setup = async () => {
    let lines: string[] = [];
    const ok = await run('Setting up sheet', async (repo) => {
      lines = await repo.setupSheet();
    }, { success: 'Sheet is ready' });
    if (ok) setReport(lines);
  };

  const createNew = async () => {
    if (!api || settings.demo) {
      toast('Turn off demo mode and sign in with Google first.', 'error');
      return;
    }
    if (!signedIn) {
      startSignIn();
      return;
    }
    try {
      store.toast('Creating your sheet…', 'info');
      const meta = await createTemplateSpreadsheet(api, newTitle.trim() || 'Expense Tracker', settings.timeZone);
      updateSettings({ sheetUrl: sheetUrlFor(meta.spreadsheetId), demo: false });
      setReport([`Created “${meta.title}” with tabs: ${meta.tabs.map((t) => t.title).join(', ')}`]);
      toast('New sheet created and connected');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  const syncSupabase = async () => {
    updateSettings({ supabaseUrl: supa.url.trim(), supabaseKey: supa.key.trim(), ezEmail: supa.email.trim() });
    let summary = '';
    await run('Syncing from Supabase', async (repo) => {
      const lists = await fetchEzbookkeepingLists({ url: supa.url, key: supa.key, email: supa.email });
      await repo.replaceTab(TAB.categories, CATEGORY_HEADERS, lists.categories);
      await repo.replaceTab(TAB.accounts, ACCOUNT_HEADERS, lists.accounts);
      summary = `${plural(lists.categories.length, 'category row')}, ${plural(lists.accounts.length, 'account')}`;
    }, { success: 'Categories and accounts synced from ezBookkeeping' });
    if (summary) setReport([`Supabase sync: ${summary}`]);
  };

  return (
    <div className="page settings">
      <header className="page-head">
        <div>
          <p className="eyebrow">Settings</p>
          <h1>Your sheet</h1>
        </div>
      </header>

      <section className="card glass">
        <div className="card-head">
          <h2>
            <Icon name="sheet" size={18} /> Google Sheet
          </h2>
          {snapshot && !settings.demo && (
            <a className="link" href={sheetUrlFor(snapshot.spreadsheetId)} target="_blank" rel="noreferrer">
              Open in Sheets
            </a>
          )}
        </div>

        <label className="field">
          <span>Sheet link</span>
          <div className="input-row">
            <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" spellCheck={false} autoComplete="off" />
            <button className="btn primary" onClick={connect} disabled={!linkId || (!linkChanged && !settings.demo)} type="button">
              <Icon name="link" size={16} /> {settings.sheetUrl && !linkChanged && !settings.demo ? 'Connected' : 'Connect'}
            </button>
          </div>
        </label>
        {link && !linkId && <p className="hint warn">Paste the full link from the browser’s address bar.</p>}

        {settings.demo ? (
          <p className="status-line">
            <span className="badge pending">Demo</span> Showing sample data. Nothing is saved to Google.
          </p>
        ) : !spreadsheetId ? (
          <p className="status-line muted">No sheet connected yet. Paste your sheet’s link, or create a new one below.</p>
        ) : needsSignIn ? (
          <p className="status-line">
            <span className="badge ignored">Signed out</span> Sign in with Google to read the sheet.
          </p>
        ) : error ? (
          <p className="status-line">
            <span className="badge ignored">Error</span> {error}
          </p>
        ) : snapshot ? (
          <p className="status-line">
            <span className="badge saved">Connected</span> “{snapshot.title}” · {plural(snapshot.months.length, 'month tab')} · {plural(snapshot.txs.length, 'transaction')}
            {loading ? ' · refreshing…' : ''}
          </p>
        ) : (
          <p className="status-line muted">Loading…</p>
        )}

        {snapshot && !settings.demo && (snapshot.missingTabs.length > 0 || snapshot.monthsMissingColumns.length > 0) && (
          <div className="notice">
            <strong>This sheet needs a quick setup.</strong>
            <ul>
              {snapshot.missingTabs.length > 0 && <li>Missing tabs: {snapshot.missingTabs.join(', ')}</li>}
              {snapshot.monthsMissingColumns.length > 0 && <li>Month tabs without the ID / Source / Updated At columns: {snapshot.monthsMissingColumns.join(', ')}</li>}
            </ul>
          </div>
        )}

        <div className="btn-row">
          {!settings.demo &&
            (signedIn && !needsSignIn ? (
              <button className="btn ghost" onClick={doSignOut} type="button">
                <Icon name="logout" size={16} /> Sign out
              </button>
            ) : (
              <button className="btn primary" onClick={startSignIn} type="button">
                Sign in with Google
              </button>
            ))}
          <button className="btn ghost" onClick={() => reload()} disabled={!spreadsheetId || loading} type="button">
            <Icon name="refresh" size={16} /> Reload
          </button>
          <button className="btn ghost" onClick={setup} disabled={!spreadsheetId || !!busy || (!signedIn && !settings.demo)} type="button" title="Adds missing tabs and columns. Never changes or removes your rows.">
            <Icon name="sparkle" size={16} /> Set up / repair this sheet
          </button>
        </div>
        <p className="muted small">
          “Set up” adds whatever is missing: the Review, Rules, Categories, Accounts, Filters and Deleted tabs, this month’s tab, and the ID / Source / Updated At / Tags columns. It never edits or removes your existing rows.
        </p>
        {!signedIn || settings.demo ? null : expires ? <p className="muted small">Google gives access an hour at a time. The app renews it by itself in the background, so you only sign in again if you sign out of Google or remove access.</p> : null}

        {report && (
          <div className="report">
            {report.map((line) => (
              <p key={line}>
                <Icon name="check" size={14} /> {line}
              </p>
            ))}
          </div>
        )}
      </section>

      <section className="card glass">
        <div className="card-head">
          <h2>
            <Icon name="plus" size={18} /> New sheet from template
          </h2>
        </div>
        <p className="muted">Don’t have a sheet yet? This creates one in your Google Drive with every tab and column the app and the Apps Script bot use, plus the default categories, and connects it.</p>
        <div className="input-row">
          <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} aria-label="New sheet name" />
          <button className="btn primary" onClick={createNew} disabled={!!busy} type="button">
            Create sheet
          </button>
        </div>
      </section>

      <section className="card glass">
        <div className="card-head">
          <h2>
            <Icon name="tag" size={18} /> Categories and accounts
          </h2>
          <span className="muted small">{snapshot?.hasCategoryTab ? 'from the Categories tab' : 'built-in defaults'}</span>
        </div>
        <p className="muted">
          The pickers read the <b>Categories</b> and <b>Accounts</b> tabs. To copy them from your ezBookkeeping database (the same source the Apps Script AI uses), enter your Supabase details. They are stored only on this device.
        </p>
        <div className="grid2">
          <label className="field">
            <span>Supabase URL</span>
            <input value={supa.url} onChange={(e) => setSupa({ ...supa, url: e.target.value })} placeholder="https://xxxx.supabase.co" spellCheck={false} autoComplete="off" />
          </label>
          <label className="field">
            <span>ezBookkeeping email</span>
            <input value={supa.email} onChange={(e) => setSupa({ ...supa, email: e.target.value })} type="email" autoComplete="off" />
          </label>
        </div>
        <label className="field">
          <span>Supabase anon key</span>
          <input value={supa.key} onChange={(e) => setSupa({ ...supa, key: e.target.value })} type="password" autoComplete="off" spellCheck={false} />
        </label>
        <div className="btn-row">
          <button className="btn primary" onClick={syncSupabase} disabled={!supa.url || !supa.key || !supa.email || !!busy || settings.demo} type="button">
            <Icon name="refresh" size={16} /> Sync from Supabase
          </button>
          {(settings.supabaseKey || settings.supabaseUrl) && (
            <button
              className="btn ghost"
              onClick={() => {
                updateSettings({ supabaseUrl: '', supabaseKey: '', ezEmail: '' });
                setSupa({ url: '', key: '', email: '' });
              }}
              type="button"
            >
              Forget Supabase details
            </button>
          )}
        </div>
      </section>

      <section className="card glass">
        <div className="card-head">
          <h2>
            <Icon name="sparkle" size={18} /> Appearance
          </h2>
        </div>
        <div className="field">
          <span>Theme</span>
          <div className="seg" role="radiogroup" aria-label="Theme">
            {(['system', 'light', 'dark'] as Theme[]).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={settings.theme === t} className={`seg-btn ${settings.theme === t ? 'on' : ''}`} onClick={() => updateSettings({ theme: t })}>
                {t === 'system' ? 'System' : t === 'light' ? 'Light' : 'Dark'}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span>Accent colour</span>
          <div className="swatches" role="radiogroup" aria-label="Accent colour">
            {ACCENTS.map((a) => (
              <button
                key={a.color}
                type="button"
                role="radio"
                aria-checked={settings.accent.toLowerCase() === a.color.toLowerCase()}
                aria-label={a.name}
                title={a.name}
                className={`swatch ${settings.accent.toLowerCase() === a.color.toLowerCase() ? 'on' : ''}`}
                style={{ background: `linear-gradient(135deg, ${a.color}, ${a.second})` }}
                onClick={() => updateSettings({ accent: a.color })}
              >
                {settings.accent.toLowerCase() === a.color.toLowerCase() && <Icon name="check" size={16} />}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="card glass">
        <div className="card-head">
          <h2>
            <Icon name="sparkle" size={18} /> AI bridge (Apps Script)
          </h2>
          <span className={`badge ${bridgeReady({ url: settings.bridgeUrl, secret: settings.bridgeSecret }) ? 'saved' : ''}`}>{bridgeReady({ url: settings.bridgeUrl, secret: settings.bridgeSecret }) ? 'Set' : 'Off'}</span>
        </div>
        <p className="muted">
          Lets Review send your comments to the same Gemini / Groq AI your bot uses, and marks Telegram cards as saved when you resolve items here. Add <code>apps-script/AppBridge.gs</code> from the repo to your Apps Script project (steps are at the top of that file), then paste the web app URL and the secret. Both stay on this device.
        </p>
        <label className="field">
          <span>Web app URL</span>
          <input value={bridge.url} onChange={(e) => setBridge({ ...bridge, url: e.target.value })} placeholder="https://script.google.com/macros/s/…/exec" spellCheck={false} autoComplete="off" />
        </label>
        <label className="field">
          <span>Bridge secret (APP_BRIDGE_SECRET)</span>
          <input value={bridge.secret} onChange={(e) => setBridge({ ...bridge, secret: e.target.value })} type="password" spellCheck={false} autoComplete="off" />
        </label>
        <div className="btn-row">
          <button className="btn primary" onClick={testBridge} disabled={!bridge.url || !bridge.secret || testing} type="button">
            {testing ? 'Testing…' : 'Save & test'}
          </button>
          {(settings.bridgeUrl || settings.bridgeSecret) && (
            <button
              className="btn ghost"
              onClick={() => {
                updateSettings({ bridgeUrl: '', bridgeSecret: '' });
                setBridge({ url: '', secret: '' });
                setBridgeStatus(null);
              }}
              type="button"
            >
              Remove
            </button>
          )}
        </div>
        {bridgeStatus && <p className={`hint ${bridgeStatus.ok ? 'ok' : 'warn'}`}>{bridgeStatus.text}</p>}
      </section>

      <section className="card glass">
        <div className="card-head">
          <h2>
            <Icon name="gear" size={18} /> Preferences
          </h2>
        </div>
        <div className="grid2">
          <label className="field">
            <span>Time zone</span>
            <input value={settings.timeZone} onChange={(e) => updateSettings({ timeZone: e.target.value })} list="tz-list" />
            <datalist id="tz-list">
              {['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'UTC'].map((z) => (
                <option key={z} value={z} />
              ))}
            </datalist>
          </label>
          <label className="field">
            <span>Currency</span>
            <input value={settings.currency} onChange={(e) => updateSettings({ currency: e.target.value.toUpperCase().slice(0, 3) })} maxLength={3} />
          </label>
        </div>

        <label className="switch">
          <input type="checkbox" checked={settings.demo} onChange={(e) => updateSettings({ demo: e.target.checked })} />
          <span>Demo mode (sample data, nothing saved)</span>
        </label>

        {snapshot && !settings.demo && snapshot.rowsWithoutId > 0 && (
          <div className="btn-row">
            <button className="btn ghost" disabled={!!busy} onClick={() => run('Adding IDs', (repo, snap) => repo.backfillIds(snap), { success: 'Every row now has an ID' })} type="button">
              Give {plural(snapshot.rowsWithoutId, 'row')} an ID
            </button>
            <span className="muted small">Optional. IDs make edits safer when rows move around.</span>
          </div>
        )}

        <button className="link" onClick={() => setAdv((a) => !a)} type="button">
          {adv ? 'Hide advanced' : 'Advanced'}
        </button>
        {adv && (
          <div className="advanced">
            <label className="field">
              <span>Google OAuth client ID</span>
              <input value={settings.clientId} onChange={(e) => updateSettings({ clientId: e.target.value.trim() })} placeholder={ENV_CLIENT_ID || 'xxxx.apps.googleusercontent.com'} spellCheck={false} />
            </label>
            <p className="muted small">
              {ENV_CLIENT_ID ? 'Leave empty to use the one this site was built with.' : 'This build has no client ID. Create one in Google Cloud (see README).'} Authorised JavaScript origin and redirect URI: <code>{redirectUri()}</code>
            </p>
            {!clientId && <p className="hint warn">Sign-in won’t work until a client ID is set.</p>}
            <button
              className="btn ghost"
              onClick={() => {
                clearCache();
                toast('Offline copy cleared', 'info');
              }}
              type="button"
            >
              Clear offline copy
            </button>
          </div>
        )}
      </section>

      <section className="card glass">
        <div className="card-head">
          <h2>
            <Icon name="download" size={18} /> Install on iPhone
          </h2>
        </div>
        <ol className="steps">
          <li>Open this page in Safari.</li>
          <li>
            Tap <b>Share</b>, then <b>Add to Home Screen</b>.
          </li>
          <li>Open “Expenses” from the home screen. It runs full screen and keeps the last data for offline viewing.</li>
        </ol>
      </section>
    </div>
  );
}
