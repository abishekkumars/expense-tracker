import { todayString } from '../lib/dates';
import { dayLabel, money, timeLabel } from '../lib/format';
import type { Tx } from '../lib/model';
import { Icon } from './Icon';
import { categoryColor, categoryGlyph } from './palette';

export function TxRow({ tx, onOpen }: { tx: Tx; onOpen?: (tx: Tx) => void }) {
  const color = categoryColor(tx.category);
  const sign = tx.type === 'Income' ? '+' : tx.type === 'Transfer' ? '' : '−';
  return (
    <button className="tx" onClick={() => onOpen?.(tx)} type="button">
      <span className="tx-icon" style={{ background: `color-mix(in srgb, ${color} 18%, transparent)`, color }}>
        {categoryGlyph(tx.category, tx.type)}
      </span>
      <span className="tx-main">
        <span className="tx-title">{tx.description || tx.subCategory || tx.category || 'Untitled'}</span>
        <span className="tx-sub">
          {tx.subCategory || tx.category || tx.type}
          {' · '}
          {tx.type === 'Transfer' && tx.account2 ? `${tx.account} → ${tx.account2}` : tx.account}
          {tx.tags.length ? <span className="tx-tags">{tx.tags.map((t) => ` #${t}`).join('')}</span> : null}
        </span>
      </span>
      <span className="tx-right">
        <span className={`tx-amt ${tx.type.toLowerCase()}`}>
          {sign}
          {money(tx.amount)}
        </span>
        <span className="tx-time">{timeLabel(tx.time)}</span>
      </span>
    </button>
  );
}

export function TxList({ txs, onOpen, limit, empty, onMore }: { txs: Tx[]; onOpen?: (tx: Tx) => void; limit?: number; empty?: string; onMore?: () => void }) {
  const shown = limit ? txs.slice(0, limit) : txs;
  if (!shown.length) return <p className="empty">{empty ?? 'No transactions.'}</p>;

  const year = +todayString().slice(0, 4);
  const groups: Array<{ day: string; items: Tx[]; spent: number }> = [];
  for (const tx of shown) {
    const day = tx.time.slice(0, 10);
    let g = groups[groups.length - 1];
    if (!g || g.day !== day) {
      g = { day, items: [], spent: 0 };
      groups.push(g);
    }
    g.items.push(tx);
    if (tx.type === 'Expense') g.spent += tx.amount;
  }

  // Sorted by amount, days interleave: only group when the list is in date order.
  const dateOrdered = groups.length <= new Set(groups.map((g) => g.day)).size;

  if (!dateOrdered) {
    return (
      <div className="txlist">
        {shown.map((tx) => (
          <TxRow key={tx.key} tx={tx} onOpen={onOpen} />
        ))}
      </div>
    );
  }

  return (
    <div className="txlist">
      {groups.map((g) => (
        <section key={g.day} className="txday">
          <header>
            <span>{g.day === todayString() ? 'Today' : dayLabel(g.day, year)}</span>
            {g.spent > 0 && <span className="muted">{money(g.spent)}</span>}
          </header>
          {g.items.map((tx) => (
            <TxRow key={tx.key} tx={tx} onOpen={onOpen} />
          ))}
        </section>
      ))}
      {limit && txs.length > limit ? (
        onMore ? (
          <button className="more-btn" onClick={onMore} type="button">
            See all {txs.length.toLocaleString()} transactions <Icon name="right" size={16} />
          </button>
        ) : (
          <p className="more muted">{txs.length - limit} more</p>
        )
      ) : null}
    </div>
  );
}
