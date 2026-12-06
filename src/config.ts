function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var ${name}. Copy .env.example to .env.`);
  return v;
}

export const config = {
  cgKey: req("COINGECKO_API_KEY"),
  cgPlan: (process.env.COINGECKO_PLAN ?? "pro") as "pro" | "demo",
  rpcUrl: process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com",
  maxPoolLookups: Number(process.env.MAX_POOL_LOOKUPS ?? 15),
  network: "solana",
  anthropicKey: process.env.ANTHROPIC_API_KEY || "",
  anthropicModel: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
};
