// Pieces shared by the desktop table and the phone cards.

import { urgencyForEnd } from "@/lib/format";
import type { LiveRow } from "@/lib/useLiveOdds";

export const FLIP_SCORE_HINT =
  "How easily the outcome can still change, 0 to 100. High when the price is near its line, the end date is close and volume is high. It says nothing about which side wins. Only price markets have one.";

export const CLOSE_CALL_HINT =
  "Close call: the price is near its line, the market ends soon and the odds are between 20% and 80%.";

/** Markets that can take an order: both tokens known, still open. */
export function isTradable(r: LiveRow): boolean {
  return (
    !!r.tokenYes &&
    !!r.tokenNo &&
    !r.closed &&
    urgencyForEnd(r.endDate) !== "ended"
  );
}

/** "Closed" when Polymarket no longer takes orders, "Settling" once the end
 *  date has passed and the result isn't in yet. */
export function EndedTag({ row }: { row: LiveRow }) {
  if (!row.closed && urgencyForEnd(row.endDate) !== "ended") return null;
  return (
    <span
      className="inline-flex w-fit items-center rounded-full bg-amber-500/15 px-1.5 py-0 text-[10px] font-semibold uppercase tracking-wide text-amber-300 ring-1 ring-amber-400/40"
      title={
        row.closed
          ? "Polymarket has closed this market. It can't be traded any more."
          : "The end date has passed. The market is waiting for its result."
      }
    >
      {row.closed ? "Closed" : "Settling"}
    </span>
  );
}
