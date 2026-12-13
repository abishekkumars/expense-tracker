import { useMemo, useState } from 'react';
import { CategoryPicker } from '../components/CategoryPicker';
import { Icon } from '../components/Icon';
import { categoryColor, categoryGlyph } from '../components/palette';
import { Sheet } from '../components/Sheet';
import { TxForm } from '../components/TxForm';
import { bridgeReady, demoReclassify, reclassify, syncCards } from '../lib/bridge';
import { dateTimeLabel, money, plural } from '../lib/format';
import type { ReviewItem, ReviewTx, TxInput } from '../lib/model';
import { reviewTxToInput } from '../lib/repo';
import { useStore } from '../store';
import { MemoryView } from './Memory';

type Tab = 'pending' | 'history' | 'memory';

interface Suggestion {
  item: ReviewItem;
  comment: string;
  tx?: ReviewTx;
  input?: TxInput;
  error?: string;
  include: boolean;
}

interface Confirm {
  action: 'save' | 'ignore' | 'skip';
  items: Array<{ item: ReviewItem; input: TxInput; edited: boolean }>;
}

export function Review() {
  const { snapshot, run, busy, settings, toast } = useStore();
  const [tab, setTab] = useState<Tab>('pending');
  const [editing, setEditing] = useState<{ item: ReviewItem; mode: 'edit' | 'different'; initial: TxInput } | null>(null);
  const [showSms, setShowSms] = useState<Record<string, boolean>>({});
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [askOne, setAskOne] = useState<{ item: ReviewItem; comment: string } | null>(null);

  const bridge = { url: settings.bridgeUrl, secret: settings.bridgeSecret };
  const aiReady = settings.demo || bridgeReady(bridge);

  const items = snapshot?.review ?? [];
  const pending = useMemo(() => items.filter((i) => i.status === 'PENDING' || i.status === 'SAVING').sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)), [items]);
  const history = useMemo(() => items.filter((i) => i.status !== 'PENDING' && i.status !== 'SAVING').sort((a, b) => (a.row < b.row ? 1 : -1)).slice(0, 100), [items]);
  const allTags = useMemo(() => [...new Set((snapshot?.txs ?? []).flatMap((t) => t.tags))].sort(), [snapshot]);
  const selectable = pending.filter((i) => i.status === 'PENDING' && i.kind === 'review');
  const selectedIds = Object.keys(selected);

  const fresh = (snap: { review: ReviewItem[] }, item: ReviewItem) => snap.review.find((r) => r.id === item.id) ?? item;
  const tellTelegram = (ids: string[]) => {
    if (!settings.demo) void syncCards(bridge, ids);
  };

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = { ...s };
      if (id in next) delete next[id];
      else next[id] = '';
      return next;
    });

  const exitSelect = () => {
    setSelecting(false);
    setSelected({});
  };

  /* ---------- actions ---------- */

  const doConfirm = async () => {
    if (!confirm) return;
    const { action, items: list } = confirm;
    const ok = await run(
      action === 'save' ? 'Saving' : action === 'ignore' ? 'Ignoring' : 'Skipping',
      async (repo, snap) => {
        const tabs = new Set<string>();
        const failed: string[] = [];
        for (const { item, input, edited } of list) {
          try {
            if (action === 'save') tabs.add(await repo.reviewSave(fresh(snap, item), input, edited, snap));
            else if (action === 'ignore') await repo.reviewIgnore(fresh(snap, item));
            else await repo.reviewSkipDuplicate(fresh(snap, item));
          } catch (e) {
            failed.push(`${item.id}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
        if (failed.length === list.length) throw new Error(failed.join('\n'));
        return { tabs: [...tabs], failed, ids: list.map((l) => l.item.id) };
      },
      {
        success: (r) =>
          (action === 'save'
            ? `Saved ${plural(list.length - r.failed.length, 'transaction')} to ${r.tabs.join(', ')} ✓`
            : action === 'ignore'
              ? `Ignored ${plural(list.length - r.failed.length, 'item')}. Not added to your expenses.`
              : 'Kept your existing entry. The SMS was not saved.') + (r.failed.length ? ` · ${r.failed.length} failed: ${r.failed.join('; ')}` : ''),
        after: (r) => tellTelegram(r.ids)
      }
    );
    if (ok) {
      setConfirm(null);
      exitSelect();
    }
  };

  const askAi = async () => {
    const chosen = selectable.filter((i) => i.id in selected);
    if (!chosen.length) return;
    const missing = chosen.filter((i) => !selected[i.id].trim());
    if (missing.length) {
      toast(`Add a comment for ${missing.map((m) => m.id).join(', ')} so the AI knows what it was.`, 'error');
      return;
    }
    await runAi(chosen.map((item) => ({ item, comment: selected[item.id].trim() })));
  };

  /** Sends items with their comments to the AI and opens the check-and-confirm sheet. */
  const runAi = async (chosen: Array<{ item: ReviewItem; comment: string }>): Promise<boolean> => {
    setAsking(true);
    try {
      const payload = chosen.map(({ item, comment }) => ({ id: item.id, comment, tx: item.tx }));
      const results = settings.demo && snapshot ? await demoReclassify(payload, snapshot.categories) : await reclassify(bridge, payload);
      setSuggestions(
        chosen.map(({ item, comment }) => {
          const r = results.find((x) => x.id === item.id);
          const tx = r?.tx;
          return {
            item,
            comment,
            tx,
            input: tx ? lockBankFields(reviewTxToInput(tx), reviewTxToInput(item.tx)) : undefined,
            error: r?.error ?? (tx ? undefined : 'No answer from the AI.'),
            include: !!tx
          };
        })
      );
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
      return false;
    } finally {
      setAsking(false);
    }
  };

  const askSingle = async () => {
    if (!askOne || !askOne.comment.trim()) return;
    if (await runAi([{ item: askOne.item, comment: askOne.comment.trim() }])) setAskOne(null);
  };

  const saveSuggestions = async () => {
    if (!suggestions) return;
    const chosen = suggestions.filter((s) => s.include && s.input && s.input.category);
    const ok = await run(
      `Saving ${chosen.length}`,
      async (repo, snap) => {
        const tabs = new Set<string>();
        const failed: string[] = [];
        for (const s of chosen) {
          try {
            tabs.add(await repo.reviewSave(fresh(snap, s.item), s.input!, true, snap, s.tx));
          } catch (e) {
            failed.push(`${s.item.id}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
        if (failed.length === chosen.length) throw new Error(failed.join('\n'));
        return { tabs: [...tabs], failed, ids: chosen.map((c) => c.item.id) };
      },
      {
        success: (r) => `Saved ${plural(chosen.length - r.failed.length, 'transaction')} to ${r.tabs.join(', ')} ✓${r.failed.length ? ` · ${r.failed.length} failed` : ''}`,
        after: (r) => tellTelegram(r.ids)
      }
    );
    if (ok) {
      setSuggestions(null);
      exitSelect();
    }
  };

  const list = tab === 'pending' ? pending : history;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Review queue</p>
          <h1>{tab === 'memory' ? 'Memory' : pending.length ? `${pending.length} to review` : 'All caught up'}</h1>
        </div>
        <div className="seg compact" role="tablist">
          <button role="tab" aria-selected={tab === 'pending'} className={`seg-btn ${tab === 'pending' ? 'on' : ''}`} onClick={() => setTab('pending')} type="button">
            Pending{pending.length ? ` · ${pending.length}` : ''}
          </button>
          <button role="tab" aria-selected={tab === 'history'} className={`seg-btn ${tab === 'history' ? 'on' : ''}`} onClick={() => setTab('history')} type="button">
            History
          </button>
          <button role="tab" aria-selected={tab === 'memory'} className={`seg-btn mobile-only ${tab === 'memory' ? 'on' : ''}`} onClick={() => setTab('memory')} type="button">
            Memory
          </button>
        </div>
      </header>

      {tab === 'memory' ? (
        <MemoryView />
      ) : (
        <>
          {tab === 'pending' && selectable.length > 0 && (
            <div className="review-tools">
              {selecting ? (
                <>
                  <button className="btn ghost small" onClick={() => setSelected(Object.fromEntries(selectable.map((i) => [i.id, selected[i.id] ?? ''])))} type="button">
                    Select all
                  </button>
                  <span className="muted small">{selectedIds.length ? `${selectedIds.length} selected` : 'Tap cards to select'}</span>
                  <span className="spacer" />
                  <button className="btn ghost small" onClick={exitSelect} type="button">
                    Done
                  </button>
                </>
              ) : (
                <>
                  <span className="muted small">Select several to comment, ask the AI, then confirm.</span>
                  <span className="spacer" />
                  <button className="btn ghost small" onClick={() => setSelecting(true)} type="button">
                    <Icon name="check" size={16} /> Select
                  </button>
                </>
              )}
            </div>
          )}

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
              const canSelect = selecting && item.status === 'PENDING' && item.kind === 'review';
              const isSelected = item.id in selected;
              const color = categoryColor(input.category);
              return (
                <article
                  key={item.id + item.row}
                  className={`review-card card glass ${resolved ? 'resolved' : ''} ${canSelect ? 'selectable' : ''} ${isSelected ? 'selected' : ''}`}
                  onClick={canSelect ? (e) => !(e.target as HTMLElement).closest('textarea,button,a') && toggle(item.id) : undefined}
                >
                  <header className="rc-head">
                    {canSelect ? (
                      <span className={`check ${isSelected ? 'on' : ''}`} aria-hidden="true">
                        {isSelected && <Icon name="check" size={16} />}
                      </span>
                    ) : (
                      <span className="tx-icon" style={{ background: `color-mix(in srgb, ${color} 18%, transparent)`, color }}>
                        {categoryGlyph(input.category, input.type)}
                      </span>
                    )}
                    <div className="rc-title">
                      <strong>{item.merchant || input.description || 'Bank transaction'}</strong>
                      <span className="rc-meta">{dateTimeLabel(input.time)}</span>
                      <span className="rc-meta">
                        {input.account || '—'}
                        {item.smsAccount ? ` · ${item.smsAccount}` : ''}
                      </span>
                    </div>
                    <div className="rc-amount">
                      <strong className={input.type.toLowerCase()}>{money(input.amount)}</strong>
                      <span className={`badge ${item.status.toLowerCase()}`}>{item.kind === 'duplicate_check' && !resolved ? 'Duplicate?' : item.status}</span>
                    </div>
                  </header>

                  {item.kind === 'duplicate_check' ? (
                    <div className="rc-body">
                      <p className="small">Looks like something you already entered{item.match?.sheet ? ` in ${item.match.sheet}` : ''}:</p>
                      <ul className="match-list">
                        {(item.match?.rows ?? []).map((m, i) => (
                          <li key={i}>
                            <span className="muted">{m.time}</span> {m.description || '—'}{' '}
                            <span className="muted">
                              · {m.category}
                              {m.subCategory ? ' / ' + m.subCategory : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <div className="rc-body">
                      <div className="rc-guess">
                        <span className="rc-guess-label muted small">{item.edited ? 'Your category' : 'AI suggestion'}</span>
                        <span className="rc-guess-value">
                          {input.category || '—'}
                          {input.subCategory ? ` › ${input.subCategory}` : ''}
                        </span>
                        {conf !== null && !item.edited && (
                          <span className={`conf ${conf >= 90 ? 'hi' : conf >= 75 ? 'mid' : 'lo'}`} title="AI confidence">
                            {conf}%
                          </span>
                        )}
                      </div>
                      {input.description && <p className="rc-desc">{input.description}</p>}
                    </div>
                  )}

                  {canSelect && isSelected && (
                    <label className="field rc-comment">
                      <span>Comment for the AI</span>
                      <textarea
                        rows={2}
                        value={selected[item.id]}
                        placeholder="What was it? e.g. blood test for mom, auto fare to office"
                        onChange={(e) => setSelected((s) => ({ ...s, [item.id]: e.target.value }))}
                      />
                    </label>
                  )}

                  {item.rawSms && !canSelect && (
                    <>
                      <button className="link small rc-sms-toggle" onClick={() => setShowSms((s) => ({ ...s, [item.id]: !s[item.id] }))} type="button">
                        {showSms[item.id] ? 'Hide SMS' : 'Show SMS'}
                      </button>
                      {showSms[item.id] && <pre className="sms">{item.rawSms}</pre>}
                    </>
                  )}

                  {canSelect ? null : resolved ? (
                    <footer className="rc-foot muted small">
                      {item.resolution || (item.status === 'SAVED' ? 'Saved' : item.status === 'IGNORED' ? 'Not added' : item.status)}
                      {item.resolvedAt ? ` · ${item.resolvedAt}` : ''}
                      {item.resolvedBy ? ` · via ${item.resolvedBy}` : ''}
                    </footer>
                  ) : item.status === 'SAVING' ? (
                    <footer className="rc-foot muted small">Being saved right now (Telegram or another device)…</footer>
                  ) : item.kind === 'duplicate_check' ? (
                    <footer className="rc-actions two">
                      <button className="btn ghost" disabled={!!busy} onClick={() => setConfirm({ action: 'skip', items: [{ item, input, edited: false }] })} type="button">
                        Same — skip
                      </button>
                      <button className="btn primary" disabled={!!busy} onClick={() => setEditing({ item, mode: 'different', initial: input })} type="button">
                        Different — save…
                      </button>
                    </footer>
                  ) : (
                    <footer className="rc-actions">
                      <button className="btn ghost" disabled={!!busy} onClick={() => setConfirm({ action: 'ignore', items: [{ item, input, edited: false }] })} type="button">
                        Ignore
                      </button>
                      <button className="btn ghost" disabled={!!busy} onClick={() => setEditing({ item, mode: 'edit', initial: input })} type="button">
                        <Icon name="edit" size={16} /> Edit
                      </button>
                      <button
                        className="btn ghost ai-btn"
                        disabled={!!busy || asking || !aiReady}
                        title={aiReady ? 'Tell the AI what it was and get a new category' : 'Connect the AI bridge in Settings'}
                        onClick={() => setAskOne({ item, comment: '' })}
                        type="button"
                      >
                        <Icon name="sparkle" size={16} /> Ask AI
                      </button>
                      <button className="btn primary" disabled={!!busy || !input.category} onClick={() => setConfirm({ action: 'save', items: [{ item, input, edited: false }] })} type="button">
                        <Icon name="check" size={16} /> Save
                      </button>
                    </footer>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}

      {selecting && selectedIds.length > 0 && tab === 'pending' && (
        <div className="bulk-bar glass">
          <span className="bulk-count">{selectedIds.length}</span>
          <button
            className="btn ghost small"
            disabled={!!busy || asking}
            onClick={() => setConfirm({ action: 'ignore', items: selectable.filter((i) => i.id in selected).map((item) => ({ item, input: reviewTxToInput(item.tx), edited: false })) })}
            type="button"
          >
            Ignore
          </button>
          <button
            className="btn ghost small"
            disabled={!!busy || asking}
            onClick={() =>
              setConfirm({
                action: 'save',
                items: selectable.filter((i) => i.id in selected && reviewTxToInput(i.tx).category).map((item) => ({ item, input: reviewTxToInput(item.tx), edited: false }))
              })
            }
            type="button"
          >
            Save as is
          </button>
          <button className="btn primary small" disabled={!!busy || asking || !aiReady} onClick={askAi} type="button" title={aiReady ? '' : 'Connect the AI bridge in Settings'}>
            <Icon name="sparkle" size={16} /> {asking ? 'Asking…' : 'Ask AI'}
          </button>
        </div>
      )}
      {selecting && !aiReady && tab === 'pending' && <p className="hint">To ask the AI, connect the Apps Script bridge in Settings › AI bridge.</p>}

      {/* Confirm save / ignore / skip */}
      {confirm && (
        <Sheet
          open
          title={confirm.action === 'save' ? `Save ${plural(confirm.items.length, 'transaction')}?` : confirm.action === 'ignore' ? `Ignore ${plural(confirm.items.length, 'item')}?` : 'Same as your entry?'}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <span className="spacer" />
              <button className="btn ghost" onClick={() => setConfirm(null)} type="button">
                Cancel
              </button>
              <button className={`btn ${confirm.action === 'ignore' ? 'danger' : 'primary'}`} onClick={doConfirm} disabled={!!busy} type="button">
                <Icon name="check" size={18} /> {confirm.action === 'save' ? 'Confirm save' : confirm.action === 'ignore' ? 'Ignore' : 'Skip SMS'}
              </button>
            </>
          }
        >
          <ul className="confirm-list">
            {confirm.items.map(({ item, input }) => (
              <li key={item.id}>
                <div>
                  <strong>{item.merchant || input.description || item.id}</strong>
                  <span className="muted small">
                    {dateTimeLabel(input.time)} · {input.account}
                  </span>
                  {confirm.action === 'save' && (
                    <span className="small">
                      {input.category}
                      {input.subCategory ? ` › ${input.subCategory}` : ''}
                      {input.description ? ` · “${input.description}”` : ''}
                    </span>
                  )}
                </div>
                <strong className={input.type.toLowerCase()}>{money(input.amount)}</strong>
              </li>
            ))}
          </ul>
          <p className="muted small">
            {confirm.action === 'save'
              ? 'Adds them to the month tab, marks them Saved in the Review tab and remembers the merchant.'
              : confirm.action === 'ignore'
                ? 'They will not be added to your expenses.'
                : 'Keeps the entry you already made; the SMS is not saved again.'}
            {bridgeReady(bridge) ? ' The Telegram card is updated too.' : ''}
          </p>
        </Sheet>
      )}

      {/* Ask AI about one item */}
      {askOne && (
        <Sheet
          open
          dialog
          title="Ask AI"
          onClose={() => setAskOne(null)}
          footer={
            <>
              <span className="spacer" />
              <button className="btn ghost" onClick={() => setAskOne(null)} type="button">
                Cancel
              </button>
              <button className="btn primary" onClick={askSingle} disabled={asking || !askOne.comment.trim()} type="button">
                <Icon name="sparkle" size={16} /> {asking ? 'Asking…' : 'Ask AI'}
              </button>
            </>
          }
        >
          <div className="ask-one-head">
            <div>
              <strong>{askOne.item.merchant || reviewTxToInput(askOne.item.tx).description || askOne.item.id}</strong>
              <span className="muted small">
                {dateTimeLabel(reviewTxToInput(askOne.item.tx).time)} · {reviewTxToInput(askOne.item.tx).account}
              </span>
            </div>
            <strong>{money(reviewTxToInput(askOne.item.tx).amount)}</strong>
          </div>
          <label className="field">
            <span>What was it?</span>
            <textarea
              rows={3}
              value={askOne.comment}
              placeholder="e.g. petrol for bike, blood test for mom, auto fare"
              onChange={(e) => setAskOne({ ...askOne, comment: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void askSingle();
                }
              }}
            />
          </label>
          <p className="muted small">The AI picks a category from your comment. You can change it before anything is saved; date, amount and account stay as in the SMS.</p>
        </Sheet>
      )}

      {/* AI suggestions to confirm */}
      {suggestions && snapshot && (
        <Sheet
          open
          wide
          title="Check the AI’s categories"
          onClose={() => setSuggestions(null)}
          footer={
            <>
              <span className="muted small">{plural(suggestions.filter((s) => s.include && s.input?.category).length, 'item')} to save</span>
              <span className="spacer" />
              <button className="btn ghost" onClick={() => setSuggestions(null)} type="button">
                Cancel
              </button>
              <button className="btn primary" onClick={saveSuggestions} disabled={!!busy || !suggestions.some((s) => s.include && s.input?.category)} type="button">
                <Icon name="check" size={18} /> Confirm & save
              </button>
            </>
          }
        >
          <ul className="suggest-list">
            {suggestions.map((s, i) => {
              const update = (patch: Partial<Suggestion>) => setSuggestions((list) => list!.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              const conf = s.tx?.confidence;
              return (
                <li key={s.item.id} className={s.include ? '' : 'off'}>
                  <div className="sg-head">
                    <label className="sg-check">
                      <input type="checkbox" checked={s.include} disabled={!s.input} onChange={(e) => update({ include: e.target.checked })} />
                      <strong>{s.item.merchant || s.item.id}</strong>
                    </label>
                    <strong className="sg-amount">{money(s.input?.amount ?? reviewTxToInput(s.item.tx).amount)}</strong>
                  </div>
                  <p className="muted small">“{s.comment}”</p>
                  {s.error ? (
                    <p className="hint warn">{s.error}</p>
                  ) : s.input ? (
                    <>
                      <div className="sg-ai">
                        <Icon name="sparkle" size={14} />
                        <span className="small">AI says</span>
                        {typeof conf === 'number' && <span className={`conf ${conf >= 90 ? 'hi' : conf >= 75 ? 'mid' : 'lo'}`}>{conf}%</span>}
                      </div>
                      <CategoryPicker tree={snapshot.categories} type={s.input.type} category={s.input.category} subCategory={s.input.subCategory} compact onChange={(category, subCategory) => update({ input: { ...s.input!, category, subCategory } })} />
                      <input className="sg-desc" value={s.input.description} onChange={(e) => update({ input: { ...s.input!, description: e.target.value } })} aria-label="Description" />
                    </>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Sheet>
      )}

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
          saveLabel={editing.mode === 'different' ? 'Save' : 'Next'}
          onClose={() => setEditing(null)}
          onSave={async (input) => {
            const item = editing.item;
            if (editing.mode === 'different') {
              const ok = await run('Saving', (repo, snap) => repo.reviewSaveDifferent(fresh(snap, item), input, snap), {
                success: (tab: string) => `Saved to ${tab} as a separate transaction ✓`,
                after: () => tellTelegram([item.id])
              });
              if (ok) setEditing(null);
            } else {
              setEditing(null);
              setConfirm({ action: 'save', items: [{ item, input, edited: true }] });
            }
          }}
        >
          <p className="form-note muted">Date, amount and account come from the bank SMS, so they're locked. You'll confirm before it is saved.</p>
        </TxForm>
      )}
    </div>
  );
}

/** The AI may only change the category and description: date, amount and account stay from the SMS. */
function lockBankFields(ai: TxInput, original: TxInput): TxInput {
  return { ...ai, time: original.time, amount: original.amount, account: original.account, currency: original.currency, type: ai.type || original.type };
}
