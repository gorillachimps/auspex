// How a live price compares with what a market needs for YES.
//
// Two kinds of price market exist. In a "touch" market ("reach", "hit", "dip
// to") any trade at the level decides it. In a "close" market ("above X on
// December 26", "between X and Y") one closing price at the end date decides,
// so being past the level before then settles nothing.

import { fmtCoinPrice } from "./format";
import type { TableRow } from "./types";

type Rule = Pick<
  TableRow,
  "thresholdOp" | "thresholdValue" | "thresholdUpper"
>;

/**
 * Move the price still needs to be on the YES side, as a share of the current
 * price: 0.05 = 5%. Zero or negative = it is on the YES side now, by that
 * margin. Same formula as distance_to_yes in enrich_state.py.
 */
export function distanceToYes(rule: Rule, spot: number): number | null {
  const { thresholdOp, thresholdValue: level, thresholdUpper: upper } = rule;
  if (level == null || !(spot > 0)) return null;
  switch (thresholdOp) {
    case ">=":
      return (level - spot) / spot;
    case "<=":
      return (spot - level) / spot;
    case "between":
      if (upper == null) return null;
      if (spot < level) return (level - spot) / spot;
      if (spot >= upper) return (spot - upper) / spot;
      return -Math.min(spot - level, upper - spot) / spot;
    default:
      return null;
  }
}

type LiveRow = Rule &
  Pick<
    TableRow,
    "liveState" | "distancePct" | "alreadyTriggered" | "currentValue"
  >;

/**
 * Where the live price stands. Null without one.
 *   "decided": the level was touched, so the market settles YES
 *   "yes": on the YES side for now; only the closing price counts
 *   "no": the price still has to move
 */
export function priceSide(r: LiveRow): "decided" | "yes" | "no" | null {
  if (r.liveState !== "live") return null;
  if (r.alreadyTriggered) return "decided";
  if (r.distancePct == null || !isFinite(r.distancePct)) return null;
  return r.distancePct <= 0 ? "yes" : "no";
}

/** The level or range: "$48,000" or "$44,000–$46,000". */
export function lineText(r: Rule): string {
  return r.thresholdUpper != null
    ? `${fmtCoinPrice(r.thresholdValue)}–${fmtCoinPrice(r.thresholdUpper)}`
    : fmtCoinPrice(r.thresholdValue);
}

/** "5.2%", "39%", "0.04%": fewer decimals as the number grows. */
export function fmtMove(fraction: number): string {
  const pct = Math.abs(fraction) * 100;
  return `${pct.toFixed(pct >= 100 ? 0 : pct >= 0.1 ? 1 : 2)}%`;
}

/** True when the price has to fall for YES, false when it has to rise. */
function mustFall(r: LiveRow): boolean {
  if (r.thresholdOp !== "between") return r.thresholdOp === "<=";
  return (
    r.currentValue != null &&
    r.thresholdUpper != null &&
    r.currentValue >= r.thresholdUpper
  );
}

/**
 * The live price in a few words, for sentences: "must rise 5.2%", "must fall
 * 39.3%", "3.0% above the line now", "inside the range now", "level reached".
 */
export function distanceText(r: LiveRow): string | null {
  const side = priceSide(r);
  if (side === null) return null;
  if (side === "decided") return "level reached";
  const move = fmtMove(r.distancePct!);
  if (side === "no") return `must ${mustFall(r) ? "fall" : "rise"} ${move}`;
  if (r.thresholdOp === "between") return "inside the range now";
  return `${move} ${r.thresholdOp === ">=" ? "above" : "below"} the line now`;
}

/** The same for a table cell. The arrow is the way the price has to move:
 *  "↑ 5.2%", "↓ 39.3%", "above by 3.0%", "in range", "triggered". */
export function distanceLabel(r: LiveRow): string | null {
  const side = priceSide(r);
  if (side === null) return null;
  if (side === "decided") return "triggered";
  const move = fmtMove(r.distancePct!);
  if (side === "no") return `${mustFall(r) ? "↓" : "↑"} ${move}`;
  if (r.thresholdOp === "between") return "in range";
  return `${r.thresholdOp === ">=" ? "above" : "below"} by ${move}`;
}

/** Distance from the line on either side, as a share of the price. Null without
 *  a live price and once the market is decided. */
export function distanceFromLine(r: LiveRow): number | null {
  const side = priceSide(r);
  return side === "yes" || side === "no" ? Math.abs(r.distancePct!) : null;
}

/** A close call: high flip score while the odds are still open. */
export function isCloseCall(
  r: Pick<TableRow, "rc" | "impliedYes">,
): boolean {
  return (
    r.rc != null &&
    r.rc >= 70 &&
    r.impliedYes != null &&
    r.impliedYes >= 0.2 &&
    r.impliedYes <= 0.8
  );
}
