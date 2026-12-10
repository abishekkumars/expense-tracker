import { useEffect, useRef } from 'react';
import { Icon } from './components/Icon';
import { Dashboard } from './pages/Dashboard';
import { Insights } from './pages/Insights';
import { Memory } from './pages/Memory';
import { Review } from './pages/Review';
import { Settings } from './pages/Settings';
import { Transactions } from './pages/Transactions';
import { useRoute, useStore, type Route } from './store';

const NAV: Array<{ route: Route; label: string; icon: string; desktopOnly?: boolean }> = [
  { route: 'home', label: 'Home', icon: 'home' },
  { route: 'transactions', label: 'Transactions', icon: 'list' },
  { route: 'insights', label: 'Insights', icon: 'chart' },
  { route: 'review', label: 'Review', icon: 'inbox' },
  { route: 'memory', label: 'Memory', icon: 'sparkle', desktopOnly: true },
  { route: 'settings', label: 'Settings', icon: 'gear' }
];

const TABS = NAV.filter((n) => !n.desktopOnly);

/** iOS-style glass bubble that slides (and briefly stretches) to the active tab. */
function TabBubble({ index }: { index: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef(index);
  useEffect(() => {
    const el = ref.current;
    const from = prev.current;
    prev.current = index;
    if (!el || from === index || index < 0 || typeof el.animate !== 'function') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const stretch = 1 + Math.min(Math.abs(index - from), 3) * 0.12;
    el.animate(
      [
        { scale: '1 1' },
        { scale: `${stretch} 0.86`, offset: 0.35 },
        { scale: '0.96 1.06', offset: 0.7 },
        { scale: '1 1' }
      ],
      { duration: 520, easing: 'ease-out' }
    );
  }, [index]);
  if (index < 0) return null;
  return <span ref={ref} className="tab-bubble" style={{ ['--i' as string]: index, ['--n' as string]: TABS.length }} aria-hidden="true" />;
}

function Welcome({ go }: { go: (r: Route) => void }) {
  const { updateSettings } = useStore();
  return (
    <div className="page welcome">
      <div className="card glass welcome-card">
        <div className="logo big">
          <Icon name="chart" size={30} />
        </div>
        <h1>Expense Tracker</h1>
        <p className="muted">Your Google Sheet, as a fast app. No server, nothing to keep awake: it reads and writes the sheet directly from your browser.</p>
        <div className="btn-col">
          <button className="btn primary big" onClick={() => go('settings')} type="button">
            <Icon name="link" size={18} /> Connect my Google Sheet
          </button>
          <button className="btn ghost big" onClick={() => updateSettings({ demo: true })} type="button">
            Try it with sample data
          </button>
        </div>
        <p className="muted small">No sheet yet? Settings can create one from the template.</p>
      </div>
    </div>
  );
}

export function App() {
  const [route, go] = useRoute();
  const { snapshot, settings, spreadsheetId, needsSignIn, startSignIn, loading, reload, busy, toasts, dismiss, online, error } = useStore();
  const pending = snapshot?.review.filter((r) => r.status === 'PENDING').length ?? 0;

  const showWelcome = !spreadsheetId && route !== 'settings';

  let page;
  if (showWelcome) page = <Welcome go={go} />;
  else if (route === 'transactions') page = <Transactions />;
  else if (route === 'insights') page = <Insights />;
  else if (route === 'review') page = <Review />;
  else if (route === 'memory') page = <Memory />;
  else if (route === 'settings') page = <Settings />;
  else page = <Dashboard go={go} />;

  const needsData = !showWelcome && route !== 'settings' && !snapshot;

  return (
    <div className="app">
      <div className="bg" aria-hidden="true">
        <span className="blob b1" />
        <span className="blob b2" />
        <span className="blob b3" />
      </div>

      <aside className="sidebar glass">
        <div className="brand">
          <div className="logo">
            <Icon name="chart" size={20} />
          </div>
          <div>
            <strong>Expense Tracker</strong>
            <span className="muted small">{settings.demo ? 'Demo data' : snapshot?.title ?? 'Google Sheets'}</span>
          </div>
        </div>
        <nav>
          {NAV.map((n) => (
            <button key={n.route} className={`nav-item ${route === n.route ? 'on' : ''}`} onClick={() => go(n.route)} type="button" aria-current={route === n.route ? 'page' : undefined}>
              <Icon name={n.icon} />
              <span>{n.label}</span>
              {n.route === 'review' && pending > 0 && <span className="count">{pending}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          {spreadsheetId && (
            <button className="btn ghost block" onClick={() => reload()} disabled={loading} type="button">
              <Icon name="refresh" size={16} className={loading ? 'spin' : ''} /> {loading ? 'Refreshing…' : 'Refresh'}
            </button>
          )}
          {snapshot && <p className="muted small">Updated {snapshot.loadedAt.slice(11, 16)}</p>}
        </div>
      </aside>

      <header className="topbar glass">
        <div className="brand">
          <div className="logo">
            <Icon name="chart" size={18} />
          </div>
          <strong>{NAV.find((n) => n.route === route)?.label === 'Home' ? 'Expense Tracker' : NAV.find((n) => n.route === route)?.label}</strong>
        </div>
        {spreadsheetId && (
          <button className="icon-btn" onClick={() => reload()} disabled={loading} aria-label="Refresh" type="button">
            <Icon name="refresh" className={loading ? 'spin' : ''} />
          </button>
        )}
      </header>

      <main className="main">
        {!online && (
          <div className="banner">
            <Icon name="cloudOff" size={18} /> Offline. Showing the last copy; changes need a connection.
          </div>
        )}
        {spreadsheetId && needsSignIn && (
          <div className="banner action">
            <span>Sign in with Google to {snapshot ? 'refresh and edit' : 'load'} your sheet.</span>
            <button className="btn primary small" onClick={startSignIn} type="button">
              Sign in
            </button>
          </div>
        )}
        {error && route !== 'settings' && (
          <div className="banner error">
            <span>{error}</span>
            <button className="btn ghost small" onClick={() => go('settings')} type="button">
              Settings
            </button>
          </div>
        )}
        {needsData ? (
          <div className="page">
            {loading ? (
              <div className="skeleton-grid">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="skeleton glass" />
                ))}
              </div>
            ) : (
              <div className="card glass empty-state">
                <Icon name="sheet" size={36} />
                <h2>No data yet</h2>
                <p className="muted">{needsSignIn ? 'Sign in to load your sheet.' : 'Check the sheet link in Settings.'}</p>
              </div>
            )}
          </div>
        ) : (
          page
        )}
      </main>

      <nav className="tabbar glass">
        <TabBubble index={TABS.findIndex((n) => n.route === (route === 'memory' ? 'review' : route))} />
        {TABS.map((n) => (
          <button key={n.route} className={`tab ${route === n.route || (route === 'memory' && n.route === 'review') ? 'on' : ''}`} onClick={() => go(n.route)} type="button" aria-label={n.label}>
            <span className="tab-icon">
              <Icon name={n.icon} size={22} />
              {n.route === 'review' && pending > 0 && <span className="count">{pending}</span>}
            </span>
            <span className="tab-label">{n.label === 'Transactions' ? 'Activity' : n.label}</span>
          </button>
        ))}
      </nav>

      {busy && (
        <div className="busy glass" role="status">
          <span className="spinner" /> {busy}…
        </div>
      )}

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast glass ${t.tone}`}>
            <span>{t.text}</span>
            {t.undo && (
              <button
                className="link"
                onClick={() => {
                  dismiss(t.id);
                  void t.undo!();
                }}
                type="button"
              >
                Undo
              </button>
            )}
            <button className="icon-btn" onClick={() => dismiss(t.id)} aria-label="Dismiss" type="button">
              <Icon name="x" size={16} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
