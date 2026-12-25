"use client";

import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  createColumnHelper,
  type SortingState,
} from "@tanstack/react-table";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Sparkle,
} from "lucide-react";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/cn";
import { familyMeta, FAMILY_TONE_CLASSES } from "@/lib/families";
import {
  fmtCoinPrice,
  fmtCompactUSD,
  fmtDaysLeft,
  fmtSignedPP,
  fmtSourceLabel,
  urgencyForEnd,
} from "@/lib/format";
import { isCloseCall } from "@/lib/priceRule";
import { sortRows } from "@/lib/sortRows";
import { outcomeName } from "@/lib/types";
import type { LiveRow } from "@/lib/useLiveOdds";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { DeltaBar } from "./DeltaBar";
import {
  CLOSE_CALL_HINT,
  EndedTag,
  FLIP_SCORE_HINT,
  isTradable,
} from "./marketRow";
import { RcBar } from "./RcBar";
import { PmBar } from "./PmBar";
import { StarToggle } from "./StarToggle";
import { ExpandedRow } from "./ExpandedRow";
import { MobileMarketList } from "./MobileMarketList";
import { OrderTicket } from "./OrderTicket";
import { Tooltip } from "./Tooltip";

type Props = {
  rows: LiveRow[];
  sorting: SortingState;
  onSortingChange: (next: SortingState) => void;
  onClearFilters?: () => void;
  density?: "compact" | "default";
  /** More rows are on their way, so an empty table isn't final yet. */
  loading?: boolean;
};

/** Rows drawn at first, and added each time the end of the list comes near.
 *  Drawing all 500 at once took a mid-range phone about 5 seconds. */
const ROWS_PER_STEP = 50;

/**
 * The list of markets: a table on wide screens, cards on phones. Sorts the
 * rows, draws them in steps and opens the order form for its Yes and No
 * buttons.
 */
export function MarketTable({
  rows,
  sorting,
  onSortingChange,
  onClearFilters,
  density = "default",
  loading = false,
}: Props) {
  const wide = useMediaQuery("(min-width: 768px)");
  const sorted = useMemo(() => sortRows(rows, sorting), [rows, sorting]);
  const [limit, setLimit] = useState(ROWS_PER_STEP);
  const shown = useMemo(() => sorted.slice(0, limit), [sorted, limit]);
  const showMore = useCallback(() => setLimit((n) => n + ROWS_PER_STEP), []);

  const [ticket, setTicket] = useState<{
    market: LiveRow;
    outcome: "yes" | "no";
  } | null>(null);
  const onTrade = useCallback(
    (market: LiveRow, outcome: "yes" | "no") => setTicket({ market, outcome }),
    [],
  );

  // "Jump to row" from the movers bar. The row may first have to be drawn, and
  // the screener may first have to drop a filter that hides it, so this waits
  // for the row to appear (at most 2 seconds).
  const [target, setTarget] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  useEffect(() => {
    const onFocus = (ev: Event) => setTarget((ev as CustomEvent<string>).detail);
    window.addEventListener("auspex:focus-market", onFocus);
    return () => window.removeEventListener("auspex:focus-market", onFocus);
  }, []);
  useEffect(() => {
    if (!target) return;
    const giveUp = setTimeout(() => setTarget(null), 2000);
    return () => clearTimeout(giveUp);
  }, [target]);
  useEffect(() => {
    if (!target) return;
    const index = sorted.findIndex((r) => r.id === target);
    if (index < 0) return;
    if (index >= limit) {
      setLimit(index + 1);
      return;
    }
    document
      .querySelector(`[data-row-id="${CSS.escape(target)}"]`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlight(target);
    setTarget(null);
  }, [target, sorted, limit]);
  useEffect(() => {
    if (!highlight) return;
    const id = setTimeout(() => setHighlight(null), 1800);
    return () => clearTimeout(id);
  }, [highlight]);

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 border-t border-border px-4 py-12 text-center text-sm text-muted">
        <span>
          {loading ? "Loading markets…" : "No markets match the current filter."}
        </span>
        {onClearFilters && !loading ? (
          <button
            type="button"
            onClick={onClearFilters}
            className="rounded-md border border-border-strong bg-surface px-3 py-1 text-[12px] font-medium text-foreground hover:bg-surface-2"
          >
            Clear filters
          </button>
        ) : null}
      </div>
    );
  }

  const hidden = sorted.length - shown.length;
  return (
    <>
      {wide ? (
        <DesktopTable
          rows={shown}
          sorting={sorting}
          onSortingChange={onSortingChange}
          onTrade={onTrade}
          highlight={highlight}
          density={density}
        />
      ) : (
        <MobileMarketList
          rows={shown}
          onTrade={onTrade}
          highlight={highlight}
        />
      )}
      {hidden > 0 ? <ShowMore hidden={hidden} onShow={showMore} /> : null}
      <OrderTicket
        open={ticket !== null}
        market={ticket?.market ?? null}
        initialOutcome={ticket?.outcome ?? "yes"}
        onClose={() => setTicket(null)}
      />
    </>
  );
}

/** Button under the list that presses itself when it comes near the screen. */
function ShowMore({ hidden, onShow }: { hidden: number; onShow: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onShow();
      },
      { rootMargin: "600px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
    // `hidden` changes after every step. Observing again then reports whether
    // the button is still near the screen.
  }, [hidden, onShow]);
  return (
    <div className="flex justify-center border-t border-border py-4">
      <button
        ref={ref}
        type="button"
        onClick={onShow}
        className="rounded-md border border-border-strong bg-surface px-3 py-1.5 text-[12px] font-medium text-muted hover:text-foreground"
      >
        Show more markets ({hidden.toLocaleString()} left)
      </button>
    </div>
  );
}

const columnHelper = createColumnHelper<LiveRow>();

/** The market column takes whatever width the others leave. */
function columnWidth(id: string, width: number) {
  return id === "market" ? undefined : { width };
}

function DesktopTable({
  rows,
  sorting,
  onSortingChange,
  onTrade,
  highlight,
  density,
}: {
  rows: LiveRow[];
  sorting: SortingState;
  onSortingChange: (next: SortingState) => void;
  onTrade: (market: LiveRow, outcome: "yes" | "no") => void;
  highlight: string | null;
  density: "compact" | "default";
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const columns = useMemo(
    () => [
      columnHelper.display({
        id: "expander",
        header: () => null,
        cell: ({ row }) => {
          const isOpen = expanded.has(row.original.id);
          return (
            <button
              type="button"
              aria-label={isOpen ? "Collapse row" : "Expand row"}
              onClick={(ev) => {
                ev.stopPropagation();
                toggleExpanded(row.original.id);
              }}
              className="grid h-6 w-6 place-items-center rounded text-muted-2 hover:bg-surface-2 hover:text-foreground"
            >
              {isOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
          );
        },
        size: 28,
        enableSorting: false,
      }),
      columnHelper.display({
        id: "star",
        header: () => null,
        cell: ({ row }) => <StarToggle marketId={row.original.id} />,
        size: 32,
        enableSorting: false,
      }),
      columnHelper.accessor("question", {
        id: "market",
        header: "Market",
        cell: ({ row }) => {
          const r = row.original;
          const meta = familyMeta(r.family);
          const tone = FAMILY_TONE_CLASSES[meta.tone];
          return (
            <div className="flex min-w-[240px] flex-col gap-0.5 py-1">
              <a
                href={`/markets/${r.slug}`}
                className="text-[13px] font-medium leading-snug text-foreground hover:text-accent hover:underline decoration-dotted underline-offset-2"
              >
                {isCloseCall(r) ? (
                  <Sparkle
                    className="mr-1 inline h-3 w-3 align-baseline text-accent"
                    role="img"
                  >
                    <title>{CLOSE_CALL_HINT}</title>
                  </Sparkle>
                ) : null}
                {r.question}
              </a>
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={cn(
                    "inline-flex w-fit items-center rounded-full px-1.5 py-0 text-[10px] font-semibold uppercase tracking-wide ring-1",
                    tone,
                  )}
                >
                  {meta.short}
                </span>
                <EndedTag row={r} />
              </div>
            </div>
          );
        },
        enableSorting: false,
      }),
      columnHelper.accessor("impliedYes", {
        id: "implied",
        header: () => (
          <Tooltip
            label="Odds"
            hint="What the market currently thinks the chance of YES is — drawn from the live order book. 50% = a coin flip; 90% = the market is confident it'll resolve YES."
          />
        ),
        cell: ({ getValue }) => <PmBar impliedYes={getValue() as number | null} />,
        sortDescFirst: true,
        size: 64,
      }),
      columnHelper.accessor((r) => fmtSourceLabel(r.source, r.pair), {
        id: "source",
        header: () => (
          <Tooltip
            label="Settles by"
            hint="What decides the outcome under Polymarket's rules: a Binance price, the token's value a day after launch, a launch itself, or news reports."
          />
        ),
        cell: ({ getValue }) => (
          <span className="text-[12px] text-muted">
            {getValue() as string}
          </span>
        ),
        enableSorting: false,
        size: 110,
      }),
      columnHelper.accessor("currentValue", {
        id: "state",
        header: () => (
          <Tooltip
            label="Right now"
            hint="The coin's current Binance price, for markets that settle on one. Other markets have no live number to follow."
          />
        ),
        cell: ({ row }) => {
          const r = row.original;
          if (r.liveState !== "live" || r.currentValue == null) {
            return <span className="text-[12px] text-muted-2">—</span>;
          }
          return (
            <span className="tabular text-[12px] text-foreground">
              {fmtCoinPrice(r.currentValue)}
            </span>
          );
        },
        sortDescFirst: true,
        size: 72,
      }),
      columnHelper.accessor("distancePct", {
        id: "delta",
        header: () => (
          <Tooltip
            label="Distance"
            hint="How far the price still has to move for YES, and which way: ↑ 5% = it must rise 5%. “Above by 3%” = on the YES side now, but only the closing price counts. ✓ triggered = the level was reached, which decides the market. Click to sort by the smallest distance."
          />
        ),
        cell: ({ row }) => <DeltaBar row={row.original} />,
        sortDescFirst: false,
        size: 116,
      }),
      columnHelper.accessor("rc", {
        id: "rc",
        header: () => (
          <Tooltip
            label="Flip score"
            hint={FLIP_SCORE_HINT}
          />
        ),
        cell: ({ getValue }) => <RcBar rc={getValue() as number | null} />,
        sortDescFirst: true,
        size: 64,
      }),
      columnHelper.accessor("endDate", {
        id: "days",
        header: () => (
          <Tooltip
            label="Closes in"
            hint="Time until trading ends. Red = under 24h, amber = under a week. Click to sort by closing date — ending soonest first."
          />
        ),
        cell: ({ getValue }) => {
          const end = getValue() as string | null;
          const tier = urgencyForEnd(end);
          const cls =
            tier === "urgent"
              ? "text-rose-300 font-medium"
              : tier === "soon"
                ? "text-amber-300"
                : tier === "ended"
                  ? "text-muted-2 italic"
                  : "text-muted";
          return (
            <span className={cn("tabular text-[12px]", cls)}>
              {fmtDaysLeft(end)}
            </span>
          );
        },
        sortDescFirst: false,
        size: 64,
      }),
      columnHelper.accessor("oneDayChange", {
        id: "delta24h",
        header: () => (
          <Tooltip
            label="24h move"
            hint="How the odds shifted in the last 24 hours. ▲ 5% = odds rose 5 points; ▼ 2% = fell 2. Click to sort by biggest movers."
            align="end"
          />
        ),
        cell: ({ getValue }) => {
          const v = fmtSignedPP(getValue() as number | null);
          if (!v) return <span className="text-[12px] text-muted-2">—</span>;
          if (v.sign === 0) return <span className="tabular text-[12px] text-muted">0%</span>;
          return (
            <span
              className={cn(
                "tabular text-[12px] font-medium",
                v.sign > 0 ? "text-emerald-300" : "text-rose-300",
              )}
            >
              {v.sign > 0 ? "▲" : "▼"} {v.text}
            </span>
          );
        },
        sortDescFirst: true,
        size: 64,
      }),
      columnHelper.accessor("liquidity", {
        id: "depth",
        header: () => (
          <Tooltip
            label="Depth"
            hint="How much you could realistically trade near the current price before slippage. Higher = more room to size up. Sourced from Polymarket's order-book liquidity figure."
            align="end"
          />
        ),
        cell: ({ getValue }) => {
          const v = getValue() as number | null;
          if (v == null) return <span className="text-[12px] text-muted-2">—</span>;
          // Soft urgency tint — thin books get muted, deep ones get the accent.
          // Lets the eye scan for "tradable" rows without anyone explaining it.
          const tier =
            v >= 10_000 ? "text-accent" : v >= 1_000 ? "text-foreground" : "text-muted-2";
          return (
            <span className={cn("tabular text-[12px] tabular-nums", tier)}>
              {fmtCompactUSD(v)}
            </span>
          );
        },
        sortDescFirst: true,
        size: 64,
      }),
      columnHelper.accessor("volume24h", {
        id: "volume24h",
        header: () => (
          <Tooltip
            label="24h volume"
            hint="Total dollar value traded on this market in the last 24 hours. Click to sort by busiest markets."
            align="end"
          />
        ),
        cell: ({ getValue }) => (
          <span className="tabular text-[12px] text-muted">
            {fmtCompactUSD(getValue() as number)}
          </span>
        ),
        sortDescFirst: true,
        size: 64,
      }),
      columnHelper.display({
        id: "trade",
        header: () => null,
        cell: ({ row }) => {
          const r = row.original;
          const tradable = isTradable(r);
          return (
            <div className="flex items-center justify-end gap-1">
              <button
                type="button"
                disabled={!tradable}
                aria-label={`Buy ${outcomeName(r, "yes")}: ${r.question}`}
                onClick={() => onTrade(r, "yes")}
                className="rounded-md border border-emerald-400/30 bg-emerald-500/5 px-2 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/15 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {outcomeName(r, "yes")}
              </button>
              <button
                type="button"
                disabled={!tradable}
                aria-label={`Buy ${outcomeName(r, "no")}: ${r.question}`}
                onClick={() => onTrade(r, "no")}
                className="rounded-md border border-rose-400/30 bg-rose-500/5 px-2 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {outcomeName(r, "no")}
              </button>
            </div>
          );
        },
        size: 92,
        enableSorting: false,
      }),
    ],
    [expanded, onTrade],
  );

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: (updater) => {
      const next =
        typeof updater === "function" ? updater(sorting) : updater;
      onSortingChange(next);
    },
    getCoreRowModel: getCoreRowModel(),
    // The rows arrive sorted and cut to the ones to draw. A header click only
    // reports the new sort setting.
    manualSorting: true,
    enableSortingRemoval: false,
  });

  const totalCols = table.getAllLeafColumns().length;

  return (
    <div className="overflow-x-auto scrollbar-thin">
      <table className="w-full min-w-[1000px] border-separate border-spacing-0 text-sm">
        <thead>
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((header) => {
                const isSortable = header.column.getCanSort();
                const sorted = header.column.getIsSorted();
                const sortHandler = header.column.getToggleSortingHandler();
                const ariaSort =
                  sorted === "asc"
                    ? "ascending"
                    : sorted === "desc"
                      ? "descending"
                      : isSortable
                        ? "none"
                        : undefined;
                return (
                  <th
                    key={header.id}
                    scope="col"
                    aria-sort={ariaSort}
                    style={columnWidth(header.column.id, header.getSize())}
                    className={cn(
                      "border-b border-border px-2 py-2 text-left text-[11px] font-medium uppercase tracking-wider text-muted",
                      header.column.id === "trade" ? STICKY_CELL : "bg-surface/40",
                      isSortable && "cursor-pointer select-none hover:text-foreground",
                    )}
                    // No role="button" here — it would replace the columnheader
                    // semantics screen readers need. aria-sort + keyboard
                    // handlers below keep the header operable.
                    tabIndex={isSortable ? 0 : undefined}
                    onClick={isSortable ? sortHandler : undefined}
                    onKeyDown={
                      isSortable
                        ? (ev) => {
                            if (ev.key === "Enter" || ev.key === " ") {
                              ev.preventDefault();
                              sortHandler?.(ev);
                            }
                          }
                        : undefined
                    }
                  >
                    {header.isPlaceholder ? null : (
                      <span className="inline-flex items-center gap-1">
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {isSortable ? (
                          sorted === "asc" ? (
                            <ArrowUp className="h-3 w-3" />
                          ) : sorted === "desc" ? (
                            <ArrowDown className="h-3 w-3" />
                          ) : (
                            <ChevronsUpDown className="h-3 w-3 opacity-40" />
                          )
                        ) : null}
                      </span>
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => {
            const id = row.original.id;
            const isOpen = expanded.has(id);
            const isHot = highlight === id;
            return (
              <Fragment key={row.id}>
                <tr
                  data-row-id={id}
                  className={cn(
                    "group border-b border-border transition-colors",
                    isHot ? "bg-accent/15" : "hover:bg-surface/50",
                  )}
                >
                  {row.getVisibleCells().map((cell) => (
                    <td
                      key={cell.id}
                      style={columnWidth(cell.column.id, cell.column.getSize())}
                      className={cn(
                        "border-b border-border/70 px-2 align-middle",
                        density === "compact" ? "py-0.5" : "py-1.5",
                        cell.column.id === "trade" && STICKY_CELL,
                      )}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
                {isOpen ? (
                  <ExpandedRow row={row.original} colSpan={totalCols} />
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Keeps the Yes and No buttons on screen when the table is wider than the
 *  window. Opaque, because the other columns pass under it. */
const STICKY_CELL =
  "sticky right-0 z-10 border-l border-l-border/70 bg-background";
