"use client";

import { useEffect, useRef, useState } from "react";
import { HomeIntro } from "./HomeIntro";
import { MarqueeBar } from "./MarqueeBar";
import { Screener } from "./Screener";
import { SnapshotMeta } from "./SnapshotMeta";
import { WhaleFeedStream } from "./WhaleFeedStream";
import { fmtUSDCompact } from "@/lib/format";
import { listTotals, type ListTotals } from "@/lib/listTotals";
import type { TableRow } from "@/lib/types";

const REFRESH_MS = 60_000;
const MAX_ROWS = 500;
const FETCH_URL = `/api/markets?limit=${MAX_ROWS}`;

type Props = {
  /** The first rows of the list. The page itself is up to 30 minutes old, so
   *  the full, current list is always fetched right away. */
  initialRows: TableRow[];
  /** Numbers for the whole list, shown until it arrives. */
  initialTotals: ListTotals;
  initialSnapshotAt: string;
};

export function HomeShell({
  initialRows,
  initialTotals,
  initialSnapshotAt,
}: Props) {
  const [rows, setRows] = useState(initialRows);
  const [totals, setTotals] = useState(initialTotals);
  const [snapshotAt, setSnapshotAt] = useState(initialSnapshotAt);
  const [pricesAt, setPricesAt] = useState<string | null>(null);
  const [complete, setComplete] = useState(false);
  const inFlightRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    async function refresh() {
      if (cancelled || inFlightRef.current) return;
      if (timeoutId) clearTimeout(timeoutId);
      if (document.hidden) {
        scheduleNext();
        return;
      }
      inFlightRef.current = true;
      try {
        const res = await fetch(FETCH_URL, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data: {
          snapshotAt?: string;
          pricesAt?: string | null;
          markets: TableRow[];
        } = await res.json();
        if (cancelled || !Array.isArray(data.markets)) return;
        setRows(data.markets);
        setTotals(listTotals(data.markets));
        setPricesAt(data.pricesAt ?? null);
        if (data.snapshotAt) setSnapshotAt(data.snapshotAt);
        setComplete(true);
      } catch {
        // Network glitch: keep the rows there are and try again in a minute.
      } finally {
        inFlightRef.current = false;
        scheduleNext();
      }
    }

    function scheduleNext() {
      if (cancelled) return;
      if (timeoutId) clearTimeout(timeoutId);
      timeoutId = setTimeout(refresh, REFRESH_MS);
    }

    function onVisibility() {
      if (!document.hidden) refresh();
    }

    refresh();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <>
      <WhaleFeedStream rows={rows} />
      <MarqueeBar rows={rows} />
      <main id="main" className="flex-1">
        <div className="mx-auto max-w-[1480px] px-4 pt-6 pb-2">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <HomeIntro />
              <div className="mt-2">
                <SnapshotMeta snapshotAt={snapshotAt} pricesAt={pricesAt} />
              </div>
            </div>
            <div className="flex items-center gap-4 text-xs text-muted tabular">
              <Stat label="Markets shown" value={(totals.families.all ?? 0).toLocaleString()} />
              <Stat label="With live price" value={totals.live.toLocaleString()} />
              <Stat label="Vol 24h" value={fmtUSDCompact(totals.volume24h)} />
            </div>
          </div>
        </div>
        <Screener
          rows={rows}
          loading={!complete}
          initialTotals={initialTotals}
        />
      </main>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col items-end leading-tight">
      <span className="text-[10px] uppercase tracking-wider text-muted-2">
        {label}
      </span>
      <span className="text-foreground">{value}</span>
    </div>
  );
}
