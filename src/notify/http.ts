import { spawn } from "node:child_process";

/** POST JSON via curl (fresh connection each time, robust on flaky mobile networks); falls back to fetch if curl is missing. */
export function postJson(url: string, body: object, timeoutSec = 45): Promise<any> {
  return new Promise((resolve, reject) => {
    const viaFetch = () => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutSec * 1000) })
      .then((r) => r.json()).then(resolve, reject);
    if (process.env.HTTP_VIA_FETCH === "1") return void viaFetch();
    const p = spawn("curl", ["-sS", "-m", String(timeoutSec), "-X", "POST", "-H", "content-type: application/json", "--data-binary", "@-", url]);
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", (e: any) => (e.code === "ENOENT" ? viaFetch() : reject(e)));
    p.on("close", (code) => {
      if (code !== 0) return reject(new Error(`curl ${code} ${err.trim().slice(0, 60)}`));
      try { resolve(JSON.parse(out)); } catch { reject(new Error("bad response")); }
    });
    p.stdin.on("error", () => {});
    p.stdin.end(JSON.stringify(body));
  });
}
