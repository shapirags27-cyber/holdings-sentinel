# Holdings Sentinel

**An autonomous agent that watches the long-tail Solana tokens in any wallet or treasury address, investigates incidents, and keeps verifiable evidence.**

Built for the *Long Tail: AI Agents with Coingecko Data* track (Coingecko API x Superteam, December 2026).

> Know when something goes wrong with your Solana holdings, understand why, and have verifiable evidence of what happened.

Read-only. No signing, no private keys, no sign-up: paste a public address.

## Try it

**Telegram bot:** https://t.me/HoldingsSentinelBot

| Command | What it does |
|---|---|
| `/check <address>` | Instant report: top positions, policy flags, and a grounded investigation note with evidence IDs, hash and a Solana explorer link |
| `/watch <address>` | Ongoing monitoring (every 15 minutes); alerts when a policy breaks |
| `/list`, `/stop <address>` | Manage watched wallets |

Use a **wallet address** that holds at least $1 of tokens priced by Coingecko (not a token or contract address). Positions under $1 (and tokens Coingecko cannot price, such as most airdrop spam) are ignored; `/watch` follows positions of $5 or more.

Limits (to protect the shared API quota): 3 wallets per chat, 20 wallets in total, one `/check` per 45 seconds per user. A `/check` takes up to a minute.

Tip: wallets holding PumpSwap or Meteora DAMM v2 tokens show the richest notes, because Coingecko's liquidity-events endpoint covers those pools.

## Screenshots

| Report | Proof section | Transaction |
|---|---|---|
| ![report](docs/check.jpg) | ![proof](docs/check2.jpg) | ![transaction](docs/explorer.jpg) |

## How it works

```
Solana RPC + Coingecko API
        |
   Wallet reader  -> priced positions (deduplicated, cached, rate-limit aware)
        |
   Policy engine  -> breaches, ranked by share of wallet affected
        |
   Investigator   -> fact table (F1, F2, ...) built only from fetched data
        |
   Note writer    -> Claude (optional) or deterministic template; cites facts as [F#]
        |
   Grounding verifier (independent of the model)
        |   rejects any number not in the fact table, or any unknown [F#]
        |
   Evidence log + SQLite + Telegram alert + Solana memo anchor of the note hash
```

**Grounding is the core rule.** The note writer never sees a number it can invent from: it receives a numbered fact table, each fact tied to an evidence record (endpoint, timestamp, SHA-256 of the raw response, stored in `data/evidence.jsonl`). The verifier then checks every number in the finished note against that table. If a Claude draft fails, it gets one rewrite with the rejected values listed; if that fails too, a template note built directly from the facts is used. Missing data is reported as "could not check", never estimated.

Policies (defaults, configurable in `src/policy/policies.ts`): liquidity drop 20%, price move 15%, 24h volume 3x, mint authority active or changed, single-token exposure 50%. Wrapped SOL and major stablecoins are allowlisted for authority and exposure checks. Comparisons use a configurable window against stored observations.

## How Coingecko API is used

Coingecko data drives every number in every report. Endpoints used (base `https://pro-api.coingecko.com/api/v3`, Analyst plan):

| Endpoint | Used for |
|---|---|
| `/onchain/simple/networks/solana/token_price/{addresses}` | Batched price, 24h volume, 24h change and reserve for all held mints (one call per 30 mints) |
| `/onchain/networks/solana/tokens/{mint}/pools` | Highest-volume pool per token and its liquidity |
| `/onchain/networks/solana/pools/{pool}/trades` | Last 300 trades: buy/sell counts, volumes, largest trade |
| `/onchain/networks/solana/pools/{pool}/ohlcv/hour` | 24h price range |
| `/onchain/networks/solana/pools/{pool}/liquidity_events` | Add/remove liquidity events (Analyst plan; limited DEX coverage, reported honestly when unavailable) |

Efficiency: mints are deduplicated across wallets, responses are cached with a TTL, identical in-flight requests are merged, and 429s back off using `Retry-After`. Deep lookups run only for the largest positions.

Market data by Coingecko (https://www.coingecko.com/en/api). Attribution appears in every CLI output, Telegram report and alert.

## How Solana is used

- **Wallet reading over RPC:** native SOL, SPL Token and Token-2022 balances, with multiple token accounts per mint aggregated. Failed RPC calls are surfaced as warnings, never treated as empty holdings.
- **Mint authority:** read directly from each token's mint account on Solana (`getAccountInfo`), not from Coingecko. A re-enabled or changed authority is flagged.
- **Onchain evidence anchoring:** each verified note's SHA-256 is written to Solana mainnet through the SPL Memo v2 program (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`) from a dedicated attestation wallet. Transactions are built and signed with Node's built-in Ed25519, with no Solana SDK dependency. Anyone can check a report: open its explorer link, or run `npm run attest -- verify <signature>`.

What the anchor proves: the note existed in exactly that form at that time and has not been edited since. It does not prove the note's claims are true.

## Setup

Requires Node 20.6+ (tested on Node 22 and 26, including Termux on Android) and `curl`.

```bash
git clone https://github.com/shapirags27-cyber/holdings-sentinel
cd holdings-sentinel
npm install
cp .env.example .env     # then add your keys
```

Required in `.env`: `COINGECKO_API_KEY`, `COINGECKO_PLAN` (`pro` for Analyst/paid keys, `demo` for Demo keys), `SOLANA_RPC_URL` (a dedicated RPC is recommended; the public endpoint rate-limits).

Optional: `ANTHROPIC_API_KEY` (Claude-written notes; without it a deterministic template is used, with the same verifier), `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`, the `ANCHOR*` settings, `MONITOR_INTERVAL_SEC` (default 300), `MAX_WALLETS` (default 20) and `MAX_ANCHORS_PER_DAY` (default 300).

```bash
npm run holdings -- <address>              # compact portfolio view (--all for every holding)
npm run watch -- <address> --once          # one monitoring pass (omit --once to loop)
npm run bot                                # the shared Telegram bot
npm run attest                             # create/show the attestation wallet
npm run attest -- test                     # write a test memo
npm run attest -- verify <signature>       # read a memo back from the chain
```

Useful flags for `watch` when testing: `--window 0 --price 0.01 --min 1` lowers thresholds so a breach and investigation trigger on small moves.

Anchoring: run `npm run attest`, fund the printed address with a small amount of SOL (each memo costs about 0.000005 SOL; a new account must also keep about 0.00089 SOL as rent), set `ANCHOR=1`. For free testing use devnet: `ANCHOR_RPC_URL=https://api.devnet.solana.com` and `ANCHOR_CLUSTER=devnet`. The wallet secret is stored in `data/attestation-key.json` (git-ignored, file mode 600); it holds no value beyond fees.

The Telegram bot uses long polling through `curl`, so it needs no public URL and runs behind NAT, on a VPS or on a phone. It also runs as a `systemd` service (the live bot does).

## What was built when

Everything in this repository was written during the hackathon, from a new repository started on 6 December 2026. There is no earlier project.

## Limitations (honest list)

- Notes are observations, not accusations. A liquidity drop does not establish who caused it or why.
- Liquidity-event data is limited to the DEXes Coingecko covers on Solana; other pools say so in the note.
- The verifier checks that numbers are real and citations exist. It does not check that a cited fact semantically supports the sentence it is attached to. Template notes avoid this by construction.
- Top-holder concentration is not included yet (Solana holder data is beta).
- The monitor uses polling; Coingecko webhooks are not part of hackathon access.
- The shared bot stores the watched addresses and chat IDs of its users in a local SQLite database. On-chain data is public, but only watch addresses you are comfortable sharing.

## Project layout

```
src/
  wallet/       Solana RPC reader (SPL, Token-2022, mint authority)
  coingecko/    API client: cache, dedupe, backoff, evidence recording
  policy/       Policy definitions and evaluation
  investigate/  Fact gathering, note writer, grounding verifier
  solana/       Base58, Ed25519 signing, Memo transactions
  notify/       Telegram transport and alerts
  db/           SQLite: observations, incidents, notes, subscriptions
  cycle.ts      Monitoring pass and instant check
  bot.ts        Telegram bot
```
