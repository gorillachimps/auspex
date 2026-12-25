import type { SortingState } from "@tanstack/react-table";
import { distanceFromLine } from "./priceRule";
import type { TableRow } from "./types";

/** What a column sorts by. Null = nothing to compare, which sorts last in both
 *  directions. */
function sortValue(r: TableRow, column: string, now: number): number | null {
  const left = Date.parse(r.endDate ?? "") - now;
  switch (column) {
    case "implied":
      return r.impliedYes;
    case "state":
      return r.currentValue;
    case "delta":
      return distanceFromLine(r);
    case "rc":
      return r.rc;
    case "days":
      return left > 0 ? left : null;
    case "delta24h":
      // A market that is over has always moved to 0% or 100%.
      return r.oneDayChange == null || left <= 0
        ? null
        : Math.abs(r.oneDayChange);
    case "depth":
      return r.liquidity;
    case "volume24h":
      return r.volume24h;
    default:
      return null;
  }
}

/** Sort rows by the screener's sort setting. Ties keep their order. */
export function sortRows<T extends TableRow>(
  rows: T[],
  sorting: SortingState,
  now = Date.now(),
): T[] {
  const by = sorting[0];
  if (!by) return rows;
  const dir = by.desc ? -1 : 1;
  return rows
    .map((row) => ({ row, v: sortValue(row, by.id, now) }))
    .sort((a, b) =>
      a.v == null || b.v == null
        ? Number(a.v == null) - Number(b.v == null)
        : (a.v - b.v) * dir,
    )
    .map(({ row }) => row);
}
