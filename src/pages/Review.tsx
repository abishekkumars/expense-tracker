import { useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { categoryColor, categoryGlyph } from '../components/palette';
import { TxForm } from '../components/TxForm';
import { dateTimeLabel, money } from '../lib/format';
import type { ReviewItem, TxInput } from '../lib/model';
import { reviewTxToInput } from '../lib/repo';
import { useStore } from '../store';

type Tab = 'pending' | 'history';

export function Review() {
  const { snapshot, run, busy } = useStore();
  const [tab, setTab] = useState<Tab>('pending');
  const [editing, setEditing] = useState<{ item: ReviewItem; mode: 'edit' | 'different'; initial: TxInput } | null>(null);
  const [showSms, setShowSms] = useState<Record<string, boolean>>({});

  const items = snapshot?.review ?? [];
  const pending = useMemo(() => items.filter((i) => i.status === 'PENDING' || i.status === 'SAVING').sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)), [items]);
  const history = useMemo(() => items.filter((i) => i.status !== 'PENDING' && i.status !== 'SAVING').sort((a, b) => (a.row < b.row ? 1 : -1)).slice(0, 100), [items]);
  const allTags = useMemo(() => [...new Set((snapshot?.txs ?? []).flatMap((t) => t.tags))].sort(), [snapshot]);

  const save = (item: ReviewItem, input: TxInput, edited: boolean) =>
    run('Saving', (repo, snap) => repo.reviewSave(snap.review.find((r) => r.id === item.id) ?? item, input, edited, snap), { success: `Saved ${item.id}. The Telegram card will say “already saved”.` });

  const list = tab === 'pending' ? pending : history;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Review queue</p>
          <h1>{pending.length ? `${pending.length} to review` : 'All caught up'}</h1>
        </div>
        <div className="seg compact" role="tablist">
          <button role="tab" aria-selected={tab === 'pending'} className={`seg-btn ${tab === 'pending' ? 'on' : ''}`} onClick={() => setTab('pending')} type="button">
            Pending{pending.length ? ` · ${pending.length}` : ''}
          </button>
          <button role="tab" aria-selected={tab === 'history'} className={`seg-btn ${tab === 'history' ? 'on' : ''}`} onClick={() => setTab('history')} type="button">
            History
          </button>
        </div>
      </header>

      {tab === 'pending' && !pending.length && (
        <div className="card glass empty-state">
          <Icon name="check" size={36} />
          <h2>Nothing waiting</h2>
          <p className="muted">When the AI is less than 90% sure about a bank SMS, it lands here (and on Telegram). Saved and ignored items move to History.</p>
        </div>
      )}

      <div className="review-list">
        {list.map((item) => {
          const tx = item.kind === 'duplicate_check' ? item.preview : item.tx;
          const input = reviewTxToInput(tx);
          const conf = item.confidence;
          const resolved = item.status !== 'PENDING';
          return (
            <article key={item.id + item.row} className={`review-card card glass ${resolved ? 'resolved' : ''}`}>
              <header className="rc-head">
                <span className="tx-icon" style={{ background: `color-mix(in srgb, ${categoryColor(input.category)} 18%, transparent)`, color: categoryColor(input.category) }}>
                  {categoryGlyph(input.category, input.type)}
                </span>
                <div className="rc-title">
                  <strong>{item.merchant || input.description || 'Bank transaction'}</strong>
                  <span className="muted small">
                    {dateTimeLabel(input.time)} · {input.account || item.smsAccount}
                  </span>
                </div>
                <div className="rc-amount">
                  <strong className={input.type.toLowerCase()}>{money(input.amount)}</strong>
                  <span className={`badge ${item.status.toLowerCase()}`}>{item.kind === 'duplicate_check' && !resolved ? 'Duplicate?' : item.status}</span>
                </div>
              </header>

              {item.kind === 'duplicate_check' ? (
                <div className="rc-body">
                  <p>
                    Looks like something you already entered{item.match?.sheet ? ` in ${item.match.sheet}` : ''}:
                  </p>
                  <ul className="match-list">
                    {(item.match?.rows ?? []).map((m, i) => (
                      <li key={i}>
                        <span className="muted">{m.time}</span> {m.description || '—'} <span className="muted">· {m.category}{m.subCategory ? ' / ' + m.subCategory : ''}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="rc-body">
                  <div className="rc-guess">
                    <span className="muted small">AI suggestion</span>
                    <span>
                      {input.category || '—'}
                      {input.subCategory ? ` › ${input.subCategory}` : ''}
                    </span>
                    {conf !== null && (
                      <span className={`conf ${conf >= 90 ? 'hi' : conf >= 75 ? 'mid' : 'lo'}`} title="AI confidence">
                        {conf}%
                      </span>
                    )}
                  </div>
                  {input.description && <p className="rc-desc">{input.description}</p>}
                </div>
              )}

              {item.rawSms && (
                <>
                  <button className="link small" onClick={() => setShowSms((s) => ({ ...s, [item.id]: !s[item.id] }))} type="button">
                    {showSms[item.id] ? 'Hide SMS' : 'Show SMS'}
                  </button>
                  {showSms[item.id] && <pre className="sms">{item.rawSms}</pre>}
                </>
              )}

              {resolved ? (
                <footer className="rc-foot muted small">
                  {item.resolution || (item.status === 'SAVED' ? 'Saved' : item.status === 'IGNORED' ? 'Not added' : item.status)}
                  {item.resolvedAt ? ` · ${item.resolvedAt}` : ''}
                  {item.resolvedBy ? ` · via ${item.resolvedBy}` : ''}
                </footer>
              ) : item.status === 'SAVING' ? (
                <footer className="rc-foot muted small">Being saved right now (Telegram or another device)…</footer>
              ) : item.kind === 'duplicate_check' ? (
                <footer className="rc-actions">
                  <button className="btn ghost" disabled={!!busy} onClick={() => run('Skipping', (repo) => repo.reviewSkipDuplicate(item), { success: 'Kept your entry; SMS not saved.' })} type="button">
                    Same — skip
                  </button>
                  <button className="btn primary" disabled={!!busy} onClick={() => setEditing({ item, mode: 'different', initial: input })} type="button">
                    Different — save…
                  </button>
                </footer>
              ) : (
                <footer className="rc-actions">
                  <button className="btn ghost" disabled={!!busy} onClick={() => run('Ignoring', (repo) => repo.reviewIgnore(item), { success: `Ignored ${item.id}` })} type="button">
                    Ignore
                  </button>
                  <button className="btn ghost" disabled={!!busy} onClick={() => setEditing({ item, mode: 'edit', initial: input })} type="button">
                    <Icon name="edit" size={16} /> Edit
                  </button>
                  <button className="btn primary" disabled={!!busy || !input.category} onClick={() => save(item, input, false)} type="button">
                    <Icon name="check" size={16} /> Save
                  </button>
                </footer>
              )}
            </article>
          );
        })}
      </div>

      {snapshot && editing && (
        <TxForm
          open
          title={editing.mode === 'different' ? 'Save as a separate transaction' : `Review ${editing.item.id}`}
          initial={editing.initial}
          categories={snapshot.categories}
          accounts={snapshot.accounts}
          allTags={allTags}
          lockBankFields
          busy={!!busy}
          saveLabel="Save"
          onClose={() => setEditing(null)}
          onSave={async (input) => {
            const item = editing.item;
            const ok =
              editing.mode === 'different'
                ? await run('Saving', (repo, snap) => repo.reviewSaveDifferent(item, input, snap), { success: 'Saved as a separate transaction' })
                : await save(item, input, true);
            if (ok) setEditing(null);
          }}
        >
          <p className="form-note muted">Date, amount and account come from the bank SMS, so they're locked. The merchant rule is learned when you save.</p>
        </TxForm>
      )}
    </div>
  );
}
