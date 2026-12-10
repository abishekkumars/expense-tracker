import type { CategoryTree } from '../lib/model';
import { TX_TYPES, type TxType } from '../lib/schema';
import { categoryColor } from './palette';
import { Select } from './Select';

/** Category + sub category pickers for one transaction type. */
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
      <div className="field">
        {!compact && <span>Category</span>}
        <Select label="Category" value={category} options={cats.map((c) => ({ value: c, color: categoryColor(c) }))} onChange={(v) => onChange(v, '')} />
      </div>
      <div className="field">
        {!compact && <span>Sub category</span>}
        <Select label="Sub category" value={subCategory} options={subs} onChange={(v) => onChange(category, v)} disabled={!subs.length} placeholder={subs.length ? 'Choose…' : '—'} />
      </div>
    </div>
  );
}
