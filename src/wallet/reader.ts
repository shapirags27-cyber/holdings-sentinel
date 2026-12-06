import { config } from "../config.js";
import { recordEvidence } from "../evidence/store.js";

const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";

async function rpc<T = any>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(config.rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
  const j: any = await res.json();
  if (j.error) throw new Error(`RPC ${method}: ${j.error.message}`);
  return j.result as T;
}

export interface Holding {
  mint: string;
  amount: number;          // UI amount, summed across all token accounts
  decimals: number;
  program: "spl-token" | "token-2022" | "native";
  accounts: number;
}

export interface WalletSnapshot {
  owner: string;
  holdings: Holding[];
  zeroBalanceAccounts: number;
  failures: string[];      // failed retrievals are reported, never treated as "no holdings"
  evidenceIds: string[];
}

/** Reads native SOL + SPL + Token-2022 balances, aggregating multiple accounts per mint. */
export async function readWallet(owner: string): Promise<WalletSnapshot> {
  const snap: WalletSnapshot = { owner, holdings: [], zeroBalanceAccounts: 0, failures: [], evidenceIds: [] };
  const byMint = new Map<string, Holding>();

  try {
    const r = await rpc<{ value: number }>("getBalance", [owner]);
    snap.evidenceIds.push(recordEvidence("solana-rpc", `getBalance:${owner}`, r).id);
    if (r.value > 0) {
      // Native SOL is priced via wrapped SOL.
      byMint.set(WSOL_MINT, { mint: WSOL_MINT, amount: r.value / 1e9, decimals: 9, program: "native", accounts: 1 });
    }
  } catch (e) {
    snap.failures.push(`getBalance: ${(e as Error).message}`);
  }

  for (const [programId, label] of [
    [TOKEN_PROGRAM, "spl-token"],
    [TOKEN_2022_PROGRAM, "token-2022"],
  ] as const) {
    try {
      const r = await rpc<{ value: any[] }>("getTokenAccountsByOwner", [owner, { programId }, { encoding: "jsonParsed" }]);
      snap.evidenceIds.push(recordEvidence("solana-rpc", `getTokenAccountsByOwner:${label}:${owner}`, r).id);
      for (const acc of r.value) {
        const info = acc.account.data.parsed.info;
        const ui = Number(info.tokenAmount.uiAmountString ?? info.tokenAmount.uiAmount ?? 0);
        if (ui === 0) { snap.zeroBalanceAccounts++; continue; }
        const cur = byMint.get(info.mint);
        if (cur) { cur.amount += ui; cur.accounts++; }
        else byMint.set(info.mint, { mint: info.mint, amount: ui, decimals: info.tokenAmount.decimals, program: label, accounts: 1 });
      }
    } catch (e) {
      snap.failures.push(`${label}: ${(e as Error).message}`);
    }
  }

  snap.holdings = [...byMint.values()];
  return snap;
}

export interface MintSafety {
  mint: string;
  mintAuthority: string | null;   // null = renounced
  freezeAuthority: string | null;
  evidenceId: string;
}

/** Mint/freeze authority come from Solana itself, not CoinGecko. */
export async function readMintSafety(mint: string): Promise<MintSafety | null> {
  const r = await rpc<{ value: any }>("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
  const ev = recordEvidence("solana-rpc", `getAccountInfo:${mint}`, r);
  const info = r.value?.data?.parsed?.info;
  if (!info) return null;
  return { mint, mintAuthority: info.mintAuthority ?? null, freezeAuthority: info.freezeAuthority ?? null, evidenceId: ev.id };
}
