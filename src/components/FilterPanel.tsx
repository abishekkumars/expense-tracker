import { useMemo, type ReactNode } from 'react';
import { PERIODS, SORTS, SUB_SEP, type FilterSpec } from '../lib/filters';
import type { Account, CategoryTree, Tx } from '../lib/model';
import { TX_TYPES } from '../lib/schema';
import { Select } from './Select';

type ListKey = 'types' | 'categories' | 'accounts' | 'tags';

/** The advanced filter controls, shared by Transactions and Insights › Custom. */
export function FilterPanel({
  spec,
  onChange,
  txs,
  categories,
  accounts,
  periodNote,
  hideSort
}: {
  spec: FilterSpec;
  onChange: (next: FilterSpec) => void;
  txs: Tx[];
  categories: CategoryTree;
  accounts: Account[];
  /** Replaces the period controls (e.g. when a month is chosen elsewhere). */
  periodNote?: ReactNode;
  hideSort?: boolean;
}) {
  const set = (patch: Partial<FilterSpec>) => onChange({ ...spec, ...patch });
  const toggle = (key: ListKey, value: string) => onChange({ ...spec, [key]: spec[key].includes(value) ? spec[key].filter((v) => v !== value) : [...spec[key], value] });

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    txs.forEach((t) => t.tags.forEach((tag) => counts.set(tag, (counts.get(tag) ?? 0) + 1)));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
  }, [txs]);
  const usedCats = useMemo(() => new Set(txs.map((t) => t.category)), [txs]);
  const typesForCats = spec.types.length ? spec.types : ['Expense', 'Income'];

  return (
    <div className="filter-panel-body">
      <div className="fp-row">
        {periodNote ? (
          <div className="field fp-note">
            <span>Period</span>
            <p className="small muted">{periodNote}</p>
          </div>
        ) : (
          <>
            <div className="field">
              <span>Period</span>
              <Select label="Period" value={spec.period} options={PERIODS.map(([value, label]) => ({ value, label }))} onChange={(v) => set({ period: v as FilterSpec['period'] })} />
            </div>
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
        {!hideSort && (
          <div className="field">
            <span>Sort</span>
            <Select label="Sort" value={spec.sort} options={SORTS.map(([value, label]) => ({ value, label }))} onChange={(v) => set({ sort: v as FilterSpec['sort'] })} />
          </div>
        )}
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
          {accounts.map((a) => (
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
            (categories[type as keyof CategoryTree] ?? [])
              .filter((n) => usedCats.has(n.name) || spec.categories.some((c) => c.split(SUB_SEP)[0] === n.name))
              .map((node) => (
                <details key={type + node.name} open={spec.categories.some((c) => c.startsWith(node.name + SUB_SEP))}>
                  <summary>
                    <button
                      type="button"
                      className={`chip ${spec.categories.includes(node.name) ? 'on' : ''}`}
                      onClick={(e) => {
                        e.preventDefault();
                        toggle('categories', node.name);
                      }}
                    >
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
    </div>
  );
}
