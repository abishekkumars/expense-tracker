import { useEffect, useMemo, useState } from 'react';
import { useEditor } from '../components/Editor';
import { FilterPanel } from '../components/FilterPanel';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { TxList } from '../components/TxList';
import { addMonths, daysInMonth, nowWall } from '../lib/dates';
import { activeCount, applyFilter, emptySpec, isEmptySpec, parseQuery, parseSpec, periodRange, serializeSpec, totals, type FilterSpec } from '../lib/filters';
import { dayLabel, money, monthLabel, plural } from '../lib/format';
import { useSessionState } from '../lib/session';
import { useStore } from '../store';

const SESSION_KEY = 'et.filter.current';

function loadCurrent(): FilterSpec {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? parseSpec(raw) : emptySpec();
  } catch {
    return emptySpec();
  }
}

const PAGE = 120;
const pad = (n: number) => String(n).padStart(2, '0');

/** Month view: the filter's own period is replaced by the chosen month. */
export function monthSpec(spec: FilterSpec, year: number, month: number): FilterSpec {
  return { ...spec, period: 'custom', from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(daysInMonth(year, month))}` };
}

type View = { all: boolean; year: number; month: number };

/** Opens Transactions on the All view (used by Home › Recent › See all). */
export function showAllTransactionsNext() {
  try {
    const now = nowWall();
    sessionStorage.setItem('et.tx.view', JSON.stringify({ all: true, year: now.y, month: now.m }));
    sessionStorage.setItem(SESSION_KEY, serializeSpec(emptySpec()));
  } catch {
    /* ignore */
  }
}

export function Transactions() {
  const { snapshot, run, busy } = useStore();
  const editor = useEditor();
  const now = nowWall();
  const [spec, setSpec] = useState<FilterSpec>(loadCurrent);
  const [view, setView] = useSessionState<View>('et.tx.view', { all: false, year: now.y, month: now.m });
  const [panel, setPanel] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    try {
      sessionStorage.setItem(SESSION_KEY, serializeSpec(spec));
    } catch {
      /* ignore */
    }
    setShown(PAGE);
  }, [spec, view]);

  const txs = snapshot?.txs ?? [];
  const effective = useMemo(() => (view.all ? spec : monthSpec(spec, view.year, view.month)), [spec, view]);
  const result = useMemo(() => applyFilter(txs, effective), [txs, effective]);
  const sum = totals(result);
  const unknown = parseQuery(spec.q).unknown;
  const range = periodRange(spec);
  const filters = snapshot?.filters ?? [];
  const activeSaved = filters.find((f) => serializeSpec({ ...emptySpec(), ...parseSpec(f.spec) }) === serializeSpec(spec));
  const count = activeCount(view.all ? spec : { ...spec, period: 'all' });
  const isNow = view.year === now.y && view.month === now.m;

  const set = (patch: Partial<FilterSpec>) => setSpec((s) => ({ ...s, ...patch }));
  const step = (delta: number) => {
    const next = addMonths(view.year, view.month, delta);
    setView({ all: false, year: next.year, month: next.month });
  };
  const applySaved = (text: string) => {
    const next = parseSpec(text);
    setSpec(next);
    // A saved filter with its own period ("Last 90 days") needs the All view to show it.
    if (next.period !== 'all') setView((v) => ({ ...v, all: true }));
  };

  const saveFilter = async () => {
    const name = saveName.trim();
    if (!name) return;
    const ok = await run('Saving filter', (repo) => repo.saveFilter(name, serializeSpec(spec)), { success: `Saved filter “${name}”` });
    if (ok) {
      setSaveOpen(false);
      setSaveName('');
    }
  };

  const title = activeSaved ? activeSaved.name : count > 0 || spec.q.trim() ? 'Filtered' : view.all ? 'All transactions' : monthLabel(view.year, view.month);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Transactions</p>
          <h1>{title}</h1>
        </div>
        <button className="btn primary hide-mobile" onClick={editor.add} type="button">
          <Icon name="plus" size={18} /> Add
        </button>
      </header>

      <div className="month-bar">
        <div className={`month-nav glass ${view.all ? 'dim' : ''}`}>
          <button className="icon-btn" onClick={() => step(view.all ? 0 : -1)} aria-label="Previous month" type="button">
            <Icon name="left" size={18} />
          </button>
          <button className="month-label" onClick={() => setView({ all: false, year: now.y, month: now.m })} type="button" title="Back to this month">
            <Icon name="calendar" size={16} /> {monthLabel(view.year, view.month)}
          </button>
          <button className="icon-btn" onClick={() => step(view.all ? 0 : 1)} disabled={!view.all && isNow} aria-label="Next month" type="button">
            <Icon name="right" size={18} />
          </button>
        </div>
        <button className={`chip all-chip ${view.all ? 'on' : ''}`} onClick={() => setView((v) => ({ ...v, all: !v.all }))} type="button" aria-pressed={view.all}>
          All
        </button>
      </div>

      <div className="searchbar glass">
        <Icon name="search" size={18} className="muted" />
        <input type="search" value={spec.q} placeholder="Search · cat:food amount>500" onChange={(e) => set({ q: e.target.value })} aria-label="Search transactions" enterKeyHint="search" />
        <button className="icon-btn" onClick={() => setHelpOpen(true)} aria-label="Search help" type="button">
          <Icon name="info" size={18} />
        </button>
        <button className={`btn small ${count ? 'primary' : 'ghost'}`} onClick={() => setPanel((p) => !p)} type="button" aria-expanded={panel}>
          <Icon name="filter" size={16} /> Filters{count ? ` · ${count}` : ''}
        </button>
      </div>
      {unknown.length > 0 && <p className="hint warn">Not understood: {unknown.join(' ')}. They are searched as plain text.</p>}
      {!view.all && spec.q.trim() && (
        <p className="hint">
          Searching {monthLabel(view.year, view.month)} only.{' '}
          <button className="link" onClick={() => setView((v) => ({ ...v, all: true }))} type="button">
            Search all months
          </button>
        </p>
      )}

      <div className="chips scroll-x">
        {filters.map((f) => (
          <span key={f.row} className={`chip saved ${activeSaved?.row === f.row ? 'on' : ''}`}>
            <button type="button" onClick={() => applySaved(f.spec)}>
              <Icon name="bookmark" size={14} /> {f.name}
            </button>
            <button
              type="button"
              aria-label={`Delete saved filter ${f.name}`}
              disabled={!!busy}
              onClick={() => {
                if (confirm(`Delete the saved filter “${f.name}”?`)) void run('Deleting filter', (repo) => repo.deleteFilter(f), { success: `Deleted “${f.name}”` });
              }}
            >
              <Icon name="x" size={13} />
            </button>
          </span>
        ))}
        {!isEmptySpec(spec) && !activeSaved && (
          <button className="chip dashed" onClick={() => setSaveOpen(true)} type="button">
            <Icon name="plus" size={14} /> Save this filter
          </button>
        )}
        {!isEmptySpec(spec) && (
          <button className="chip ghost-chip" onClick={() => setSpec(emptySpec())} type="button">
            Clear
          </button>
        )}
      </div>

      {panel && snapshot && (
        <section className="filter-panel card glass">
          <FilterPanel
            spec={spec}
            onChange={setSpec}
            txs={txs}
            categories={snapshot.categories}
            accounts={snapshot.accounts}
            periodNote={
              view.all ? undefined : (
                <>
                  {monthLabel(view.year, view.month)}, from the month bar.{' '}
                  <button className="link" onClick={() => setView((v) => ({ ...v, all: true }))} type="button">
                    Use a period instead
                  </button>
                </>
              )
            }
          />
          <div className="fp-foot">
            <button className="btn ghost" onClick={() => setSpec({ ...emptySpec(), q: spec.q })} type="button">
              Reset
            </button>
            <span className="spacer" />
            <button className="btn ghost" onClick={() => setSaveOpen(true)} disabled={isEmptySpec(spec)} type="button">
              <Icon name="bookmark" size={16} /> Save…
            </button>
            <button className="btn primary" onClick={() => setPanel(false)} type="button">
              Show {plural(result.length, 'result')}
            </button>
          </div>
        </section>
      )}

      <section className="summary-strip glass">
        <div>
          <span className="muted">{plural(sum.count, 'transaction')}</span>
          {view.all && (range.from || range.to) ? (
            <span className="muted small">
              {' '}
              · {range.from ? dayLabel(range.from) : '…'} – {range.to ? dayLabel(range.to) : '…'}
            </span>
          ) : null}
        </div>
        <div className="summary-nums">
          <span className="expense">−{money(sum.expense)}</span>
          {sum.income > 0 && <span className="income">+{money(sum.income)}</span>}
        </div>
      </section>

      <div className="card glass list-card">
        <TxList
          txs={result.slice(0, shown)}
          onOpen={editor.open}
          empty={!txs.length ? 'No transactions yet.' : isEmptySpec(spec) && !view.all ? `Nothing in ${monthLabel(view.year, view.month)}.` : 'Nothing matches. Try fewer filters.'}
        />
        {result.length > shown && (
          <button className="btn ghost block" onClick={() => setShown((n) => n + PAGE)} type="button">
            Show more ({result.length - shown} left)
          </button>
        )}
      </div>

      <button className="fab show-mobile" onClick={editor.add} aria-label="Add transaction" type="button">
        <Icon name="plus" size={26} />
      </button>
      {editor.element}

      <Sheet
        open={saveOpen}
        dialog
        title="Save filter"
        onClose={() => setSaveOpen(false)}
        footer={
          <>
            <span className="spacer" />
            <button className="btn ghost" onClick={() => setSaveOpen(false)} type="button">
              Cancel
            </button>
            <button className="btn primary" onClick={saveFilter} disabled={!saveName.trim() || !!busy} type="button">
              Save
            </button>
          </>
        }
      >
        <label className="field">
          <span>Name</span>
          <input value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="e.g. Food this month" enterKeyHint="done" onKeyDown={(e) => e.key === 'Enter' && saveFilter()} />
        </label>
        <p className="muted small">Saved in the Filters tab of your sheet, so it shows on every device. A filter with the same name is replaced.</p>
      </Sheet>

      <Sheet open={helpOpen} title="Search tips" onClose={() => setHelpOpen(false)}>
        <table className="help-table">
          <tbody>
            {[
              ['zepto petrol', 'every word must appear (description, category, account, tags)'],
              ['230', 'a plain number also matches that amount'],
              ['-transfer', 'leave out rows with a word'],
              ['"food & drink"', 'quotes keep words together'],
              ['type:income', 'expense, income or transfer'],
              ['cat:food  sub:fuel', 'category or sub category contains'],
              ['acct:icici', 'account contains'],
              ['tag:trip', 'has a tag'],
              ['amount>500  <=100', 'compare the amount'],
              ['after:2026-12-01  before:2026-12-31', 'date range (use All)'],
              ['month:2026-11  on:2026-12-05', 'one month or one day (use All)'],
              ['source:review', 'how it was added (app, review)']
            ].map(([q, d]) => (
              <tr key={q}>
                <td>
                  <code>{q}</code>
                </td>
                <td className="muted">{d}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Sheet>
    </div>
  );
}
