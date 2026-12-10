import { useEffect, useMemo, useState } from 'react';
import { useEditor } from '../components/Editor';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { TxList } from '../components/TxList';
import { activeCount, applyFilter, emptySpec, isEmptySpec, parseQuery, parseSpec, PERIODS, periodRange, serializeSpec, SORTS, SUB_SEP, totals, type FilterSpec } from '../lib/filters';
import { dayLabel, money, plural } from '../lib/format';
import { TX_TYPES } from '../lib/schema';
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

export function Transactions() {
  const { snapshot, run, busy } = useStore();
  const editor = useEditor();
  const [spec, setSpec] = useState<FilterSpec>(loadCurrent);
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
  }, [spec]);

  const txs = snapshot?.txs ?? [];
  const result = useMemo(() => applyFilter(txs, spec), [txs, spec]);
  const sum = totals(result);
  const unknown = parseQuery(spec.q).unknown;
  const range = periodRange(spec);
  const filters = snapshot?.filters ?? [];
  const activeSaved = filters.find((f) => {
    const s = parseSpec(f.spec);
    return serializeSpec({ ...emptySpec(), ...s }) === serializeSpec(spec);
  });

  const set = (patch: Partial<FilterSpec>) => setSpec((s) => ({ ...s, ...patch }));
  const toggle = (key: 'types' | 'categories' | 'accounts' | 'tags', value: string) =>
    setSpec((s) => ({ ...s, [key]: s[key].includes(value) ? s[key].filter((v) => v !== value) : [...s[key], value] }));

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    txs.forEach((t) => t.tags.forEach((tag) => counts.set(tag, (counts.get(tag) ?? 0) + 1)));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
  }, [txs]);

  const categories = snapshot?.categories;
  const typesForCats = spec.types.length ? spec.types : ['Expense', 'Income'];
  const count = activeCount(spec);

  const saveFilter = async () => {
    const name = saveName.trim();
    if (!name) return;
    const ok = await run('Saving filter', (repo) => repo.saveFilter(name, serializeSpec(spec)), { success: `Saved filter “${name}”` });
    if (ok) {
      setSaveOpen(false);
      setSaveName('');
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Transactions</p>
          <h1>{activeSaved ? activeSaved.name : isEmptySpec(spec) ? 'All transactions' : 'Filtered'}</h1>
        </div>
        <button className="btn primary hide-mobile" onClick={editor.add} type="button">
          <Icon name="plus" size={18} /> Add
        </button>
      </header>

      <div className="searchbar glass">
        <Icon name="search" size={18} className="muted" />
        <input
          type="search"
          value={spec.q}
          placeholder="Search · cat:food amount>500"
          onChange={(e) => set({ q: e.target.value })}
          aria-label="Search transactions"
          enterKeyHint="search"
        />
        <button className="icon-btn" onClick={() => setHelpOpen(true)} aria-label="Search help" type="button">
          <Icon name="info" size={18} />
        </button>
        <button className={`btn small ${count ? 'primary' : 'ghost'}`} onClick={() => setPanel((p) => !p)} type="button" aria-expanded={panel}>
          <Icon name="filter" size={16} /> Filters{count ? ` · ${count}` : ''}
        </button>
      </div>
      {unknown.length > 0 && <p className="hint warn">Not understood: {unknown.join(' ')}. They are searched as plain text.</p>}

      <div className="chips scroll-x">
        {filters.map((f) => (
          <span key={f.row} className={`chip saved ${activeSaved?.row === f.row ? 'on' : ''}`}>
            <button type="button" onClick={() => setSpec(parseSpec(f.spec))}>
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

      {panel && categories && (
        <section className="filter-panel card glass">
          <div className="fp-row">
            <label className="field">
              <span>Period</span>
              <select value={spec.period} onChange={(e) => set({ period: e.target.value as FilterSpec['period'] })}>
                {PERIODS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            {spec.period === 'custom' && (
              <>
                <label className="field">
                  <span>From</span>
                  <input type="date" value={spec.from} onChange={(e) => set({ from: e.target.value })} />
                </label>
                <label className="field">
                  <span>To</span>
                  <input type="date" value={spec.to} onChange={(e) => set({ to: e.target.value })} />
                </label>
              </>
            )}
            <label className="field">
              <span>Min amount</span>
              <input inputMode="decimal" value={spec.min ?? ''} onChange={(e) => set({ min: e.target.value === '' ? null : Number(e.target.value) || 0 })} placeholder="Any" />
            </label>
            <label className="field">
              <span>Max amount</span>
              <input inputMode="decimal" value={spec.max ?? ''} onChange={(e) => set({ max: e.target.value === '' ? null : Number(e.target.value) || 0 })} placeholder="Any" />
            </label>
            <label className="field">
              <span>Sort</span>
              <select value={spec.sort} onChange={(e) => set({ sort: e.target.value as FilterSpec['sort'] })}>
                {SORTS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="fp-group">
            <h3>Type</h3>
            <div className="chips wrap">
              {TX_TYPES.map((t) => (
                <button key={t} type="button" className={`chip ${spec.types.includes(t) ? 'on' : ''}`} onClick={() => toggle('types', t)}>
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="fp-group">
            <h3>Account</h3>
            <div className="chips wrap">
              {(snapshot?.accounts ?? []).map((a) => (
                <button key={a.name} type="button" className={`chip ${spec.accounts.includes(a.name) ? 'on' : ''}`} onClick={() => toggle('accounts', a.name)}>
                  {a.name}
                </button>
              ))}
            </div>
          </div>

          <div className="fp-group">
            <h3>Category</h3>
            <div className="cat-tree">
              {typesForCats.flatMap((type) =>
                categories[type as keyof typeof categories]
                  .filter((n) => txs.some((t) => t.category === n.name) || spec.categories.some((c) => c.split(SUB_SEP)[0] === n.name))
                  .map((node) => (
                    <details key={type + node.name} open={spec.categories.some((c) => c.startsWith(node.name + SUB_SEP))}>
                      <summary>
                        <button type="button" className={`chip ${spec.categories.includes(node.name) ? 'on' : ''}`} onClick={(e) => { e.preventDefault(); toggle('categories', node.name); }}>
                          {node.name}
                        </button>
                        {node.subs.length > 0 && <span className="muted small">{node.subs.length} sub</span>}
                      </summary>
                      <div className="chips wrap sub">
                        {node.subs.map((sub) => {
                          const value = node.name + SUB_SEP + sub;
                          return (
                            <button key={value} type="button" className={`chip ${spec.categories.includes(value) ? 'on' : ''}`} onClick={() => toggle('categories', value)}>
                              {sub}
                            </button>
                          );
                        })}
                      </div>
                    </details>
                  ))
              )}
            </div>
          </div>

          {allTags.length > 0 && (
            <div className="fp-group">
              <h3>Tags</h3>
              <div className="chips wrap">
                {allTags.map((t) => (
                  <button key={t} type="button" className={`chip ${spec.tags.includes(t) ? 'on' : ''}`} onClick={() => toggle('tags', t)}>
                    #{t}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="fp-foot">
            <button className="btn ghost" onClick={() => setSpec({ ...emptySpec(), q: spec.q })} type="button">
              Reset filters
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
          {range.from || range.to ? <span className="muted small"> · {range.from ? dayLabel(range.from) : '…'} – {range.to ? dayLabel(range.to) : '…'}</span> : null}
        </div>
        <div className="summary-nums">
          <span className="expense">−{money(sum.expense)}</span>
          {sum.income > 0 && <span className="income">+{money(sum.income)}</span>}
        </div>
      </section>

      <div className="card glass list-card">
        <TxList txs={result.slice(0, shown)} onOpen={editor.open} empty={txs.length ? 'Nothing matches. Try fewer filters.' : 'No transactions yet.'} />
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
          <input value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="e.g. Food this month" onKeyDown={(e) => e.key === 'Enter' && saveFilter()} />
        </label>
        <p className="muted small">Saved in the Filters tab of your sheet, so it shows on every device. A filter with the same name is replaced.</p>
      </Sheet>

      <Sheet open={helpOpen} title="Search tips" onClose={() => setHelpOpen(false)}>
        <table className="help-table">
          <tbody>
            {[
              ['zepto petrol', 'every word must appear (description, category, account, tags)'],
              ['-transfer', 'leave out rows with a word'],
              ['"food & drink"', 'quotes keep words together'],
              ['type:income', 'expense, income or transfer'],
              ['cat:food  sub:fuel', 'category or sub category contains'],
              ['acct:icici', 'account contains'],
              ['tag:trip', 'has a tag'],
              ['amount>500  <=100', 'compare the amount'],
              ['after:2026-12-01  before:2026-12-31', 'date range'],
              ['month:2026-11  on:2026-12-05', 'one month or one day'],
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
