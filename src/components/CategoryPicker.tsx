import type { CategoryTree } from '../lib/model';
import { TX_TYPES, type TxType } from '../lib/schema';

/** Category + sub category selects for one transaction type. */
export function CategoryPicker({
  tree,
  type,
  category,
  subCategory,
  onChange,
  compact
}: {
  tree: CategoryTree;
  type: string;
  category: string;
  subCategory: string;
  onChange: (category: string, subCategory: string) => void;
  compact?: boolean;
}) {
  const t = (TX_TYPES.includes(type as TxType) ? type : 'Expense') as TxType;
  const nodes = tree[t];
  const node = nodes.find((n) => n.name === category);
  const cats = nodes.map((n) => n.name);
  if (category && !cats.includes(category)) cats.unshift(category);
  const subs = node ? [...node.subs] : [];
  if (subCategory && !subs.includes(subCategory)) subs.unshift(subCategory);

  return (
    <div className={compact ? 'grid2 tight' : 'grid2'}>
      <label className="field">
        {!compact && <span>Category</span>}
        <select value={category} onChange={(e) => onChange(e.target.value, '')} aria-label="Category">
          <option value="">Choose…</option>
          {cats.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        {!compact && <span>Sub category</span>}
        <select value={subCategory} onChange={(e) => onChange(category, e.target.value)} disabled={!subs.length} aria-label="Sub category">
          <option value="">{subs.length ? 'Choose…' : '—'}</option>
          {subs.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
