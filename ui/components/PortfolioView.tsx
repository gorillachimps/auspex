"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  X,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { csvFilename, downloadCsv, toCsv } from "@/lib/csv";
import { stageOf, type Position } from "@/lib/dataApi";
import {
  fmtAgoWithSuffix,
  fmtPctSigned,
  fmtUSD,
  fmtUSDSigned,
  positionCloses,
} from "@/lib/format";
import { canClaim, claimableUsd } from "@/lib/redeem";
import { useClobSession } from "@/lib/useClobSession";
import { useMarketLookup } from "@/lib/useMarketLookup";
import { usePositionActions, type PositionActions } from "@/lib/usePositionActions";
import { useUserPositions } from "@/lib/useUserPositions";
import { LowOfferDialog } from "./LowOfferDialog";
import { MarketLink } from "./MarketLink";
import { MobilePositionList } from "./MobilePositionList";
import { PositionButton } from "./PositionButton";
import { SessionNotice } from "./SessionNotice";
import { SortableTh, Td, Th, type SortDir } from "./ui/DataTable";
import { EmptyState } from "./ui/EmptyState";
import { LoadingState } from "./ui/LoadingState";

type SortKey =
  | "market"
  | "side"
  | "shares"
  | "avgPrice"
  | "curPrice"
  | "value"
  | "pnl"
  | "endDate";

const sum = (positions: Position[], key: "currentValue" | "cashPnl") =>
  positions.reduce((s, p) => s + p[key], 0);

export function PortfolioView() {
  const session = useClobSession();
  const { positions, loading, error, fetchedAt, refresh } = useUserPositions(
    session.funderAddress,
  );
  const actions = usePositionActions(refresh);
  // Best winners on top.
  const [sortKey, setSortKey] = useState<SortKey>("pnl");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [query, setQuery] = useState("");
  // Positions that settled at zero stay in the account forever, so they are
  // left out until asked for.
  const [showDone, setShowDone] = useState(false);
  const [confirmingCloseAll, setConfirmingCloseAll] = useState(false);

  function setSort(next: SortKey) {
    if (next === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(next);
    setSortDir(next === "market" || next === "endDate" ? "asc" : "desc");
  }

  const { open, won, done } = useMemo(() => {
    const by = { open: [], won: [], done: [] } as Record<
      "open" | "won" | "done",
      Position[]
    >;
    for (const p of positions ?? []) by[stageOf(p)].push(p);
    return by;
  }, [positions]);

  const listed = useMemo(
    () => (showDone ? [...open, ...won, ...done] : [...open, ...won]),
    [open, won, done, showDone],
  );
  const shown = useMemo(
    () => sortPositions(listed, query, sortKey, sortDir),
    [listed, query, sortKey, sortDir],
  );

  const pages = useMarketLookup(open.map((p) => p.asset));
  const hasPage = (p: Position) => p.asset in pages;

  if (!session.funderAddress) {
    return <SessionNotice session={session} what="positions" />;
  }
  if (!positions) {
    return (
      <div className="mt-8">
        {error ? (
          <EmptyState
            title="Couldn't load your positions"
            body={error}
            tone="error"
            cta={<PlainButton onClick={refresh}>Try again</PlainButton>}
          />
        ) : (
          <LoadingState
            variant="panel"
            title="Loading your positions…"
            body="Fetching them from Polymarket."
          />
        )}
      </div>
    );
  }

  const doneToggle =
    done.length > 0 ? (
      <button
        type="button"
        onClick={() => setShowDone((v) => !v)}
        className="text-[12px] text-accent hover:underline"
      >
        {showDone
          ? "Hide positions worth nothing"
          : `Show ${done.length} position${done.length === 1 ? "" : "s"} worth nothing`}
      </button>
    ) : null;

  if (listed.length === 0) {
    return (
      <div className="mt-8">
        <EmptyState
          title="No open positions"
          body="Shares you buy appear here."
          cta={doneToggle}
        />
      </div>
    );
  }

  const openValue = sum(open, "currentValue");
  const pnl = fmtUSDSigned(sum(open, "cashPnl"));
  const { sellingAll } = actions;

  return (
    <div className="mt-6">
      {actions.lowOffer ? (
        <LowOfferDialog
          offer={actions.lowOffer}
          onAnswer={actions.answerLowOffer}
        />
      ) : null}
      <div className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-border bg-surface/40 px-3 py-2">
        <Stat label="Open positions" value={open.length.toLocaleString()} />
        <Dot />
        <Stat label="Worth now" value={fmtUSD(openValue)} />
        <Dot />
        <Stat
          label="Unrealized P&L"
          value={`${pnl.sign > 0 ? "+" : ""}${pnl.text}`}
          tone={pnl.sign > 0 ? "emerald" : pnl.sign < 0 ? "rose" : "neutral"}
        />
        {won.length > 0 ? (
          <>
            <Dot />
            <RedeemAll positions={won} actions={actions} />
          </>
        ) : null}
        <UpdatedAgo at={fetchedAt} />
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setConfirmingCloseAll(true)}
            disabled={open.length === 0 || !actions.canSell}
            className="inline-flex items-center gap-1 rounded-md border border-rose-400/40 bg-rose-500/10 px-2 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {sellingAll ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <XCircle className="h-3 w-3" aria-hidden="true" />
            )}
            {sellingAll
              ? `Closing ${sellingAll.done} / ${sellingAll.total}…`
              : "Close all"}
          </button>
          <PlainButton onClick={() => exportCsv(positions)}>
            <Download className="h-3 w-3" aria-hidden="true" />
            Export CSV
          </PlainButton>
          <PlainButton onClick={refresh} disabled={loading}>
            {loading ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
            )}
            Refresh
          </PlainButton>
        </div>
      </div>

      {confirmingCloseAll ? (
        <div className="mb-4 rounded-md border border-rose-400/40 bg-rose-500/10 p-3">
          <div className="text-[12px] font-semibold text-rose-200">
            Close all {open.length} open positions?
          </div>
          <p className="mt-1 text-[12px] text-rose-100/90">
            Auspex sells them one after the other at the market price. They are
            worth about{" "}
            <span className="tabular font-semibold">{fmtUSD(openValue)}</span>{" "}
            now. A position stays open when buyers pay much less than the value
            shown.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <PlainButton onClick={() => setConfirmingCloseAll(false)}>
              Cancel
            </PlainButton>
            <button
              type="button"
              onClick={() => {
                setConfirmingCloseAll(false);
                actions.sellAll(open);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-rose-400/60 bg-rose-500/20 px-3 py-1.5 text-[12px] font-semibold text-rose-100 hover:bg-rose-500/30"
            >
              <XCircle className="h-3 w-3" aria-hidden="true" />
              Close all
            </button>
          </div>
        </div>
      ) : null}

      {listed.length > 4 ? (
        <div className="relative mb-3 max-w-sm">
          <Search
            className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-2"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter positions by market…"
            aria-label="Filter positions by market"
            className="w-full rounded-md border border-border-strong bg-surface px-7 py-1.5 text-[12px] text-foreground placeholder:text-muted-2 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/40"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-2 hover:bg-surface-2 hover:text-foreground"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}

      {shown.length === 0 ? (
        <div className="rounded-md border border-border bg-surface/40 px-6 py-10 text-center text-sm text-muted">
          No positions match your filter.{" "}
          <button
            type="button"
            onClick={() => setQuery("")}
            className="text-accent hover:underline"
          >
            Clear search
          </button>
        </div>
      ) : (
        <>
          <MobilePositionList
            positions={shown}
            listed={hasPage}
            actions={actions}
          />
          <div className="hidden overflow-x-auto rounded-md border border-border bg-surface/20 sm:block">
            <table className="w-full min-w-[1080px] border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  {(
                    [
                      ["market", "Market"],
                      ["side", "Side"],
                      ["shares", "Shares"],
                      ["avgPrice", "Avg"],
                      ["curPrice", "Current"],
                      ["value", "Value"],
                      ["pnl", "P&L"],
                      ["endDate", "Closes"],
                    ] as const
                  ).map(([key, label]) => (
                    <SortableTh
                      key={key}
                      sortKey={key}
                      current={sortKey}
                      dir={sortDir}
                      onClick={setSort}
                    >
                      {label}
                    </SortableTh>
                  ))}
                  <Th />
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => (
                  <PositionRow
                    key={p.asset}
                    position={p}
                    listed={hasPage(p)}
                    actions={actions}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <p className="text-[11px] text-muted-2">
          Positions and prices come from Polymarket. Selling can bring in less
          than the value shown when few people are buying.
        </p>
        {doneToggle}
      </div>
    </div>
  );
}

function sortPositions(
  positions: Position[],
  query: string,
  key: SortKey,
  direction: SortDir,
): Position[] {
  const q = query.trim().toLowerCase();
  const dir = direction === "asc" ? 1 : -1;
  const endOf = (p: Position) => (p.endDate ? Date.parse(p.endDate) : NaN);
  return positions
    .filter((p) => !q || p.title.toLowerCase().includes(q))
    .sort((a, b) => {
      switch (key) {
        case "market":
          return a.title.localeCompare(b.title) * dir;
        case "side":
          return a.outcome.localeCompare(b.outcome) * dir;
        case "shares":
          return (a.size - b.size) * dir;
        case "avgPrice":
          return (a.avgPrice - b.avgPrice) * dir;
        case "curPrice":
          return (a.curPrice - b.curPrice) * dir;
        case "value":
          return (a.currentValue - b.currentValue) * dir;
        case "pnl":
          return (a.cashPnl - b.cashPnl) * dir;
        case "endDate": {
          // Positions without an end date come last in both directions.
          const [ea, eb] = [endOf(a), endOf(b)];
          if (isNaN(ea) || isNaN(eb)) return Number(isNaN(ea)) - Number(isNaN(eb));
          return (ea - eb) * dir;
        }
      }
    });
}

function exportCsv(positions: Position[]) {
  const headers = [
    "market",
    "outcome",
    "shares",
    "avg_price",
    "current_price",
    "current_value_usdc",
    "cash_pnl_usdc",
    "percent_pnl",
    "redeemable",
    "end_date",
    "slug",
    "asset",
    "condition_id",
  ];
  const rows = positions.map((p) => [
    p.title,
    p.outcome,
    p.size,
    p.avgPrice,
    p.curPrice,
    p.currentValue,
    p.cashPnl,
    p.percentPnl,
    p.redeemable,
    p.endDate ?? "",
    p.slug,
    p.asset,
    p.conditionId,
  ]);
  downloadCsv(csvFilename("positions"), toCsv(headers, rows));
}

function PositionRow({
  position: p,
  listed,
  actions,
}: {
  position: Position;
  listed: boolean;
  actions: PositionActions;
}) {
  const pnl = fmtUSDSigned(p.cashPnl);
  const { text: closes, urgency } = positionCloses(
    p.redeemable ? null : p.endDate, // it has closed already
  );
  return (
    <tr className="border-b border-border hover:bg-surface/40">
      <Td>
        <MarketLink
          slug={p.slug}
          title={p.title}
          listed={listed}
          className="block max-w-[26rem] truncate text-[12px] text-foreground"
        />
      </Td>
      <Td>
        <span
          className={cn(
            "rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ring-1",
            p.outcomeIndex === 0
              ? "bg-emerald-500/15 text-emerald-200 ring-emerald-400/30"
              : "bg-rose-500/15 text-rose-200 ring-rose-400/30",
          )}
        >
          {p.outcome}
        </span>
        {stageOf(p) === "won" ? (
          <span className="ml-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-200 ring-1 ring-amber-400/30">
            settled
          </span>
        ) : null}
      </Td>
      <Td>
        <span className="tabular text-foreground">{p.size.toFixed(2)}</span>
      </Td>
      <Td>
        <span className="tabular text-[12px] text-muted">
          {p.avgPrice > 0 ? `$${p.avgPrice.toFixed(3)}` : "—"}
        </span>
      </Td>
      <Td>
        <span className="tabular text-foreground">${p.curPrice.toFixed(3)}</span>
      </Td>
      <Td>
        <span className="tabular text-foreground">
          {fmtUSD(p.currentValue)}
        </span>
      </Td>
      <Td>
        <div className="flex flex-col leading-tight">
          <span
            className={cn(
              "tabular text-[12px] font-medium",
              pnl.sign > 0
                ? "text-emerald-300"
                : pnl.sign < 0
                  ? "text-rose-300"
                  : "text-muted",
            )}
          >
            {pnl.sign > 0 ? "+" : ""}
            {pnl.text}
          </span>
          <span className="tabular text-[10px] text-muted-2">
            {fmtPctSigned(p.percentPnl)}
          </span>
        </div>
      </Td>
      <Td>
        <span
          className={cn(
            "tabular text-[12px]",
            urgency === "urgent"
              ? "text-rose-300"
              : urgency === "soon"
                ? "text-amber-300"
                : urgency === "ended"
                  ? "text-muted-2"
                  : "text-muted",
          )}
          title={p.endDate}
        >
          {closes}
        </span>
      </Td>
      <Td>
        <div className="inline-flex items-center gap-1.5">
          <PositionButton position={p} actions={actions} />
          <a
            href={`https://polymarket.com/market/${p.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted hover:text-foreground"
            aria-label="Open on Polymarket"
            title="Open on Polymarket"
          >
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>
      </Td>
    </tr>
  );
}

/** Claims every settled position at once, or links to where that can be done. */
function RedeemAll({
  positions,
  actions,
}: {
  positions: Position[];
  actions: PositionActions;
}) {
  const style =
    "inline-flex items-center gap-1.5 rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-[12px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40";
  const { claim, claiming } = actions;
  const here = positions.filter(canClaim);
  if (claim && here.length > 0) {
    return (
      <button
        type="button"
        onClick={() => claim(here)}
        disabled={claiming}
        title={`Claim ${here.length} settled position${here.length === 1 ? "" : "s"}, without gas`}
        className={style}
      >
        {claiming ? (
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
        ) : null}
        Redeem {fmtUSD(claimableUsd(here))}
      </button>
    );
  }
  return (
    <a
      href="https://polymarket.com/portfolio"
      target="_blank"
      rel="noopener noreferrer"
      title={`Claim ${positions.length} settled position${positions.length === 1 ? "" : "s"} on Polymarket`}
      className={style}
    >
      Redeem {fmtUSD(claimableUsd(positions))} on Polymarket
      <ExternalLink className="h-3 w-3" aria-hidden="true" />
    </a>
  );
}

/** Counts up by itself, so that only this label is redrawn every second. */
function UpdatedAgo({ at }: { at: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (at == null) return null;
  return (
    <span
      className="tabular text-[10px] text-muted-2"
      title={new Date(at).toLocaleTimeString()}
    >
      Updated {fmtAgoWithSuffix(Math.max(0, now - at))}
    </span>
  );
}

function Dot() {
  return (
    <span className="text-border-strong" aria-hidden="true">
      ·
    </span>
  );
}

function PlainButton({
  onClick,
  disabled,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-1 rounded-md border border-border-strong bg-surface px-2 py-1 text-[11px] font-medium text-muted hover:bg-surface-2 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function Stat({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: string;
  tone?: "neutral" | "emerald" | "rose";
}) {
  return (
    <div className="flex flex-col leading-tight">
      <span className="text-[10px] uppercase tracking-wider text-muted-2">
        {label}
      </span>
      <span
        className={cn(
          "tabular text-[13px] font-semibold",
          tone === "emerald"
            ? "text-emerald-300"
            : tone === "rose"
              ? "text-rose-300"
              : "text-foreground",
        )}
      >
        {value}
      </span>
    </div>
  );
}
