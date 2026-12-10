import { useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { categoryColor, categoryGlyph } from '../components/palette';
import { Sheet } from '../components/Sheet';
import { plural } from '../lib/format';
import type { Rule } from '../lib/model';
import { TX_TYPES, type TxType } from '../lib/schema';
import { useStore } from '../store';

type StatusFilter = 'all' | 'ACTIVE' | 'AMBIGUOUS' | 'DISABLED';

const STATUS_HELP: Record<string, string> = {
  ACTIVE: 'Used automatically: SMS from this merchant are saved with this category, no review.',
  AMBIGUOUS: 'Saved with different categories before, so the bot keeps asking. Set to Active to trust this category.',
  DISABLED: 'Ignored. The AI decides every time.'
};

/** The bot's merchant memory (Rules tab): what it remembers about each merchant. */
export function MemoryView() {
  const { snapshot, run, busy } = useStore();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [editing, setEditing] = useState<Rule | null>(null);
  const [draft, setDraft] = useState<Rule | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const rules = snapshot?.rules ?? [];
  const hasTab = !!snapshot && !snapshot.missingTabs.includes('Rules');
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rules
      .filter((r) => status === 'all' || r.status === status)
      .filter((r) => !needle || `${r.merchant} ${r.category} ${r.subCategory} ${r.description}`.toLowerCase().includes(needle))
      .sort((a, b) => (a.lastUsed < b.lastUsed ? 1 : -1));
  }, [rules, q, status]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { ACTIVE: 0, AMBIGUOUS: 0, DISABLED: 0 };
    rules.forEach((r) => (c[r.status] = (c[r.status] ?? 0) + 1));
    return c;
  }, [rules]);

  const open = (rule: Rule) => {
    setEditing(rule);
    setDraft({ ...rule });
    setConfirmDelete(false);
  };
  const close = () => {
    setEditing(null);
    setDraft(null);
  };

  const type = (TX_TYPES.includes(draft?.type as TxType) ? draft?.type : 'Expense') as TxType;
  const tree = snapshot?.categories[type] ?? [];
  const node = tree.find((n) => n.name === draft?.category);
  const catOptions = tree.map((n) => n.name);
  if (draft?.category && !catOptions.includes(draft.category)) catOptions.unshift(draft.category);
  const subOptions = node ? [...node.subs] : [];
  if (draft?.subCategory && !subOptions.includes(draft.subCategory)) subOptions.unshift(draft.subCategory);

  const save = async () => {
    if (!editing || !draft) return;
    const ok = await run(
      'Saving memory',
      (repo) => repo.updateRule(editing, { type: draft.type, category: draft.category, subCategory: draft.subCategory, description: draft.description, status: draft.status }),
      { success: `Updated what the bot remembers about ${editing.merchant}` }
    );
    if (ok) close();
  };

  const remove = async () => {
    if (!editing) return;
    const ok = await run('Deleting', (repo) => repo.deleteRule(editing), { success: `Forgot ${editing.merchant}` });
    if (ok) close();
  };

  if (!hasTab) {
    return (
      <div className="card glass empty-state">
        <Icon name="sparkle" size={36} />
        <h2>No memory yet</h2>
        <p className="muted">The bot keeps what it learns about merchants in a “Rules” tab. Saving a review here or on Telegram creates it, or use Settings › Set up.</p>
      </div>
    );
  }

  return (
    <div className="memory">
      <div className="searchbar glass">
        <Icon name="search" size={18} className="muted" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search merchants or categories" aria-label="Search memory" />
      </div>
      <div className="chips scroll-x">
        {(['all', 'ACTIVE', 'AMBIGUOUS', 'DISABLED'] as StatusFilter[]).map((s) => (
          <button key={s} type="button" className={`chip ${status === s ? 'on' : ''}`} onClick={() => setStatus(s)}>
            {s === 'all' ? `All · ${rules.length}` : `${s[0] + s.slice(1).toLowerCase()} · ${counts[s] ?? 0}`}
          </button>
        ))}
      </div>

      <div className="card glass list-card">
        {shown.length ? (
          shown.map((rule) => {
            const color = categoryColor(rule.category);
            return (
              <button key={rule.row} type="button" className="tx rule" onClick={() => open(rule)}>
                <span className="tx-icon" style={{ background: `color-mix(in srgb, ${color} 18%, transparent)`, color }}>
                  {categoryGlyph(rule.category, rule.type)}
                </span>
                <span className="tx-main">
                  <span className="tx-title">{rule.merchant}</span>
                  <span className="tx-sub">
                    {rule.category || '—'}
                    {rule.subCategory ? ` › ${rule.subCategory}` : ''}
                  </span>
                </span>
                <span className="tx-right">
                  <span className={`badge ${rule.status === 'ACTIVE' ? 'saved' : rule.status === 'AMBIGUOUS' ? 'pending' : 'ignored'}`}>{rule.status}</span>
                  <span className="tx-time">{plural(rule.uses, 'use')}</span>
                </span>
              </button>
            );
          })
        ) : (
          <p className="empty">{rules.length ? 'Nothing matches.' : 'The bot hasn’t learned any merchants yet.'}</p>
        )}
      </div>

      {draft && editing && (
        <Sheet
          open
          title={editing.merchant}
          onClose={close}
          footer={
            <>
              {confirmDelete ? (
                <button className="btn danger" onClick={remove} disabled={!!busy} type="button">
                  <Icon name="trash" size={18} /> Forget for sure
                </button>
              ) : (
                <button className="btn ghost danger-text" onClick={() => setConfirmDelete(true)} disabled={!!busy} type="button">
                  <Icon name="trash" size={18} /> Forget
                </button>
              )}
              <span className="spacer" />
              <button className="btn primary" onClick={save} disabled={!!busy || !draft.category} type="button">
                <Icon name="check" size={18} /> Save
              </button>
            </>
          }
        >
          <div className="form">
            <p className="muted small">
              {editing.smsType} SMS · used {plural(editing.uses, 'time')} · last {editing.lastUsed || '—'} · from {editing.source || '—'}
            </p>
            <div className="seg" role="radiogroup" aria-label="Status">
              {(['ACTIVE', 'AMBIGUOUS', 'DISABLED'] as const).map((s) => (
                <button key={s} type="button" role="radio" aria-checked={draft.status === s} className={`seg-btn ${draft.status === s ? 'on' : ''}`} onClick={() => setDraft({ ...draft, status: s })}>
                  {s[0] + s.slice(1).toLowerCase()}
                </button>
              ))}
            </div>
            <p className="muted small">{STATUS_HELP[draft.status] ?? ''}</p>
            <div className="seg" role="radiogroup" aria-label="Type">
              {TX_TYPES.map((t) => (
                <button key={t} type="button" role="radio" aria-checked={type === t} className={`seg-btn ${type === t ? 'on ' + t.toLowerCase() : ''}`} onClick={() => setDraft({ ...draft, type: t, category: t === type ? draft.category : '', subCategory: t === type ? draft.subCategory : '' })}>
                  {t}
                </button>
              ))}
            </div>
            <div className="grid2">
              <label className="field">
                <span>Category</span>
                <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value, subCategory: '' })}>
                  <option value="">Choose…</option>
                  {catOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Sub category</span>
                <select value={draft.subCategory} onChange={(e) => setDraft({ ...draft, subCategory: e.target.value })} disabled={!subOptions.length}>
                  <option value="">{subOptions.length ? 'Choose…' : '—'}</option>
                  {subOptions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field">
              <span>Description used for new transactions</span>
              <input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
            </label>
          </div>
        </Sheet>
      )}
    </div>
  );
}

export function Memory() {
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Memory</p>
          <h1>What the bot remembers</h1>
        </div>
      </header>
      <MemoryView />
    </div>
  );
}
