import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";

mkdirSync("data", { recursive: true });
const db = new DatabaseSync("data/sentinel.db");
db.exec(`
create table if not exists observations(
  id integer primary key autoincrement, ts integer, wallet text, mint text,
  price real, value real, share real, pool text, liquidity real, volume24h real,
  mint_auth text, evidence text);
create table if not exists notes(
  id integer primary key autoincrement, incident_id integer, ts integer, mode text,
  verified integer, note text, facts text, hash text, rejected text);
create table if not exists subs(
  chat_id integer, wallet text, created integer, unique(chat_id, wallet));
create index if not exists obs_idx on observations(wallet, mint, ts);
create table if not exists incidents(
  id integer primary key autoincrement, ts integer, wallet text, mint text,
  policy text, summary text, metrics text, evidence text, priority real, status text);
`);

try { db.exec(`alter table notes add column anchor_sig text`); } catch { /* column exists */ }

export interface Obs {
  ts: number; mint: string; price: number | null; value: number | null; share: number | null;
  pool: string | null; liquidity: number | null; volume24h: number | null;
  mintAuth: string; // "renounced" | address | "unknown"
  evidence: string[];
}

export function saveObs(wallet: string, o: Obs) {
  db.prepare(`insert into observations(ts,wallet,mint,price,value,share,pool,liquidity,volume24h,mint_auth,evidence)
    values(?,?,?,?,?,?,?,?,?,?,?)`).run(o.ts, wallet, o.mint, o.price, o.value, o.share, o.pool, o.liquidity, o.volume24h, o.mintAuth, JSON.stringify(o.evidence));
}

/** Latest observation per mint at or before beforeTs. */
export function prevObs(wallet: string, beforeTs: number): Map<string, Obs> {
  const rows = db.prepare(`select o.* from observations o join
    (select mint, max(ts) mts from observations where wallet=? and ts<=? group by mint) m
    on o.mint=m.mint and o.ts=m.mts where o.wallet=?`).all(wallet, beforeTs, wallet) as any[];
  return new Map(rows.map((r) => [r.mint, {
    ts: r.ts, mint: r.mint, price: r.price, value: r.value, share: r.share, pool: r.pool,
    liquidity: r.liquidity, volume24h: r.volume24h, mintAuth: r.mint_auth, evidence: JSON.parse(r.evidence),
  }]));
}

export function recentIncident(wallet: string, mint: string, policy: string, sinceTs: number): boolean {
  return !!db.prepare(`select 1 from incidents where wallet=? and mint=? and policy=? and ts>=? limit 1`).get(wallet, mint, policy, sinceTs);
}

export function saveIncident(wallet: string, b: { mint: string; policy: string; summary: string; metrics: unknown; evidence: string[]; priority: number }): number {
  const r = db.prepare(`insert into incidents(ts,wallet,mint,policy,summary,metrics,evidence,priority,status) values(?,?,?,?,?,?,?,?,'open')`)
    .run(Date.now(), wallet, b.mint, b.policy, b.summary, JSON.stringify(b.metrics), JSON.stringify(b.evidence), b.priority);
  return Number(r.lastInsertRowid);
}

export function saveNote(n: { incidentId: number; mode: string; verified: boolean; note: string; facts: unknown; hash: string; rejected: string[]; anchorSig?: string | null }) {
  db.prepare(`insert into notes(incident_id,ts,mode,verified,note,facts,hash,rejected,anchor_sig) values(?,?,?,?,?,?,?,?,?)`)
    .run(n.incidentId, Date.now(), n.mode, n.verified ? 1 : 0, n.note, JSON.stringify(n.facts), n.hash, JSON.stringify(n.rejected), n.anchorSig ?? null);
}

export function addSub(chat: number, wallet: string) { db.prepare(`insert or ignore into subs(chat_id,wallet,created) values(?,?,?)`).run(chat, wallet, Date.now()); }
export function removeSub(chat: number, wallet: string): boolean { return Number(db.prepare(`delete from subs where chat_id=? and wallet=?`).run(chat, wallet).changes) > 0; }
export function listSubs(chat: number): string[] { return (db.prepare(`select wallet from subs where chat_id=?`).all(chat) as any[]).map((r) => r.wallet); }
export function subCount(): number { return Number((db.prepare(`select count(distinct wallet) c from subs`).get() as any).c); }
export function walletChats(): Map<string, number[]> {
  const m = new Map<string, number[]>();
  for (const r of db.prepare(`select chat_id, wallet from subs`).all() as any[]) m.set(r.wallet, [...(m.get(r.wallet) ?? []), r.chat_id]);
  return m;
}
