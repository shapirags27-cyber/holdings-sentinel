# Holdings Sentinel

Autonomous agent that watches the long-tail Solana tokens in any wallet or treasury address, investigates incidents, and keeps verifiable evidence. Built for the Long Tail: AI Agents track (CoinGecko API x Superteam).

## Status
Day 1: wallet -> holdings -> market data pipeline with an evidence log.
Next: policy engine, monitoring worker, investigation agent, grounding verifier, alerts, memo anchoring.

## Setup
    npm install
    cp .env.example .env   # add your CoinGecko key and RPC URL
    npm run holdings -- <wallet or Squads vault address>

## How CoinGecko API is used
Batched onchain token prices, top pools and liquidity (more endpoints coming). Every response is saved to `data/evidence.jsonl` with a hash and timestamp.

## How Solana is used
Solana RPC reads SPL and Token-2022 balances, aggregates token accounts, and reads mint/freeze authority.

Market data by CoinGecko (https://www.coingecko.com/en/api)

## Solana memo anchoring
Each verified note hash is written to Solana via the SPL Memo program from a dedicated wallet (`npm run attest` creates it). Judges can open the explorer link in a report, or run `npm run attest -- verify <signature>`. The hash proves the note existed unchanged at that time; it does not prove the claims are true.

## Telegram alerts
Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in .env. Run `npm run telegram-id` after sending /start to your bot to find your chat ID.

## v0.3 (investigation)
Breaches trigger a fact-gathering step (pool trades, 24h OHLCV, liquidity events) and a note that can only use numbers from the fact table. `src/investigate/verify.ts` rejects any note with a number not in the facts. Set ANTHROPIC_API_KEY for Claude-written notes; otherwise a template is used.
Test flags: `--price 0.01 --liq 0.01 --vol 1.01 --min 1`.

## v0.2
    npm run holdings -- <address> [--all]      # compact portfolio view
    npm run watch -- <address> [--once] [--interval 300] [--window 900]
Policies (src/policy/policies.ts): liquidity drop, price move, volume spike, active/changed mint authority, single-token exposure. Stablecoins and wSOL are allowlisted for authority and exposure checks. Incidents are stored in data/sentinel.db with evidence IDs and a 6h cooldown per policy.

## Try it (for judges)
Live bot: https://t.me/HoldingsSentinelBot  (send `/check <any Solana wallet>` for an instant report with a verified investigation note, `/watch <address>` for alerts)

Self-host:
    npm install
    cp .env.example .env   # COINGECKO_API_KEY, SOLANA_RPC_URL, TELEGRAM_BOT_TOKEN
    npm run bot            # shared bot (long polling, no public URL needed)
    npm run holdings -- <address>      # one-off CLI view
    npm run watch -- <address> --once  # CLI monitor
