"use client";

import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { fetchHolders, type Holder, type HolderGroup } from "@/lib/dataApi";
import { fetchBookInfo } from "@/lib/marketInfo";
import { shortAddress } from "@/lib/resolveWallet";
import { outcomeName, type TableRow } from "@/lib/types";
import { cn } from "@/lib/cn";

/** Rows shown per side. */
const HOLDERS_LIMIT = 12;

function fmtShares(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toFixed(0);
}

/**
 * Largest holders of each outcome of a market. Each holder links into the wallet tracker —
 * social proof + a path to follow the biggest positions. Amounts are
 * outcome-share counts, not USD.
 */
export function TopHolders({
  conditionId,
  tokenYes,
  tokenNo,
  outcomes,
}: {
  /** Null on snapshots written before this field existed; it is then read from
   *  the order book. */
  conditionId: string | null;
  tokenYes: string | null;
  tokenNo: string | null;
  /** Names of the outcomes when they aren't Yes and No. */
  outcomes: TableRow["outcomes"];
}) {
  const [state, setState] = useState<{
    groups: HolderGroup[] | null;
    loading: boolean;
    error: string | null;
  }>({ groups: null, loading: true, error: null });

  useEffect(() => {
    let cancelled = false;
    setState({ groups: null, loading: true, error: null });
    (async () => {
      try {
        const id =
          conditionId ??
          (tokenYes ? (await fetchBookInfo(tokenYes)).conditionId : null);
        const groups = id ? await fetchHolders(id, HOLDERS_LIMIT) : [];
        if (!cancelled) setState({ groups, loading: false, error: null });
      } catch (e) {
        if (!cancelled)
          setState({ groups: null, loading: false, error: (e as Error).message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [conditionId, tokenYes]);

  const yes = state.groups?.find((g) => g.token === tokenYes);
  const no = state.groups?.find((g) => g.token === tokenNo);
  const hasAny = (yes?.holders.length ?? 0) + (no?.holders.length ?? 0) > 0;

  return (
    <section className="rounded-md border border-border bg-surface/40 p-4">
      <h2 className="mb-3 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-muted-2">
        <Users className="h-3 w-3" aria-hidden="true" />
        Top holders
      </h2>
      {state.loading ? (
        <p className="text-[12px] text-muted-2">Loading holders…</p>
      ) : state.error ? (
        <p className="text-[12px] text-rose-300">
          Couldn&apos;t load holders: {state.error}
        </p>
      ) : !hasAny ? (
        <p className="text-[12px] text-muted-2">
          No holder data available for this market yet.
        </p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <HolderColumn
              name={outcomeName({ outcomes }, "yes")}
              tone="text-emerald-300 ring-emerald-400/40 bg-emerald-500/10"
              holders={yes?.holders ?? []}
            />
            <HolderColumn
              name={outcomeName({ outcomes }, "no")}
              tone="text-rose-300 ring-rose-400/40 bg-rose-500/10"
              holders={no?.holders ?? []}
            />
          </div>
          <p className="mt-3 text-[10px] text-muted-2">
            Position size in outcome shares, via Polymarket. Click a holder to
            track their wallet.
          </p>
        </>
      )}
    </section>
  );
}

function HolderColumn({
  name,
  tone,
  holders,
}: {
  name: string;
  tone: string;
  holders: Holder[];
}) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ring-1",
            tone,
          )}
        >
          {name}
        </span>
        <span className="text-[10px] text-muted-2">
          {holders.length} {holders.length === 1 ? "holder" : "holders"}
        </span>
      </div>
      {holders.length === 0 ? (
        <p className="text-[12px] text-muted-2">—</p>
      ) : (
        <ol className="space-y-1">
          {holders.map((h, i) => (
            <li
              key={h.proxyWallet}
              className="flex items-center gap-2 text-[12px]"
            >
              <span className="w-4 shrink-0 text-right tabular text-[10px] text-muted-2">
                {i + 1}
              </span>
              <a
                href={`/wallets/${h.proxyWallet}`}
                className="min-w-0 flex-1 truncate text-foreground/85 hover:text-accent hover:underline"
                title={h.proxyWallet}
              >
                {h.name || shortAddress(h.proxyWallet, 6, 4)}
              </a>
              <span className="shrink-0 tabular text-muted">
                {fmtShares(h.amount)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
