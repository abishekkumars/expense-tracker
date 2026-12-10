import { useMemo, useState } from 'react';
import { BarChart, DonutChart } from '../components/Charts';
import { useEditor } from '../components/Editor';
import { Icon } from '../components/Icon';
import { categoryColor } from '../components/palette';
import { TxList } from '../components/TxList';
import { addMonths, dayNumber, dayString, daysInMonth, nowWall, todayString, weekday } from '../lib/dates';
import { totals } from '../lib/filters';
import { compactMoney, money, monthLabel } from '../lib/format';
import type { Tx } from '../lib/model';
import { useStore, type Route } from '../store';
import { showAllTransactionsNext } from './Transactions';

export function byCategory(txs: Tx[], type = 'Expense') {
  const map = new Map<string, number>();
  for (const tx of txs) if (tx.type === type) map.set(tx.category || 'Uncategorized', (map.get(tx.category || 'Uncategorized') ?? 0) + tx.amount);
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

export function Dashboard({ go }: { go: (r: Route) => void }) {
  const { snapshot, settings } = useStore();
  const editor = useEditor();
  const now = nowWall();
  const [ym, setYm] = useState({ year: now.y, month: now.m });
  const isCurrent = ym.year === now.y && ym.month === now.m;

  const prefix = `${ym.year}-${String(ym.month).padStart(2, '0')}`;
  const txs = snapshot?.txs ?? [];
  const monthTxs = useMemo(() => txs.filter((t) => t.time.startsWith(prefix)), [txs, prefix]);
  const prev = addMonths(ym.year, ym.month, -1);
  const prevPrefix = `${prev.year}-${String(prev.month).padStart(2, '0')}`;
  const prevTotals = useMemo(() => totals(txs.filter((t) => t.time.startsWith(prevPrefix))), [txs, prevPrefix]);
  const t = totals(monthTxs);

  const days = isCurrent ? now.d : daysInMonth(ym.year, ym.month);
  const perDay = t.expense / Math.max(days, 1);
  // Same point last month, for a fair comparison mid-month.
  const prevSamePoint = useMemo(() => {
    const cutoff = `${prevPrefix}-${String(Math.min(days, daysInMonth(prev.year, prev.month))).padStart(2, '0')} 23:59:59`;
    return totals(txs.filter((x) => x.time.startsWith(prevPrefix) && x.time <= cutoff)).expense;
  }, [txs, prevPrefix, days, prev.year, prev.month]);
  const change = prevSamePoint ? ((t.expense - prevSamePoint) / prevSamePoint) * 100 : null;

  // Last 8 weeks (Mon–Sun) ending this week.
  const weeks = useMemo(() => {
    const today = dayNumber(todayString());
    const monday = today - weekday(today);
    const out: Array<{ label: string; value: number }> = [];
    for (let i = 7; i >= 0; i--) {
      const start = monday - i * 7;
      const from = dayString(start);
      const to = dayString(start + 6);
      const value = txs.filter((x) => x.type === 'Expense' && x.time.slice(0, 10) >= from && x.time.slice(0, 10) <= to).reduce((s, x) => s + x.amount, 0);
      out.push({ label: i === 0 ? 'This wk' : `${+from.slice(8, 10)}/${+from.slice(5, 7)}`, value });
    }
    return out;
  }, [txs]);

  // Daily spend in the chosen month.
  const daily = useMemo(() => {
    const n = daysInMonth(ym.year, ym.month);
    const values = Array(n).fill(0);
    for (const x of monthTxs) if (x.type === 'Expense') values[+x.time.slice(8, 10) - 1] += x.amount;
    return values;
  }, [monthTxs, ym]);

  const cats = byCategory(monthTxs);
  const biggest = useMemo(() => monthTxs.filter((x) => x.type === 'Expense').sort((a, b) => b.amount - a.amount).slice(0, 4), [monthTxs]);
  const topCats = cats.slice(0, 6);
  const pending = snapshot?.review.filter((r) => r.status === 'PENDING').length ?? 0;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Overview</p>
          <div className="month-switch">
            <button className="icon-btn" onClick={() => setYm(addMonths(ym.year, ym.month, -1))} aria-label="Previous month" type="button">
              <Icon name="left" />
            </button>
            <h1>{monthLabel(ym.year, ym.month)}</h1>
            <button className="icon-btn" onClick={() => setYm(addMonths(ym.year, ym.month, 1))} aria-label="Next month" disabled={isCurrent} type="button">
              <Icon name="right" />
            </button>
          </div>
        </div>
        <button className="btn primary hide-mobile" onClick={editor.add} type="button">
          <Icon name="plus" size={18} /> Add
        </button>
      </header>

      {pending > 0 && (
        <button className="callout glass" onClick={() => go('review')} type="button">
          <span className="callout-dot">{pending}</span>
          <span>
            <strong>{pending === 1 ? '1 transaction needs' : `${pending} transactions need`} your review</strong>
            <span className="muted why"> · the AI wasn't sure about the category</span>
          </span>
          <Icon name="right" />
        </button>
      )}

      <section className="stats">
        <div className="stat glass hero">
          <span className="stat-label">Spent</span>
          <strong className="stat-value">{money(t.expense)}</strong>
          <span className="stat-foot">
            {change === null ? (
              'No data for last month'
            ) : (
              <span className={change > 0 ? 'up' : 'down'}>
                <Icon name={change > 0 ? 'arrowUp' : 'arrowDown'} size={14} /> {Math.abs(change).toFixed(0)}% vs same point last month
              </span>
            )}
          </span>
        </div>
        <div className="stat glass">
          <span className="stat-label">Income</span>
          <strong className="stat-value income">{money(t.income)}</strong>
          <span className="stat-foot muted">Last month {compactMoney(prevTotals.income)}</span>
        </div>
        <div className="stat glass">
          <span className="stat-label">Left over</span>
          <strong className={`stat-value ${t.income - t.expense < 0 ? 'expense' : ''}`}>{money(t.income - t.expense)}</strong>
          <span className="stat-foot muted">{t.income ? `${Math.round(((t.income - t.expense) / t.income) * 100)}% saved` : '—'}</span>
        </div>
        <div className="stat glass">
          <span className="stat-label">Per day</span>
          <strong className="stat-value">{money(Math.round(perDay))}</strong>
          <span className="stat-foot muted">{monthTxs.length} transactions</span>
        </div>
      </section>

      <section className="grid-2">
        <div className="card glass">
          <div className="card-head">
            <h2>Daily spending</h2>
            <span className="muted">{monthLabel(ym.year, ym.month, true)}</span>
          </div>
          <BarChart labels={daily.map((_, i) => String(i + 1))} series={[{ label: 'Spent', color: settings.accent, values: daily }]} highlight={isCurrent ? now.d - 1 : undefined} />
        </div>
        <div className="card glass">
          <div className="card-head">
            <h2>Where it went</h2>
            <button className="link" onClick={() => go('insights')} type="button">
              Insights
            </button>
          </div>
          {topCats.length ? (
            <div className="donut-wrap">
              <DonutChart labels={topCats.map((c) => c[0])} values={topCats.map((c) => c[1])} colors={topCats.map((c) => categoryColor(c[0]))} center={compactMoney(t.expense)} sub="spent" />
              <ul className="legend">
                {topCats.map(([name, value]) => (
                  <li key={name}>
                    <span className="dot" style={{ background: categoryColor(name) }} />
                    <span className="legend-name">{name}</span>
                    <span className="legend-value">{money(value)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="empty">No spending this month yet.</p>
          )}
        </div>
      </section>

      <section className="grid-2 top">
        <div className="stack">
          <div className="card glass">
            <div className="card-head">
              <h2>Weekly</h2>
              <span className="muted">last 8 weeks</span>
            </div>
            <BarChart labels={weeks.map((w) => w.label)} series={[{ label: 'Spent', color: '#22b8cf', values: weeks.map((w) => w.value) }]} highlight={7} height={200} />
          </div>
          <div className="card glass">
            <div className="card-head">
              <h2>Biggest this month</h2>
              <span className="muted">{monthLabel(ym.year, ym.month, true)}</span>
            </div>
            <TxList txs={biggest} onOpen={editor.open} empty="No spending this month yet." />
          </div>
        </div>
        <div className="card glass">
          <div className="card-head">
            <h2>Recent</h2>
            <button className="link" onClick={() => go('transactions')} type="button">
              See all
            </button>
          </div>
          <TxList txs={txs} limit={8} onOpen={editor.open} onMore={() => {
              showAllTransactionsNext();
              go('transactions');
            }} empty="No transactions yet. Add one, or check the sheet link in Settings." />
        </div>
      </section>

      <button className="fab show-mobile" onClick={editor.add} aria-label="Add transaction" type="button">
        <Icon name="plus" size={26} />
      </button>
      {editor.element}
    </div>
  );
}
