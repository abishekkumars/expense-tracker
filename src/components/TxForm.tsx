import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { parseWall, toWallString } from '../lib/dates';
import type { Account, CategoryTree, TxInput } from '../lib/model';
import { TX_TYPES, type TxType } from '../lib/schema';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

interface Props {
  open: boolean;
  title: string;
  initial: TxInput | null;
  categories: CategoryTree;
  accounts: Account[];
  allTags: string[];
  saveLabel?: string;
  /** Lock date, amount and account (review items: those come from the bank SMS). */
  lockBankFields?: boolean;
  busy?: boolean;
  onClose: () => void;
  onSave: (input: TxInput) => void;
  onDelete?: () => void;
  children?: ReactNode;
}

const toLocalInput = (wall: string) => wall.replace(' ', 'T');
const fromLocalInput = (value: string) => toWallString(value.replace('T', ' ')) ?? '';

export function TxForm({ open, title, initial, categories, accounts, allTags, saveLabel = 'Save', lockBankFields, busy, onClose, onSave, onDelete, children }: Props) {
  const [form, setForm] = useState<TxInput | null>(initial);
  const [tagDraft, setTagDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [touched, setTouched] = useState(false);
  const [amountText, setAmountText] = useState('');

  useEffect(() => {
    setForm(initial);
    setAmountText(initial && initial.amount ? String(initial.amount) : '');
    setTagDraft('');
    setConfirmDelete(false);
    setTouched(false);
  }, [initial, open]);

  const type = (TX_TYPES.includes(form?.type as TxType) ? form?.type : 'Expense') as TxType;
  const tree = categories[type];
  const node = useMemo(() => tree.find((n) => n.name === form?.category), [tree, form?.category]);

  if (!form) return null;

  const set = (patch: Partial<TxInput>) => setForm((f) => (f ? { ...f, ...patch } : f));

  const addTag = (raw: string) => {
    const parts = raw.split(/[,;]/).map((t) => t.trim().replace(/^#/, '')).filter(Boolean);
    if (!parts.length) return;
    set({ tags: [...form.tags, ...parts.filter((p) => !form.tags.includes(p))] });
    setTagDraft('');
  };

  const errors: string[] = [];
  if (!(form.amount > 0)) errors.push('Enter an amount above 0.');
  if (!parseWall(form.time)) errors.push('Enter a valid date and time.');
  if (!form.account.trim()) errors.push('Choose an account.');
  if (type !== 'Transfer' && !form.category) errors.push('Choose a category.');
  if (type === 'Transfer' && !(form.account2 ?? '').trim()) errors.push('Choose the account the money went to.');

  const submit = () => {
    setTouched(true);
    if (errors.length) return;
    const tags = tagDraft.trim() ? [...form.tags, ...tagDraft.split(/[,;]/).map((t) => t.trim().replace(/^#/, '')).filter(Boolean)] : form.tags;
    onSave({
      ...form,
      tags,
      account2Amount: type === 'Transfer' ? (form.account2Amount ?? form.amount) : null,
      account2: type === 'Transfer' ? form.account2 : '',
      account2Currency: type === 'Transfer' ? form.account2Currency || form.currency : ''
    });
  };

  const categoryOptions = tree.map((n) => n.name);
  if (form.category && !categoryOptions.includes(form.category)) categoryOptions.unshift(form.category);
  const subOptions = node ? [...node.subs] : [];
  if (form.subCategory && !subOptions.includes(form.subCategory)) subOptions.unshift(form.subCategory);

  return (
    <Sheet
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          {onDelete &&
            (confirmDelete ? (
              <button className="btn danger" onClick={onDelete} disabled={busy} type="button">
                <Icon name="trash" size={18} /> Delete for sure
              </button>
            ) : (
              <button className="btn ghost danger-text" onClick={() => setConfirmDelete(true)} disabled={busy} type="button">
                <Icon name="trash" size={18} /> Delete
              </button>
            ))}
          <span className="spacer" />
          <button className="btn ghost" onClick={onClose} type="button">
            Cancel
          </button>
          <button className="btn primary" onClick={submit} disabled={busy} type="button">
            <Icon name="check" size={18} /> {busy ? 'Saving…' : saveLabel}
          </button>
        </>
      }
    >
      {children}
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="seg" role="radiogroup" aria-label="Type">
          {TX_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={type === t}
              className={`seg-btn ${type === t ? 'on ' + t.toLowerCase() : ''}`}
              onClick={() => set({ type: t, category: t === type ? form.category : '', subCategory: t === type ? form.subCategory : '' })}
            >
              {t}
            </button>
          ))}
        </div>

        <label className="field amount-field">
          <span>Amount</span>
          <input
            id="tx-amount"
            inputMode="decimal"
            value={amountText}
            placeholder="0"
            disabled={lockBankFields}
            onChange={(e) => {
              const v = e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
              setAmountText(v);
              set({ amount: v === '' || v === '.' ? 0 : Number(v) });
            }}
          />
        </label>

        <div className="grid2">
          <label className="field">
            <span>Date and time</span>
            <input id="tx-time" type="datetime-local" step={1} value={toLocalInput(form.time)} disabled={lockBankFields} onChange={(e) => set({ time: fromLocalInput(e.target.value) || form.time })} />
          </label>
          <label className="field">
            <span>{type === 'Transfer' ? 'From account' : 'Account'}</span>
            <input id="tx-account" list="tx-accounts" value={form.account} disabled={lockBankFields} onChange={(e) => set({ account: e.target.value })} autoComplete="off" />
          </label>
        </div>

        {type === 'Transfer' && (
          <div className="grid2">
            <label className="field">
              <span>To account</span>
              <input id="tx-account2" list="tx-accounts" value={form.account2 ?? ''} onChange={(e) => set({ account2: e.target.value })} autoComplete="off" />
            </label>
            <label className="field">
              <span>Amount received</span>
              <input
                id="tx-account2-amount"
                inputMode="decimal"
                value={form.account2Amount ?? ''}
                placeholder={String(form.amount || '')}
                onChange={(e) => set({ account2Amount: e.target.value === '' ? null : Number(e.target.value.replace(/[^\d.]/g, '')) })}
              />
            </label>
          </div>
        )}
        <datalist id="tx-accounts">
          {accounts.map((a) => (
            <option key={a.name} value={a.name} />
          ))}
        </datalist>

        <div className="grid2">
          <label className="field">
            <span>Category</span>
            <select id="tx-category" value={form.category} onChange={(e) => set({ category: e.target.value, subCategory: '' })}>
              <option value="">Choose…</option>
              {categoryOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Sub category</span>
            <select id="tx-subcategory" value={form.subCategory} onChange={(e) => set({ subCategory: e.target.value })} disabled={!subOptions.length}>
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
          <span>Description</span>
          <input id="tx-description" value={form.description} onChange={(e) => set({ description: e.target.value })} placeholder="What was it for?" />
        </label>

        <div className="field">
          <span>Tags</span>
          <div className="tag-input">
            {form.tags.map((t) => (
              <span className="chip on" key={t}>
                #{t}
                <button type="button" aria-label={`Remove tag ${t}`} onClick={() => set({ tags: form.tags.filter((x) => x !== t) })}>
                  <Icon name="x" size={14} />
                </button>
              </span>
            ))}
            <input
              id="tx-tags"
              list="tx-tag-list"
              value={tagDraft}
              placeholder={form.tags.length ? 'Add tag' : 'e.g. trip, office'}
              onChange={(e) => {
                if (/[,;]$/.test(e.target.value)) addTag(e.target.value);
                else setTagDraft(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addTag(tagDraft);
                } else if (e.key === 'Backspace' && !tagDraft && form.tags.length) {
                  set({ tags: form.tags.slice(0, -1) });
                }
              }}
              onBlur={() => addTag(tagDraft)}
            />
          </div>
          <datalist id="tx-tag-list">
            {allTags.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </div>

        {touched && errors.length > 0 && (
          <ul className="form-errors" role="alert">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
