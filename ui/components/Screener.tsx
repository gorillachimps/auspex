"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useQueryState, parseAsString, parseAsStringLiteral } from "nuqs";
import type { SortingState } from "@tanstack/react-table";
import { Activity, AlignJustify, BookmarkPlus, SlidersHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import { SubtypeFilter } from "./SubtypeFilter";
import { MarketTable } from "./MarketTable";
import { SearchBar } from "./SearchBar";
import { TickerChips } from "./TickerChips";
import { KeyboardShortcuts } from "./KeyboardShortcuts";
import { chipFamily, familyMeta, SUBTYPE_CHIPS } from "@/lib/families";
import { cn } from "@/lib/cn";
import { listTotals, type ListTotals } from "@/lib/listTotals";
import { distanceFromLine } from "@/lib/priceRule";
import { useStarred } from "@/lib/useStarred";
import { useDensity } from "@/lib/useDensity";
import { useLiveOdds } from "@/lib/useLiveOdds";
import { useMarketRows, type MarketQuery } from "@/lib/useMarketRows";
import { useSavedFilters } from "@/lib/useSavedFilters";
import { useTypedQuery } from "@/lib/useTypedQuery";
import type { TableRow } from "@/lib/types";

const FAMILY_VALUES = SUBTYPE_CHIPS.map((c) => c.family);
const familyParser = parseAsStringLiteral(FAMILY_VALUES).withDefault("all");
// Default sort: closes-soonest first. The screener's whole reason to exist
// is helping you find sharp short-dated bets — ranking by 24h volume hid
// today's daily/weekly strikes underneath month-out lifetime-volume
// leaders. Click the "24h volume" header once to swap back.
const sortParser = parseAsString.withDefault("days:asc");
const searchParsers = { q: parseAsString };
const tickerParser = parseAsString.withDefault("");
const starredParser = parseAsStringLiteral(["1"] as const);
const liveParser = parseAsStringLiteral(["1"] as const);
const numberParsers = {
  minVol: parseAsString,
  minDepth: parseAsString,
  maxDist: parseAsString,
  minRc: parseAsString,
};
const NO_NUMBERS = { minVol: "", minDepth: "", maxDist: "", minRc: "" };

// A search also asks the server for matches outside the loaded list, once the
// text is this long and hasn't changed for this time.
const SEARCH_MIN_CHARS = 3;
const SEARCH_PAUSE_MS = 400;

type Props = {
  /** The most traded markets. */
  rows: TableRow[];
  /** `rows` is only the first part of the list; the rest is loading. */
  loading: boolean;
  /** Numbers for the filter buttons until the whole list is here. */
  initialTotals: ListTotals;
};

const DEFAULT_SORT = "days:asc";

// One-tap "quick screens" — curated starter views built from the sorts the
// table already supports (column ids: delta, delta24h, depth, rc, volume24h,
// days). Lowers the cold-start cost of the screener for newcomers without
// adding any new query surface. `live` arms the existing "Live only" toggle.
const QUICK_SCREENS: { label: string; sort: string; live?: boolean; hint: string }[] = [
  { label: "Closing soon", sort: "days:asc", hint: "Ending soonest first — short-dated bets" },
  { label: "Near the line", sort: "delta:asc", live: true, hint: "Price closest to the level that decides the market" },
  { label: "Biggest movers", sort: "delta24h:desc", hint: "Largest 24h odds shifts" },
  { label: "Deepest books", sort: "depth:desc", hint: "Most order-book liquidity to size into" },
  { label: "Could flip soon", sort: "rc:desc", live: true, hint: "Price near its line, end date close, high volume" },
  { label: "Most traded", sort: "volume24h:desc", hint: "Busiest markets by 24h volume" },
  { label: "Most competitive", sort: "competitive", hint: "Closest to a 50/50 coin-flip" },
];

// Numeric MIN/MAX screener filters. Keys index the local filter state; all map
// to fields already on TableRow, so this is pure client-side filtering.
const FILTER_FIELDS = [
  { key: "minVol", label: "Min 24h vol ($)", ph: "e.g. 5000" },
  { key: "minDepth", label: "Min depth ($)", ph: "e.g. 1000" },
  { key: "maxDist", label: "Max distance (%)", ph: "e.g. 5" },
  { key: "minRc", label: "Min flip score", ph: "0–100" },
] as const;

function parseSort(s: string): SortingState {
  if (!s) return [];
  const idx = s.lastIndexOf(":");
  if (idx <= 0) return [{ id: s, desc: true }];
  const id = s.slice(0, idx);
  const dir = s.slice(idx + 1);
  if (!id) return [];
  return [{ id, desc: dir === "desc" }];
}

function serializeSort(sorting: SortingState): string | null {
  if (sorting.length === 0) return null;
  const s = sorting[0];
  const v = `${s.id}:${s.desc ? "desc" : "asc"}`;
  return v === DEFAULT_SORT ? null : v;
}

export function Screener({ rows: topRows, loading, initialTotals }: Props) {
  const [active, setActive] = useQueryState("subtype", familyParser);
  const [sortParam, setSortParam] = useQueryState("sort", sortParser);
  const [{ q: search }, setSearch] = useTypedQuery(searchParsers);
  const [ticker, setTicker] = useQueryState("ticker", tickerParser);
  const [starredFlag, setStarredFlag] = useQueryState("starred", starredParser);
  const [liveFlag, setLiveFlag] = useQueryState("live", liveParser);

  const { starred } = useStarred();
  const [density, setDensity] = useDensity();
  const isStarredOn = starredFlag === "1";
  const isLiveOn = liveFlag === "1";

  const [showFilters, setShowFilters] = useState(false);
  const [numFilters, setNumFilters] = useTypedQuery(numberParsers);
  const nf = useMemo(
    () => ({
      minVol: parseFloat(numFilters.minVol),
      minDepth: parseFloat(numFilters.minDepth),
      maxDist: parseFloat(numFilters.maxDist),
      minRc: parseFloat(numFilters.minRc),
    }),
    [numFilters],
  );
  const numFilterCount = Object.values(numFilters).filter((v) => v.trim() !== "").length;

  // Filtering lags behind the search box when the browser is busy, so typing
  // stays smooth.
  const text = useDeferredValue(search).trim().toLowerCase();
  const settledText = useSettled(text, SEARCH_PAUSE_MS);

  // The loaded list holds only the most traded markets. A search or the
  // Starred filter can match others, so those are asked for by name or id.
  const query = useMemo((): MarketQuery | null => {
    if (settledText.length >= SEARCH_MIN_CHARS) return { text: settledText };
    if (isStarredOn && starred.size > 0) return { ids: [...starred] };
    return null;
  }, [settledText, isStarredOn, starred]);
  const extra = useMarketRows(query);
  const allRows = useMemo(() => {
    if (!extra.data) return topRows;
    const known = new Set(topRows.map((r) => r.id));
    return [...topRows, ...extra.data.filter((r) => !known.has(r.id))];
  }, [topRows, extra.data]);

  const withOdds = useLiveOdds(allRows);
  // Markets that Polymarket has closed since the last data refresh.
  const rows = useMemo(() => withOdds.filter((r) => !r.closed), [withOdds]);

  // "competitive" is an alternate sort that isn't a table column (closeness to
  // 50/50). In that mode we pre-sort the rows ourselves and hand the table an
  // empty SortingState — both the desktop table (react-table) and the mobile
  // list preserve input order when sorting is empty. Clicking any column header
  // sets a real sort and exits competitive mode naturally.
  const isCompetitive = sortParam === "competitive";
  const sorting = useMemo(
    () => (isCompetitive ? [] : parseSort(sortParam)),
    [sortParam, isCompetitive],
  );
  const setSorting = (next: SortingState) => {
    setSortParam(serializeSort(next), { shallow: true });
  };

  const totals = useMemo(
    () => (loading ? initialTotals : listTotals(rows)),
    [loading, initialTotals, rows],
  );

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (active !== "all" && chipFamily(r.family) !== active) return false;
      if (ticker && r.symbol !== ticker) return false;
      if (isStarredOn && !starred.has(r.id)) return false;
      if (isLiveOn && r.liveState !== "live") return false;
      if (text && !r.question.toLowerCase().includes(text)) return false;
      // Numeric range filters (blank input parses to NaN = inactive).
      if (!Number.isNaN(nf.minVol) && r.volume24h < nf.minVol) return false;
      if (!Number.isNaN(nf.minDepth) && (r.liquidity ?? 0) < nf.minDepth) return false;
      if (!Number.isNaN(nf.maxDist)) {
        const distance = distanceFromLine(r);
        if (distance == null || distance * 100 > nf.maxDist) return false;
      }
      if (!Number.isNaN(nf.minRc) && (r.rc ?? -1) < nf.minRc) return false;
      return true;
    });
  }, [rows, active, ticker, isStarredOn, starred, isLiveOn, text, nf]);

  // Apply the "competitive" (closeness-to-50/50) pre-sort when active; markets
  // with no implied price sink to the bottom.
  const displayRows = useMemo(() => {
    if (!isCompetitive) return filtered;
    const dist = (r: TableRow) =>
      r.impliedYes == null
        ? Number.POSITIVE_INFINITY
        : Math.abs(r.impliedYes - 0.5);
    return [...filtered].sort((a, b) => dist(a) - dist(b));
  }, [filtered, isCompetitive]);

  const showTickerRow =
    (active === "all" || active === "binance_price") &&
    totals.tickers.length > 0;

  const filtersActive =
    active !== "all" ||
    ticker !== "" ||
    isStarredOn ||
    isLiveOn ||
    numFilterCount > 0 ||
    search.trim() !== "";

  const { save: saveFilter } = useSavedFilters();

  function onSaveView() {
    const suggested = [
      active !== "all" ? familyMeta(active).label : null,
      ticker || null,
      search.trim() ? `"${search.trim()}"` : null,
      isStarredOn ? "starred" : null,
      isLiveOn ? "live" : null,
    ]
      .filter(Boolean)
      .join(" · ");
    const name = window.prompt(
      "Name this view:",
      suggested || "Custom view",
    );
    if (!name || !name.trim()) return;
    saveFilter({
      name: name.trim(),
      subtype: active === "all" ? null : active,
      ticker: ticker || null,
      search: search.trim() || null,
      starred: isStarredOn,
      live: isLiveOn,
      sort: sortParam === DEFAULT_SORT ? null : sortParam,
      numbers: numFilters,
    });
    toast.success(`Saved "${name.trim()}" to your watchlists.`);
  }

  const applyQuickScreen = useCallback(
    (p: (typeof QUICK_SCREENS)[number]) => {
      setSortParam(p.sort === DEFAULT_SORT ? null : p.sort, { shallow: true });
      setLiveFlag(p.live ? "1" : null, { shallow: true });
    },
    [setSortParam, setLiveFlag],
  );
  const activeQuickScreen = (p: (typeof QUICK_SCREENS)[number]) =>
    (sortParam || DEFAULT_SORT) === p.sort && !!p.live === isLiveOn;

  const resetAll = useCallback(() => {
    setActive(null, { shallow: true });
    setTicker(null, { shallow: true });
    setStarredFlag(null, { shallow: true });
    setLiveFlag(null, { shallow: true });
    setSearch({ q: "" });
    setNumFilters(NO_NUMBERS);
  }, [setActive, setTicker, setStarredFlag, setLiveFlag, setSearch, setNumFilters]);

  // The movers bar can ask for a market that a filter hides.
  useEffect(() => {
    function onFocus(ev: Event) {
      const id = (ev as CustomEvent<string>).detail;
      if (!filtered.some((r) => r.id === id)) resetAll();
    }
    window.addEventListener("auspex:focus-market", onFocus);
    return () => window.removeEventListener("auspex:focus-market", onFocus);
  }, [filtered, resetAll]);

  return (
    <section className="border-t border-border">
      <KeyboardShortcuts onClearFilters={resetAll} hasFilters={filtersActive} />
      <div className="mx-auto max-w-[1480px]">
        <div className="flex flex-col gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <SearchBar value={search} onChange={(q) => setSearch({ q })} />
            {filtersActive ? (
              <>
                <button
                  type="button"
                  onClick={resetAll}
                  className="inline-flex items-center gap-1 rounded-full bg-zinc-800/60 px-2 py-1 text-[11px] font-medium text-muted ring-1 ring-border hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                  Clear filters
                </button>
                <button
                  type="button"
                  onClick={onSaveView}
                  className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2 py-1 text-[11px] font-medium text-accent ring-1 ring-accent/40 hover:bg-accent/25"
                  title="Save the current filter combination as a named view in /watchlists"
                >
                  <BookmarkPlus className="h-3 w-3" />
                  Save view
                </button>
              </>
            ) : null}
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowFilters((s) => !s)}
                aria-pressed={numFilterCount > 0}
                aria-expanded={showFilters}
                title="Filter by volume, depth, distance, flip score"
                className={
                  numFilterCount > 0
                    ? "inline-flex items-center gap-1.5 rounded-full bg-accent/15 px-2.5 py-1 text-[12px] font-medium text-accent ring-1 ring-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    : "inline-flex items-center gap-1.5 rounded-full bg-zinc-700/40 px-2.5 py-1 text-[12px] font-medium text-zinc-200 ring-1 ring-zinc-500/40 hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                }
              >
                <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                Filters
                {numFilterCount > 0 ? (
                  <span className="tabular text-[10px] opacity-80">{numFilterCount}</span>
                ) : null}
              </button>
              <button
                type="button"
                onClick={() => setDensity(density === "compact" ? "default" : "compact")}
                className={
                  density === "compact"
                    ? "hidden items-center gap-1.5 rounded-full md:inline-flex bg-accent/15 px-2.5 py-1 text-[12px] font-medium text-accent ring-1 ring-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    : "hidden items-center gap-1.5 rounded-full md:inline-flex bg-zinc-700/40 px-2.5 py-1 text-[12px] font-medium text-zinc-200 ring-1 ring-zinc-500/40 hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                }
                title="Smaller rows, so more markets fit on the screen"
                aria-pressed={density === "compact"}
              >
                <AlignJustify className="h-3 w-3" aria-hidden="true" />
                Compact
              </button>
              <button
                type="button"
                onClick={() => setLiveFlag(isLiveOn ? null : "1", { shallow: true })}
                className={
                  isLiveOn
                    ? "inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[12px] font-medium text-emerald-200 ring-1 ring-emerald-400/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
                    : "inline-flex items-center gap-1.5 rounded-full bg-zinc-700/40 px-2.5 py-1 text-[12px] font-medium text-zinc-200 ring-1 ring-zinc-500/40 hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
                }
                title="Only markets that settle on a price we can follow live"
                aria-pressed={isLiveOn}
              >
                <Activity
                  className={
                    isLiveOn ? "h-3 w-3 text-emerald-300" : "h-3 w-3 text-zinc-400"
                  }
                  aria-hidden="true"
                />
                Live only
                <span className="tabular text-[10px] opacity-70">{totals.live}</span>
              </button>
              <button
                type="button"
                onClick={() => setStarredFlag(isStarredOn ? null : "1", { shallow: true })}
                className={
                  isStarredOn
                    ? "inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-[12px] font-medium text-amber-200 ring-1 ring-amber-400/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                    : "inline-flex items-center gap-1.5 rounded-full bg-zinc-700/40 px-2.5 py-1 text-[12px] font-medium text-zinc-200 ring-1 ring-zinc-500/40 hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                }
                title="Show only starred markets"
                aria-pressed={isStarredOn}
              >
                <span className={isStarredOn ? "text-amber-300" : "text-zinc-400"} aria-hidden="true">
                  ★
                </span>
                Starred
                <span className="tabular text-[10px] opacity-70">{starred.size}</span>
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-2">
              Quick screens
            </span>
            {QUICK_SCREENS.map((p) => {
              const on = activeQuickScreen(p);
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => applyQuickScreen(p)}
                  aria-pressed={on}
                  title={p.hint}
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    on
                      ? "bg-accent/15 text-accent ring-accent/40"
                      : "bg-zinc-700/40 text-zinc-200 ring-zinc-500/40 hover:brightness-125",
                  )}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <SubtypeFilter
            active={active}
            onChange={(next) =>
              setActive(next === "all" ? null : next, { shallow: true })
            }
            counts={totals.families}
          />
          {showTickerRow ? (
            <TickerChips
              options={totals.tickers}
              active={ticker}
              onChange={(next) => setTicker(next || null, { shallow: true })}
            />
          ) : null}
          {showFilters ? (
            <div className="rounded-md border border-border bg-surface/40 p-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {FILTER_FIELDS.map((f) => (
                  <label key={f.key} className="flex flex-col gap-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-2">
                      {f.label}
                    </span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      value={numFilters[f.key]}
                      placeholder={f.ph}
                      onChange={(e) =>
                        setNumFilters({ [f.key]: e.target.value })
                      }
                      className="w-full rounded-md border border-border bg-background px-2 py-1 text-[12px] tabular text-foreground placeholder:text-muted-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    />
                  </label>
                ))}
              </div>
              {numFilterCount > 0 ? (
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setNumFilters(NO_NUMBERS)}
                    className="text-[11px] text-muted hover:text-foreground"
                  >
                    Clear filters
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        <MarketTable
          rows={displayRows}
          sorting={sorting}
          onSortingChange={setSorting}
          onClearFilters={filtersActive ? resetAll : undefined}
          density={density}
          loading={loading || (query !== null && extra.loading) || text !== settledText}
        />
      </div>
    </section>
  );
}

/** A value once it has stayed the same for `ms`. */
function useSettled(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}
