import { useEffect, useMemo, useState } from 'react';
import { BarChart, DonutChart } from '../components/Charts';
import { useEditor } from '../components/Editor';
import { TxList } from '../components/TxList';
import { useSessionState } from '../lib/session';
import { CustomInsights, hasCustomSpec } from './CustomInsights';
import { categoryColor } from '../components/palette';
import { addMonths, nowWall } from '../lib/dates';
import { compactMoney, money, monthLabel, plural } from '../lib/format';
import { useStore } from '../store';
import { byCategory } from './Dashboard';

type Range = 1 | 3 | 6 | 12 | 'custom';
const PAGE = 40;

export function Insights() {
  const { snapshot, settings } = useStore();
  const editor = useEditor();
  const txs = snapshot?.txs ?? [];
  const now = nowWall();
  // Kept for the whole session, so switching tabs and coming back shows the same view.
  const [range, setRange] = useSessionState<Range>('et.ins.range', 6);
  const [focus, setFocus] = useSessionState<string | null>('et.ins.focus', null);
  const [subFocus, setSubFocus] = useSessionState<string | null>('et.ins.subFocus', null);
  const [openFilter, setOpenFilter] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const months = range === 'custom' ? 6 : range;
  useEffect(() => setShown(PAGE), [focus, subFocus, range]);

  const buckets = useMemo(() => {
    const out: Array<{ key: string; label: string; expense: number; income: number }> = [];
    if (months === 1) {
      // One month: daily buckets for the current month.
      const prefix = `${now.y}-${String(now.m).padStart(2, '0')}`;
      for (let d = 1; d <= now.d; d++) out.push({ key: `${prefix}-${String(d).padStart(2, '0')}`, label: String(d), expense: 0, income: 0 });
      const byDay = new Map(out.map((b, i) => [b.key, i]));
      for (const t of txs) {
        const i = byDay.get(t.time.slice(0, 10));
        if (i === undefined) continue;
        if (t.type === 'Expense') out[i].expense += t.amount;
        if (t.type === 'Income') out[i].income += t.amount;
      }
      return out;
    }
    for (let i = months - 1; i >= 0; i--) {
      const { year, month } = addMonths(now.y, now.m, -i);
      const key = `${year}-${String(month).padStart(2, '0')}`;
      out.push({ key, label: monthLabel(year, month, true), expense: 0, income: 0 });
    }
    const index = new Map(out.map((b, i) => [b.key, i]));
    for (const t of txs) {
      const i = index.get(t.time.slice(0, 7));
      if (i === undefined) continue;
      if (t.type === 'Expense') out[i].expense += t.amount;
      if (t.type === 'Income') out[i].income += t.amount;
    }
    return out;
  }, [txs, months, now.y, now.m, now.d]);

  const from = (buckets[0]?.key ?? '').slice(0, 7);
  const inRange = useMemo(() => txs.filter((t) => t.time.slice(0, 7) >= from), [txs, from]);
  const cats = byCategory(inRange);
  const totalExpense = cats.reduce((s, c) => s + c[1], 0);
  const avg = totalExpense / (months === 1 ? Math.max(now.d, 1) : months);

  const subs = useMemo(() => {
    if (!focus) return [];
    const map = new Map<string, number>();
    inRange.filter((t) => t.type === 'Expense' && (t.category || 'Uncategorized') === focus).forEach((t) => map.set(t.subCategory || '—', (map.get(t.subCategory || '—') ?? 0) + t.amount));
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [inRange, focus]);

  const accounts = useMemo(() => {
    const map = new Map<string, number>();
    inRange.filter((t) => t.type === 'Expense').forEach((t) => map.set(t.account || '—', (map.get(t.account || '—') ?? 0) + t.amount));
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [inRange]);

  const weekdays = useMemo(() => {
    const totals = Array(7).fill(0);
    inRange.filter((t) => t.type === 'Expense').forEach((t) => {
      const d = new Date(Date.UTC(+t.time.slice(0, 4), +t.time.slice(5, 7) - 1, +t.time.slice(8, 10))).getUTCDay();
      totals[(d + 6) % 7] += t.amount;
    });
    return totals;
  }, [inRange]);

  const merchants = useMemo(() => {
    const map = new Map<string, { n: number; sum: number }>();
    inRange
      .filter((t) => t.type === 'Expense' && t.description)
      .forEach((t) => {
        const key = t.description.trim();
        const m = map.get(key) ?? { n: 0, sum: 0 };
        m.n++;
        m.sum += t.amount;
        map.set(key, m);
      });
    return [...map.entries()].sort((a, b) => b[1].sum - a[1].sum).slice(0, 8);
  }, [inRange]);

  const maxCat = cats[0]?.[1] ?? 1;

  const focusTxs = useMemo(
    () =>
      focus
        ? inRange
            .filter((t) => t.type === 'Expense' && (t.category || 'Uncategorized') === focus && (!subFocus || (t.subCategory || '—') === subFocus))
            .sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0))
        : [],
    [inRange, focus, subFocus]
  );
  const rangeName = months === 1 ? monthLabel(now.y, now.m) : `last ${months} months`;

  const chooseRange = (r: Range) => {
    if (r === 'custom' && !hasCustomSpec()) setOpenFilter(true);
    setRange(r);
  };

  const rangeButtons = (
    <div className="seg compact" role="radiogroup" aria-label="Range">
      {([1, 3, 6, 12, 'custom'] as Range[]).map((m) => (
        <button key={m} type="button" role="radio" aria-checked={range === m} className={`seg-btn ${range === m ? 'on' : ''}`} onClick={() => chooseRange(m)}>
          {m === 'custom' ? 'Custom' : `${m}M`}
        </button>
      ))}
    </div>
  );

  if (range === 'custom') {
    return (
      <div className="page">
        <header className="page-head">
          <div>
            <p className="eyebrow">Insights</p>
            <h1>Custom</h1>
          </div>
          {rangeButtons}
        </header>
        <CustomInsights editor={editor} openFilter={openFilter} onFilterShown={() => setOpenFilter(false)} />
        {editor.element}
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Insights</p>
          <h1>Trends</h1>
        </div>
        {rangeButtons}
      </header>

      <section className="stats three">
        <div className="stat glass">
          <span className="stat-label">{months === 1 ? 'Spent this month' : `Spent in ${months} months`}</span>
          <strong className="stat-value">{money(totalExpense)}</strong>
        </div>
        <div className="stat glass">
          <span className="stat-label">{months === 1 ? 'Daily average' : 'Monthly average'}</span>
          <strong className="stat-value">{money(Math.round(avg))}</strong>
        </div>
        <div className="stat glass">
          <span className="stat-label">Top category</span>
          <strong className="stat-value small-value">{cats[0]?.[0] ?? '—'}</strong>
          <span className="stat-foot muted">{cats[0] ? `${Math.round((cats[0][1] / totalExpense) * 100)}% of spending` : ''}</span>
        </div>
      </section>

      <div className="card glass">
        <div className="card-head">
          <h2>Income vs spending</h2>
          <span className="legend-inline">
            <span className="dot" style={{ background: '#16c79a' }} /> Income <span className="dot" style={{ background: '#ff5d73' }} /> Spent
          </span>
        </div>
        <BarChart
          labels={buckets.map((b) => b.label)}
          series={[
            { label: 'Income', color: '#16c79a', values: buckets.map((b) => b.income) },
            { label: 'Spent', color: '#ff5d73', values: buckets.map((b) => b.expense) }
          ]}
          height={240}
        />
      </div>

      <section className="grid-2">
        <div className="card glass">
          <div className="card-head">
            <h2>{focus ? focus : 'By category'}</h2>
            {focus && (
              <button
                className="link"
                onClick={() => {
                  setFocus(null);
                  setSubFocus(null);
                }}
                type="button"
              >
                All categories
              </button>
            )}
          </div>
          {focus ? (
            <DonutChart labels={subs.map((s) => s[0])} values={subs.map((s) => s[1])} colors={subs.map((_, i) => `hsl(${(i * 47 + 250) % 360} 75% 62%)`)} center={compactMoney(subs.reduce((s, x) => s + x[1], 0))} sub={focus} />
          ) : null}
          <ul className="bars">
            {(focus ? subs : cats).map(([name, value]) => (
              <li key={name}>
                <button
                  type="button"
                  className={focus && subFocus && subFocus !== name ? 'dim' : ''}
                  aria-pressed={focus ? subFocus === name : undefined}
                  onClick={() => {
                    if (!focus) {
                      setFocus(name);
                      setSubFocus(null);
                    } else setSubFocus(subFocus === name ? null : name);
                  }}
                >
                  <span className="bar-label">
                    <span className="dot" style={{ background: focus ? undefined : categoryColor(name) }} />
                    {name}
                  </span>
                  <span className="bar-value">{money(value)}</span>
                  <span className="bar-track">
                    <span className="bar-fill" style={{ width: `${(value / (focus ? subs[0][1] : maxCat)) * 100}%`, background: focus ? settings.accent : categoryColor(name) }} />
                  </span>
                </button>
              </li>
            ))}
            {!cats.length && <p className="empty">No spending in this range.</p>}
          </ul>
          {!focus && cats.length > 0 && <p className="muted small chart-tip">Tap a category to see its transactions.</p>}
        </div>

        <div className="stack">
          <div className="card glass">
            <div className="card-head">
              <h2>By weekday</h2>
            </div>
            <BarChart labels={['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']} series={[{ label: 'Spent', color: '#f59f00', values: weekdays }]} height={170} />
          </div>
          <div className="card glass">
            <div className="card-head">
              <h2>By account</h2>
            </div>
            <ul className="kv">
              {accounts.map(([name, value]) => (
                <li key={name}>
                  <span>{name}</span>
                  <strong>{money(value)}</strong>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {focus && (
        <div className="card glass list-card focus-list">
          <div className="card-head">
            <h2>
              {focus}
              {subFocus ? ` › ${subFocus}` : ''}
            </h2>
            <span className="muted small">{rangeName}</span>
          </div>
          <p className="muted small list-sum">
            {plural(focusTxs.length, 'transaction')} · {money(focusTxs.reduce((s, t) => s + t.amount, 0))}
          </p>
          <TxList txs={focusTxs.slice(0, shown)} onOpen={editor.open} empty="No transactions in this range." />
          {focusTxs.length > shown && (
            <button className="btn ghost block" onClick={() => setShown((n) => n + PAGE)} type="button">
              Show more ({focusTxs.length - shown} left)
            </button>
          )}
        </div>
      )}

      <div className="card glass">
        <div className="card-head">
          <h2>Top places</h2>
          <span className="muted">by total spent</span>
        </div>
        <ul className="kv">
          {merchants.map(([name, m]) => (
            <li key={name}>
              <span>
                {name} <span className="muted small">× {m.n}</span>
              </span>
              <strong>{money(m.sum)}</strong>
            </li>
          ))}
        </ul>
      </div>
      {editor.element}
    </div>
  );
}
