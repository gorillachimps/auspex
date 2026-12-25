// The numbers above the market list and on its filter buttons. The server sends
// them with the first rows, so they are right before the rest of the list has
// loaded, and the buttons don't grow a second line and push the list down.

import { chipFamily } from "./families";
import type { Family, TableRow } from "./types";

export type ListTotals = {
  live: number;
  volume24h: number;
  /** Markets per family button. */
  families: Partial<Record<Family | "all", number>>;
  /** Coins with the most price markets, the largest first. */
  tickers: { ticker: string; count: number }[];
};

const MAX_TICKERS = 10;

export function listTotals(rows: TableRow[]): ListTotals {
  const families: ListTotals["families"] = { all: rows.length };
  const perTicker = new Map<string, number>();
  let live = 0;
  let volume24h = 0;
  for (const r of rows) {
    const chip = chipFamily(r.family);
    families[chip] = (families[chip] ?? 0) + 1;
    if (r.family === "binance_price" && r.symbol) {
      perTicker.set(r.symbol, (perTicker.get(r.symbol) ?? 0) + 1);
    }
    if (r.liveState === "live") live += 1;
    volume24h += r.volume24h;
  }
  const tickers = [...perTicker]
    .map(([ticker, count]) => ({ ticker, count }))
    .sort((a, b) => b.count - a.count || a.ticker.localeCompare(b.ticker))
    .slice(0, MAX_TICKERS);
  return { live, volume24h, families, tickers };
}
