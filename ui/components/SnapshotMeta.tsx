"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { fmtAgoISO } from "@/lib/format";

type Props = {
  /** When the pipeline last read the markets from Polymarket. */
  snapshotAt: string;
  /** When the Binance prices were read. Null while none are available. */
  pricesAt: string | null;
};

/** Age of the data on the home page. Prices and odds are refreshed every
 *  minute; volume, depth and the 24-hour move come from the last snapshot. */
export function SnapshotMeta({ snapshotAt, pricesAt }: Props) {
  // Redraw the ages twice a minute.
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  return (
    <span
      title={`Volume, depth and 24h move as of ${new Date(snapshotAt).toLocaleString()}`}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] ring-1",
        pricesAt
          ? "bg-emerald-500/10 text-emerald-300 ring-emerald-400/30"
          : "bg-zinc-800/60 text-muted ring-border",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          pricesAt ? "bg-emerald-400" : "bg-sky-400",
        )}
      />
      {pricesAt
        ? `Prices ${fmtAgoISO(pricesAt)} · volumes ${fmtAgoISO(snapshotAt)}`
        : `Market data ${fmtAgoISO(snapshotAt)}`}
    </span>
  );
}
