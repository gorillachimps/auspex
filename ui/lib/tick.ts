// Price steps ("ticks") that Polymarket's markets use. Kept apart from
// lib/polymarket.ts so that code which only formats prices doesn't load the
// trading client.

export const TICK_SIZES = [
  "0.0001",
  "0.001",
  "0.0025",
  "0.005",
  "0.01",
  "0.1",
] as const;
export type TickStr = (typeof TICK_SIZES)[number];

/** Normalize a numeric tick size (or null) into the SDK's string form.
 *  Falls back to "0.01" when input is missing or doesn't match a known
 *  tick — almost every Polymarket binary market uses 0.01 anyway. */
export function tickToString(t: number | null | undefined): TickStr {
  if (t == null) return "0.01";
  const s = t.toString();
  return (TICK_SIZES.includes(s as TickStr) ? s : "0.01") as TickStr;
}

/** Decimal places a price needs at this tick, e.g. 4 for 0.0025. */
export function decimalsForTick(tick: number): number {
  return (tickToString(tick).split(".")[1] ?? "").length;
}
