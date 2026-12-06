export function usd(n: number | null | undefined): string {
  if (n == null) return "n/a";
  if (n === 0) return "$0";
  if (Math.abs(n) >= 1) return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const decimals = Math.min(12, Math.max(2, 2 - Math.floor(Math.log10(Math.abs(n)))));
  return "$" + n.toFixed(decimals);
}
export const pct = (n: number | null | undefined) => (n == null ? "n/a" : n.toFixed(1) + "%");
export const short = (a: string) => (a.length > 12 ? a.slice(0, 4) + ".." + a.slice(-4) : a);
