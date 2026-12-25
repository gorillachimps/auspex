/**
 * Precompute per-wallet stats for the leaderboard → ui/public/leaderboard-stats.json.
 *
 * Runs in CI (.github/workflows/leaderboard-stats.yml, daily). The public
 * leaderboard API only gives profit/volume per wallet; win-rate + sample size
 * need each wallet's full trade history — a ~80-wallet fan-out that does NOT
 * belong in a per-render client fetch, so we batch it here on a schedule and
 * serve the result as a static file (redeployed on each commit, so no staleness).
 *
 * The FIFO realized-P&L math is the canonical computeWalletPnl from
 * lib/walletPnl.ts — imported, not reimplemented, so there's no drift between
 * this and the per-wallet scorecard on the wallet page.
 *
 * Run locally:  npx tsx scripts/build-leaderboard-stats.ts   (from ui/)
 */
import { readFile, writeFile } from "node:fs/promises";
import { fetchUserTrades } from "../lib/dataApi";
import { computeWalletPnl, type Trade } from "../lib/walletPnl";

const DATA = "https://data-api.polymarket.com";
const UA = "auspex-leaderboard-stats/1.0 (+https://auspex.to)";
// ≤2500 trades/wallet — matches lib/useWalletTrades
const TRADES = { limit: 500, maxPages: 5 };
const BATCH = 6; // wallet fan-out concurrency — polite to the data API
const ADDR_RE = /^0x[0-9a-fA-F]{40}$/;

type WalletStat = {
  winRate: number | null;
  closedCount: number;
  realized30d: number;
  realizedTotal: number;
};

async function getJson(url: string): Promise<unknown> {
  const r = await fetch(url, { headers: { "user-agent": UA } });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  return r.json();
}

/** Union of the top-profit and top-volume leaderboards (deduped, valid addrs).
 *  data-api v2 (lb-api.polymarket.com answered 410 "retired" from 2026-10-16):
 *  `{ data: [{ user_id, pnl, volume, user_name, … }] }`, params sort_by=PNL|VOLUME,
 *  time_period=day|week|month|all. Same lists LeaderboardView fetches. */
const LB_LIMIT = 100;
const lbUrl = (sortBy: "PNL" | "VOLUME") =>
  `${DATA}/v2/leaderboard?sort_by=${sortBy}&time_period=all&limit=${LB_LIMIT}`;

async function leaderboardWallets(): Promise<string[]> {
  const [profit, volume] = await Promise.all([getJson(lbUrl("PNL")), getJson(lbUrl("VOLUME"))]);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const json of [profit, volume]) {
    const list = json && typeof json === "object" ? (json as { data?: unknown }).data : null;
    if (!Array.isArray(list)) continue;
    for (const e of list) {
      const w = e && typeof e === "object" ? (e as { user_id?: unknown }).user_id : null;
      // Lower-cased so the client's lookup (parseList lower-cases user_id)
      // and these keys agree whatever case the API returns.
      const addr = typeof w === "string" && ADDR_RE.test(w) ? w.toLowerCase() : null;
      if (addr && !seen.has(addr)) {
        seen.add(addr);
        out.push(addr);
      }
    }
  }
  return out;
}

function statFor(trades: Trade[]): WalletStat {
  const pnl = computeWalletPnl(trades, []); // no positions → realized + counts only
  return {
    winRate: pnl.closedCount > 0 ? pnl.wonCount / pnl.closedCount : null,
    closedCount: pnl.closedCount,
    realized30d: Math.round(pnl.realized30d),
    realizedTotal: Math.round(pnl.realizedTotal),
  };
}

async function main() {
  const wallets = await leaderboardWallets();
  console.log(`Computing stats for ${wallets.length} leaderboard wallets…`);
  const stats: Record<string, WalletStat> = {};
  let firstError: unknown = null;

  for (let i = 0; i < wallets.length; i += BATCH) {
    const batch = wallets.slice(i, i + BATCH);
    const results = await Promise.allSettled(
      batch.map(
        async (w) =>
          [
            w,
            statFor(
              await fetchUserTrades(w, TRADES, { headers: { "user-agent": UA } }),
            ),
          ] as const,
      ),
    );
    for (const res of results) {
      if (res.status === "fulfilled") stats[res.value[0]] = res.value[1];
      // a wallet that errors is simply omitted — the card falls back to
      // profit/volume-only, never a broken render
      else firstError ??= res.reason;
    }
    console.log(`  …${Math.min(i + BATCH, wallets.length)}/${wallets.length}`);
  }

  // Stop here when most lookups failed, so the last good file stays published
  // and the job shows up as failed. An API change once left this file empty for
  // weeks because every failure was treated as "no stats".
  const done = Object.keys(stats).length;
  if (done < wallets.length / 2) {
    throw new Error(
      `only ${done} of ${wallets.length} wallets loaded (first error: ${String(firstError)})`,
    );
  }

  const dest = new URL("../public/leaderboard-stats.json", import.meta.url);

  // Skip the write (→ no commit, no redeploy) when the stats are byte-identical
  // to what's already published. `generatedAt` is excluded from the compare so
  // a quiet 6h window doesn't churn a no-op commit every run.
  const serializedStats = JSON.stringify(stats);
  try {
    const prev = JSON.parse(await readFile(dest, "utf-8")) as { stats?: unknown };
    if (JSON.stringify(prev.stats ?? {}) === serializedStats) {
      console.log("Stats unchanged — leaving the file as-is.");
      return;
    }
  } catch {
    // no existing file (first run) → fall through and write
  }

  const out = {
    generatedAt: new Date().toISOString(),
    count: Object.keys(stats).length,
    stats,
  };
  await writeFile(dest, JSON.stringify(out, null, 2));
  console.log(`Wrote ${out.count} wallet stats → public/leaderboard-stats.json`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
