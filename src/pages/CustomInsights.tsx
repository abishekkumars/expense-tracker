import { useEffect, useMemo, useState } from 'react';
import { BarChart, DonutChart } from '../components/Charts';
import type { useEditor } from '../components/Editor';
import { FilterPanel } from '../components/FilterPanel';
import { Icon } from '../components/Icon';
import { categoryColor } from '../components/palette';
import { Select } from '../components/Select';
import { Sheet } from '../components/Sheet';
import { TxList } from '../components/TxList';
import { dayNumber, dayString } from '../lib/dates';
import { activeCount, applyFilter, emptySpec, parseSpec, PERIODS, periodRange, serializeSpec, totals, type FilterSpec } from '../lib/filters';
import { compactMoney, dayLabel, money, monthLabel, plural } from '../lib/format';
import type { Tx } from '../lib/model';
import { useSessionState } from '../lib/session';
import { useStore } from '../store';

type GroupBy = 'category' | 'sub' | 'account' | 'tag' | 'place';
type ChartKind = 'donut' | 'bar' | 'hbar' | 'trend';

const GROUPS: Array<{ value: GroupBy; label: string }> = [
  { value: 'category', label: 'Category' },
  { value: 'sub', label: 'Sub category' },
  { value: 'account', label: 'Account' },
  { value: 'tag', label: 'Tag' },
  { value: 'place', label: 'Description / place' }
];
const CHARTS: Array<{ value: ChartKind; label: string; icon: string }> = [
  { value: 'donut', label: 'Donut', icon: 'pie' },
  { value: 'bar', label: 'Bars', icon: 'chart' },
  { value: 'hbar', label: 'Ranking', icon: 'hbars' },
  { value: 'trend', label: 'Over time', icon: 'calendar' }
];
const PALETTE = ['#7c6cff', '#22b8cf', '#f59f00', '#ff6b81', '#2ad4a0', '#5aa9ff', '#e64980', '#94d82d', '#fd7e14', '#845ef7', '#15aabf', '#fab005'];
const TOP = 12;
const PAGE = 60;
const KEY_SPEC = 'et.ins.custom';

function keysOf(tx: Tx, by: GroupBy): string[] {
  switch (by) {
    case 'category':
      return [tx.category || 'Uncategorized'];
    case 'sub':
      return [tx.subCategory ? `${tx.category} › ${tx.subCategory}` : tx.category || 'Uncategorized'];
    case 'account':
      return [tx.account || '—'];
    case 'tag':
      return tx.tags.length ? tx.tags.map((t) => '#' + t) : ['(no tag)'];
    case 'place':
      return [tx.description.trim() || '(no description)'];
  }
}

function periodText(spec: FilterSpec): string {
  if (spec.period === 'custom') {
    const { from, to } = periodRange(spec);
    return from || to ? `${from ? dayLabel(from) : '…'} – ${to ? dayLabel(to) : '…'}` : 'Any date';
  }
  return PERIODS.find(([v]) => v === spec.period)?.[1] ?? 'All time';
}

export function hasCustomSpec() {
  try {
    return sessionStorage.getItem(KEY_SPEC) !== null;
  } catch {
    return false;
  }
}

/** Insights › Custom: charts and a list for any filter, including saved filters. */
export function CustomInsights({ editor, openFilter, onFilterShown }: { editor: ReturnType<typeof useEditor>; openFilter: boolean; onFilterShown: () => void }) {
  const { snapshot, settings, run, busy } = useStore();
  const txs = snapshot?.txs ?? [];
  const [spec, setSpec] = useSessionState<FilterSpec>(KEY_SPEC, () => ({ ...emptySpec(), period: 'thisMonth' }));
  const [by, setBy] = useSessionState<GroupBy>('et.ins.by', 'category');
  const [chart, setChart] = useSessionState<ChartKind>('et.ins.chart', 'donut');
  const [pick, setPick] = useSessionState<string | null>('et.ins.pick', null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<FilterSpec>(spec);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [shown, setShown] = useState(PAGE);

  const openEditor = () => {
    setDraft(spec);
    setEditing(true);
  };
  useEffect(() => {
    if (openFilter) {
      openEditor();
      onFilterShown();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFilter]);
  useEffect(() => setShown(PAGE), [spec, pick, by]);

  const result = useMemo(() => applyFilter(txs, spec), [txs, spec]);
  const sum = totals(result);
  const measure = spec.types.length === 1 ? spec.types[0] : 'Expense';
  const measured = result.filter((t) => t.type === measure);

  const groups = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of measured) for (const k of keysOf(t, by)) map.set(k, (map.get(k) ?? 0) + t.amount);
    const sorted = [...map.entries()].sort((a, b) => b[1] - a[1]);
    if (sorted.length <= TOP) return sorted;
    const rest = sorted.slice(TOP - 1).reduce((s, x) => s + x[1], 0);
    return [...sorted.slice(0, TOP - 1), ['Other', rest] as [string, number]];
  }, [measured, by]);
  const groupTotal = groups.reduce((s, g) => s + g[1], 0);
  const colorFor = (name: string, i: number) => (by === 'category' && name !== 'Other' ? categoryColor(name) : PALETTE[i % PALETTE.length]);
  const colors = groups.map((g, i) => colorFor(g[0], i));
  const topNames = new Set(groups.map((g) => g[0]));
  const pickIndex = pick ? groups.findIndex((g) => g[0] === pick) : -1;

  // Over time: by day for short ranges, by month for long ones.
  const trend = useMemo(() => {
    if (!measured.length) return { labels: [] as string[], values: [] as number[] };
    const days = measured.map((t) => dayNumber(t.time.slice(0, 10)));
    const first = Math.min(...days);
    const last = Math.max(...days);
    if (last - first <= 62) {
      const values = Array(last - first + 1).fill(0);
      measured.forEach((t, i) => (values[days[i] - first] += t.amount));
      return { labels: values.map((_, i) => dayLabel(dayString(first + i))), values };
    }
    const map = new Map<string, number>();
    measured.forEach((t) => map.set(t.time.slice(0, 7), (map.get(t.time.slice(0, 7)) ?? 0) + t.amount));
    const keys = [...map.keys()].sort();
    return { labels: keys.map((k) => monthLabel(+k.slice(0, 4), +k.slice(5, 7), true)), values: keys.map((k) => map.get(k)!) };
  }, [measured]);

  const listed = useMemo(() => {
    if (!pick) return result;
    if (pick === 'Other') return result.filter((t) => t.type === measure && keysOf(t, by).some((k) => !topNames.has(k)));
    return result.filter((t) => keysOf(t, by).includes(pick));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, pick, by, measure, groups]);

  const select = (i: number) => {
    const name = groups[i]?.[0];
    setPick(name === pick ? null : name ?? null);
  };

  const filters = snapshot?.filters ?? [];
  const activeSaved = filters.find((f) => serializeSpec({ ...emptySpec(), ...parseSpec(f.spec) }) === serializeSpec(spec));
  const draftCount = useMemo(() => applyFilter(txs, draft).length, [txs, draft]);

  const saveFilter = async () => {
    const name = saveName.trim();
    if (!name) return;
    const ok = await run('Saving filter', (repo) => repo.saveFilter(name, serializeSpec(draft)), { success: `Saved filter “${name}”` });
    if (ok) {
      setSpec(draft);
      setSaveOpen(false);
      setEditing(false);
      setSaveName('');
    }
  };

  const measureWord = measure === 'Income' ? 'Received' : measure === 'Transfer' ? 'Moved' : 'Spent';

  return (
    <>
      <section className="card glass custom-bar">
        <div className="custom-bar-row">
          <div className="custom-title">
            <span className="eyebrow">{activeSaved ? 'Saved filter' : 'Custom filter'}</span>
            <strong>{activeSaved ? activeSaved.name : periodText(spec)}</strong>
            <span className="muted small">
              {periodText(spec)}
              {activeCount({ ...spec, period: 'all' }) ? ` · ${plural(activeCount({ ...spec, period: 'all' }), 'more filter')}` : ''}
              {spec.q ? ` · “${spec.q}”` : ''}
            </span>
          </div>
          <button className="btn primary small" onClick={openEditor} type="button">
            <Icon name="filter" size={16} /> Edit filter
          </button>
        </div>
        {filters.length > 0 && (
          <div className="chips scroll-x">
            {filters.map((f) => (
              <button key={f.row} className={`chip saved ${activeSaved?.row === f.row ? 'on' : ''}`} onClick={() => setSpec(parseSpec(f.spec))} type="button">
                <Icon name="bookmark" size={14} /> {f.name}
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="stats three">
        <div className="stat glass">
          <span className="stat-label">{measureWord}</span>
          <strong className="stat-value">{money(measure === 'Income' ? sum.income : measure === 'Transfer' ? measured.reduce((s, t) => s + t.amount, 0) : sum.expense)}</strong>
        </div>
        <div className="stat glass">
          <span className="stat-label">Transactions</span>
          <strong className="stat-value">{sum.count.toLocaleString()}</strong>
        </div>
        <div className="stat glass">
          <span className="stat-label">{measure === 'Income' ? 'Spent' : 'Received'}</span>
          <strong className="stat-value">{money(measure === 'Income' ? sum.expense : sum.income)}</strong>
        </div>
      </section>

      <div className="card glass">
        <div className="card-head wrap">
          <h2>
            {measureWord} by {GROUPS.find((g) => g.value === by)?.label.toLowerCase()}
          </h2>
          <div className="chart-controls">
            <div className="group-select">
              <Select label="Group by" value={by} options={GROUPS} onChange={(v) => { setBy(v as GroupBy); setPick(null); }} />
            </div>
            <div className="seg compact icons" role="radiogroup" aria-label="Chart type">
              {CHARTS.map((c) => (
                <button key={c.value} type="button" role="radio" aria-checked={chart === c.value} aria-label={c.label} title={c.label} className={`seg-btn ${chart === c.value ? 'on' : ''}`} onClick={() => setChart(c.value)}>
                  <Icon name={c.icon} size={17} />
                </button>
              ))}
            </div>
          </div>
        </div>

        {!groups.length ? (
          <p className="empty">Nothing matches this filter.</p>
        ) : chart === 'trend' ? (
          <BarChart labels={trend.labels} series={[{ label: measureWord, color: settings.accent, values: trend.values }]} height={240} />
        ) : chart === 'donut' ? (
          <DonutChart labels={groups.map((g) => g[0])} values={groups.map((g) => g[1])} colors={colors} center={compactMoney(groupTotal)} sub={pick ?? measureWord} highlight={pickIndex >= 0 ? pickIndex : undefined} onSelect={select} height={230} />
        ) : chart === 'bar' ? (
          <BarChart labels={groups.map((g) => (g[0].length > 12 ? g[0].slice(0, 11) + '…' : g[0]))} series={[{ label: measureWord, color: settings.accent, values: groups.map((g) => g[1]) }]} colors={colors} highlight={pickIndex >= 0 ? pickIndex : undefined} onSelect={select} height={240} />
        ) : (
          <BarChart labels={groups.map((g) => g[0])} series={[{ label: measureWord, color: settings.accent, values: groups.map((g) => g[1]) }]} colors={colors} horizontal highlight={pickIndex >= 0 ? pickIndex : undefined} onSelect={select} height={Math.max(170, groups.length * 34)} />
        )}

        {groups.length > 0 && chart !== 'hbar' && (
          <ul className="bars legend">
            {groups.map(([name, value], i) => (
              <li key={name} className={pick && pick !== name ? 'dim' : ''}>
                <button type="button" onClick={() => select(i)} aria-pressed={pick === name}>
                  <span className="bar-label">
                    <span className="dot" style={{ background: colors[i] }} />
                    {name}
                  </span>
                  <span className="bar-value">
                    {money(value)} <span className="muted small">{groupTotal ? Math.round((value / groupTotal) * 100) : 0}%</span>
                  </span>
                  <span className="bar-track">
                    <span className="bar-fill" style={{ width: `${(value / groups[0][1]) * 100}%`, background: colors[i] }} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="muted small chart-tip">Tap a slice, bar or row to list just those transactions.</p>
      </div>

      <div className="card glass list-card">
        <div className="card-head">
          <h2>{pick ?? 'Transactions'}</h2>
          {pick ? (
            <button className="link" onClick={() => setPick(null)} type="button">
              Show all
            </button>
          ) : (
            <span className="muted small">{plural(listed.length, 'transaction')}</span>
          )}
        </div>
        {pick && <p className="muted small list-sum">{plural(listed.length, 'transaction')} · {money(listed.filter((t) => t.type === measure).reduce((s, t) => s + t.amount, 0))}</p>}
        <TxList txs={listed.slice(0, shown)} onOpen={editor.open} empty="Nothing matches this filter." />
        {listed.length > shown && (
          <button className="btn ghost block" onClick={() => setShown((n) => n + PAGE)} type="button">
            Show more ({listed.length - shown} left)
          </button>
        )}
      </div>

      <Sheet
        open={editing}
        wide
        title="Custom filter"
        onClose={() => setEditing(false)}
        footer={
          <>
            <button className="btn ghost" onClick={() => setDraft({ ...emptySpec(), period: 'thisMonth' })} type="button">
              Reset
            </button>
            <span className="spacer" />
            <button className="btn ghost" onClick={() => setSaveOpen(true)} type="button">
              <Icon name="bookmark" size={16} /> Save…
            </button>
            <button
              className="btn primary"
              onClick={() => {
                setSpec(draft);
                setPick(null);
                setEditing(false);
              }}
              type="button"
            >
              Show {plural(draftCount, 'result')}
            </button>
          </>
        }
      >
        {filters.length > 0 && (
          <div className="fp-group">
            <h3>Saved filters</h3>
            <div className="chips wrap">
              {filters.map((f) => (
                <button key={f.row} className={`chip saved ${serializeSpec({ ...emptySpec(), ...parseSpec(f.spec) }) === serializeSpec(draft) ? 'on' : ''}`} onClick={() => setDraft(parseSpec(f.spec))} type="button">
                  <Icon name="bookmark" size={14} /> {f.name}
                </button>
              ))}
            </div>
          </div>
        )}
        <label className="field">
          <span>Search words (optional)</span>
          <input type="search" value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} placeholder="e.g. zepto, cat:food amount>500" enterKeyHint="done" />
        </label>
        {snapshot && <FilterPanel spec={draft} onChange={setDraft} txs={txs} categories={snapshot.categories} accounts={snapshot.accounts} hideSort />}
      </Sheet>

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
        <p className="muted small">Saved in the Filters tab of your sheet, so it also shows in Transactions and on every device.</p>
      </Sheet>
    </>
  );
}
