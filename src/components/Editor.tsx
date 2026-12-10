import { useCallback, useMemo, useState } from 'react';
import { nowString, zoneOffset } from '../lib/dates';
import type { Tx, TxInput } from '../lib/model';
import { txToInput, type DeletedRecord } from '../lib/repo';
import { useStore } from '../store';
import { TxForm } from './TxForm';

/** Add / edit / delete a transaction from any screen. Render `element` once in the page. */
export function useEditor() {
  const { snapshot, run, busy, repo } = useStore();
  const [state, setState] = useState<{ mode: 'add' | 'edit'; tx: Tx | null; initial: TxInput } | null>(null);

  const allTags = useMemo(() => [...new Set((snapshot?.txs ?? []).flatMap((t) => t.tags))].sort(), [snapshot]);

  const open = useCallback((tx: Tx) => setState({ mode: 'edit', tx, initial: txToInput(tx) }), []);

  const add = useCallback(() => {
    const lastAccount = snapshot?.txs.find((t) => t.type === 'Expense')?.account ?? snapshot?.accounts[0]?.name ?? '';
    setState({
      mode: 'add',
      tx: null,
      initial: { time: nowString(), timezone: zoneOffset(), type: 'Expense', category: '', subCategory: '', account: lastAccount, currency: 'INR', amount: 0, tags: [], description: '' }
    });
  }, [snapshot]);

  const close = useCallback(() => setState(null), []);

  const onDelete = async () => {
    const tx = state?.tx;
    if (!tx || !repo) return;
    const ok = await run('Deleting', (r, snap) => r.deleteTx(tx, snap), {
      success: 'Deleted. A copy is kept in the Deleted tab.',
      undo: (record: DeletedRecord) => () => repo.undoDelete(record)
    });
    if (ok) close();
  };

  const onSave = async (input: TxInput) => {
    if (!state) return;
    const ok =
      state.mode === 'add'
        ? await run('Adding', (r, snap) => r.addTx(input, snap), { success: 'Added to your sheet' })
        : await run('Saving', (r, snap) => r.updateTx(state.tx!, input, snap), { success: 'Saved to your sheet' });
    if (ok) close();
  };

  const element =
    snapshot && state ? (
      <TxForm
        open
        title={state.mode === 'add' ? 'Add transaction' : 'Edit transaction'}
        initial={state.initial}
        categories={snapshot.categories}
        accounts={snapshot.accounts}
        allTags={allTags}
        busy={!!busy}
        saveLabel={state.mode === 'add' ? 'Add' : 'Save'}
        onClose={close}
        onDelete={state.mode === 'edit' ? onDelete : undefined}
        onSave={onSave}
      >
        {state.tx && (
          <p className="form-note muted">
            Row {state.tx.row} of “{state.tx.tab}”{state.tx.source ? ` · from ${state.tx.source}` : ''}
          </p>
        )}
      </TxForm>
    ) : null;

  return { open, add, element };
}
