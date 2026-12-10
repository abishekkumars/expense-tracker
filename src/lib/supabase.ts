/**
 * Reads categories and accounts from the ezBookkeeping database in Supabase (read-only), the same
 * tables and columns the Apps Script bot uses, and turns them into Categories / Accounts tab rows.
 *
 * The URL and key stay in this browser (Settings). They are never committed or sent anywhere else.
 */

export interface SupabaseConfig {
  url: string;
  key: string;
  email: string;
}

async function get(cfg: SupabaseConfig, path: string): Promise<any[]> {
  const base = cfg.url.trim().replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(base)) throw new Error('Supabase URL should look like https://xxxx.supabase.co');
  const response = await fetch(`${base}/rest/v1/${path}`, {
    headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}`, Accept: 'application/json' }
  });
  if (!response.ok) throw new Error(`Supabase request failed (${response.status}).`);
  return response.json();
}

const TYPE_NAME: Record<number, string> = { 1: 'Income', 2: 'Expense', 3: 'Transfer' };

export async function fetchEzbookkeepingLists(cfg: SupabaseConfig): Promise<{ categories: unknown[][]; accounts: unknown[][] }> {
  if (!cfg.url || !cfg.key || !cfg.email) throw new Error('Enter the Supabase URL, key and your ezBookkeeping email first.');

  const users = await get(cfg, `user?select=uid::text,email&email=eq.${encodeURIComponent(cfg.email)}&limit=1`);
  if (!users.length) throw new Error('No ezBookkeeping user with that email.');
  const uid = encodeURIComponent(String(users[0].uid));

  const [cats, accts] = await Promise.all([
    get(cfg, `transaction_category?select=category_id::text,type,parent_category_id::text,name,hidden&uid=eq.${uid}&deleted=eq.false&order=name`),
    get(cfg, `account?select=account_id::text,name,currency,hidden,parent_account_id::text&uid=eq.${uid}&deleted=eq.false&order=name`)
  ]);

  const parents = new Map<string, any>();
  cats.filter((c) => !c.parent_category_id || c.parent_category_id === '0').forEach((c) => parents.set(String(c.category_id), c));

  const categories: unknown[][] = [];
  for (const parent of parents.values()) {
    const type = TYPE_NAME[Number(parent.type)] ?? 'Expense';
    const children = cats.filter((c) => String(c.parent_category_id) === String(parent.category_id));
    if (!children.length) categories.push([type, parent.name, '', String(parent.category_id), '', parent.hidden ? 'TRUE' : '']);
    for (const child of children) {
      categories.push([type, parent.name, child.name, String(parent.category_id), String(child.category_id), parent.hidden || child.hidden ? 'TRUE' : '']);
    }
  }

  const accounts = accts.map((a) => [a.name, a.currency || 'INR', String(a.account_id), a.hidden ? 'TRUE' : '']);
  return { categories, accounts };
}
