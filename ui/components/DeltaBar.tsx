import { Check } from "lucide-react";
import {
  distanceLabel,
  distanceText,
  lineText,
  priceSide,
} from "@/lib/priceRule";
import type { TableRow } from "@/lib/types";

/**
 * How far the live price is from what the market needs for YES. A bar with an
 * arrow while the price still has to move. A tick only when the market is
 * decided; a market that settles on a closing price just says which side of the
 * line the price is on.
 */
export function DeltaBar({ row }: { row: TableRow }) {
  const side = priceSide(row);
  if (side === null) {
    return (
      <div className="flex h-5 items-center text-[11px] text-muted-2">—</div>
    );
  }
  const label = distanceLabel(row);
  const title = `${distanceText(row)} (${lineText(row)})`;

  if (side === "decided") {
    return (
      <div
        title={title}
        className="flex h-5 items-center gap-1.5 rounded-md bg-emerald-500/15 px-2 ring-1 ring-emerald-400/30"
      >
        <Check className="h-3 w-3 text-emerald-300" strokeWidth={3} />
        <span className="text-[11px] font-semibold text-emerald-200">
          {label}
        </span>
      </div>
    );
  }

  if (side === "yes") {
    return (
      <div
        title={title}
        className="flex h-5 items-center justify-center whitespace-nowrap rounded-md px-2 text-[11px] font-medium text-emerald-200/90 ring-1 ring-emerald-400/25"
      >
        <span className="tabular">{label}</span>
      </div>
    );
  }

  const gap = Math.min(row.distancePct! * 100, 100);
  return (
    <div
      title={title}
      className="relative h-5 w-full overflow-hidden rounded-md bg-zinc-800/60 ring-1 ring-border"
    >
      <div
        className="absolute inset-y-0 left-0 bg-emerald-500/35"
        style={{ width: `${100 - gap}%` }}
      />
      <div
        className="absolute inset-y-0 right-0 bg-rose-500/30"
        style={{ width: `${gap}%` }}
      />
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="tabular text-[11px] font-semibold text-foreground">
          {label}
        </span>
      </div>
    </div>
  );
}
