import { distanceToYes } from "./priceRule";
import type { TableRow } from "./types";

/**
 * Put live Binance prices on snapshot rows: the current value, the distance to
 * YES and the triggered flag, computed like enrich_state.py does. Only price
 * markets that have a live value in the snapshot are touched. Everything else,
 * and any coin missing from `prices`, is returned unchanged.
 */
export function applyLivePrices<T extends TableRow>(
  rows: T[],
  prices: Record<string, number>,
): { rows: T[]; updated: number } {
  let updated = 0;
  const out = rows.map((r) => {
    if (r.liveState !== "live" || !r.pair) return r;
    const spot = prices[r.pair.replace("/", "")];
    if (spot == null || spot === r.currentValue) return r;
    const distancePct = distanceToYes(r, spot);
    if (distancePct === null) return r;
    updated++;
    return {
      ...r,
      currentValue: spot,
      distancePct,
      alreadyTriggered: r.observation === "touch" && distancePct <= 0,
    };
  });
  return { rows: out, updated };
}
