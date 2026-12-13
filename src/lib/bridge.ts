/**
 * Talks to the Apps Script web app (apps-script/AppBridge.gs): the same AI that categorises your
 * bank SMS, and the Telegram cards. URL and secret live only in this browser's settings.
 */

import type { ReviewTx } from './model';

export interface BridgeConfig {
  url: string;
  secret: string;
}

export interface ReclassifyResult {
  id: string;
  tx?: ReviewTx;
  error?: string;
}

export function bridgeReady(cfg: BridgeConfig): boolean {
  return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(cfg.url.trim()) && !!cfg.secret.trim();
}

async function call<T>(cfg: BridgeConfig, action: string, payload: Record<string, unknown> = {}): Promise<T> {
  if (!bridgeReady(cfg)) throw new Error('Connect the Apps Script AI bridge in Settings first.');
  let response: Response;
  try {
    // text/plain keeps this a "simple" request, which Apps Script web apps accept from browsers.
    response = await fetch(cfg.url.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ etBridge: 1, secret: cfg.secret.trim(), action, ...payload }),
      redirect: 'follow'
    });
  } catch {
    throw new Error('Could not reach Apps Script. Check the web app URL and that it is deployed for “Anyone”.');
  }
  const text = await response.text();
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Apps Script answered with something other than the bridge. Did you add handleAppBridge_ to doPost and deploy a new version?');
  }
  // The SMS handler answers with { success, error } and never { ok }: the bridge lines are not live.
  if (data && typeof data === 'object' && !('ok' in data) && 'success' in data) {
    throw new Error(
      'Apps Script treated this as a bank SMS, so the bridge is not active in the deployed version. In Code.gs, put the two handleAppBridge_ lines right after “const rawBody = …” in doPost, save, then Deploy › Manage deployments › Edit › Version: New version › Deploy.'
    );
  }
  if (!data.ok) throw new Error(data.error || 'Apps Script returned an error.');
  return data as T;
}

export async function pingBridge(cfg: BridgeConfig): Promise<string> {
  const data = await call<{ message: string }>(cfg, 'ping');
  return data.message;
}

export async function reclassify(cfg: BridgeConfig, items: Array<{ id: string; comment: string }>): Promise<ReclassifyResult[]> {
  const data = await call<{ results: ReclassifyResult[] }>(cfg, 'reclassify', { items });
  return data.results;
}

/**
 * Demo mode stand-in for the AI: picks the category whose name best matches the comment.
 * Only used with sample data, so the flow can be tried without Apps Script.
 */
export async function demoReclassify(
  items: Array<{ id: string; comment: string; tx: ReviewTx | null }>,
  tree: Record<string, Array<{ name: string; subs: string[] }>>
): Promise<ReclassifyResult[]> {
  await new Promise((r) => setTimeout(r, 700));
  return items.map(({ id, comment, tx }) => {
    if (!tx) return { id, error: 'Has no transaction data.' };
    const words = comment.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2);
    let best = { score: 0, category: tx.category ?? '', sub: tx.sub_category ?? '' };
    for (const node of tree[String(tx.type || 'Expense')] ?? []) {
      for (const sub of node.subs.length ? node.subs : ['']) {
        const hay = `${node.name} ${sub}`.toLowerCase();
        const score = words.filter((w) => hay.includes(w.slice(0, 4))).length;
        if (score > best.score) best = { score, category: node.name, sub };
      }
    }
    return {
      id,
      tx: { ...tx, category: best.category, sub_category: best.sub, category_id: null, sub_category_id: null, description: comment || tx.description, confidence: best.score ? 93 : 60 }
    };
  });
}

/** Best effort: marks the Telegram cards of resolved items. Never throws. */
export async function syncCards(cfg: BridgeConfig, ids: string[]): Promise<number> {
  if (!bridgeReady(cfg) || !ids.length) return 0;
  try {
    const data = await call<{ updated: number }>(cfg, 'syncCards', { ids });
    return data.updated;
  } catch {
    return 0;
  }
}
