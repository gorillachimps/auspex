"use client";

import { useMemo } from "react";
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Activity } from "lucide-react";
import { useMarketTrades } from "@/lib/useMarketTrades";
import { fmtUSDCompact } from "@/lib/format";

const fmtCompactUSD = fmtUSDCompact;

// Notional-size buckets in USDC. Edges chosen so the most common Polymarket
// fills (~$5–$200 retail) get separated from the rarer-but-significant
// whale fills ($1k+).
const BUCKETS: Array<{ label: string; min: number; max: number }> = [
  { label: "<$50", min: 0, max: 50 },
  { label: "$50–200", min: 50, max: 200 },
  { label: "$200–1k", min: 200, max: 1_000 },
  { label: "$1k–5k", min: 1_000, max: 5_000 },
  { label: "$5k+", min: 5_000, max: Infinity },
];

const BAR_COLOURS = [
  "#374151", // <$50 — quiet retail
  "#4f46e5", // $50–200 — typical retail
  "#7c3aed", // $200–1k — engaged
  "#c026d3", // $1k–5k — sharp / professional
  "#f59e0b", // $5k+ — whale
];

type Props = {
  conditionId: string | null;
  tokenYes: string | null;
  tokenNo: string | null;
};

/**
 * Histogram of fill sizes for this market — answers "is the activity here mostly
 * retail or are there meaningful whales?". Covers the same fills as the
 * recent-trades panel: the latest 200, plus new ones as they happen.
 */
export function TradeSizeDistribution({
  conditionId,
  tokenYes,
  tokenNo,
}: Props) {
  const {
    trades: samples,
    loading,
    error,
  } = useMarketTrades({ conditionId, tokenYes, tokenNo });

  const buckets = useMemo(() => {
    const counts = BUCKETS.map(() => 0);
    const totals = BUCKETS.map(() => 0);
    for (const s of samples) {
      for (let i = 0; i < BUCKETS.length; i++) {
        const b = BUCKETS[i];
        if (s.notionalUsd >= b.min && s.notionalUsd < b.max) {
          counts[i]++;
          totals[i] += s.notionalUsd;
          break;
        }
      }
    }
    return BUCKETS.map((b, i) => ({
      label: b.label,
      count: counts[i],
      totalUsd: totals[i],
    }));
  }, [samples]);

  const totalFills = samples.length;
  const totalUsd = useMemo(
    () => samples.reduce((s, x) => s + x.notionalUsd, 0),
    [samples],
  );

  return (
    <section className="rounded-md border border-border bg-surface/40 p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted-2">
          <Activity className="h-3 w-3" aria-hidden="true" />
          Trade size distribution
        </h3>
        <span className="text-[10px] text-muted-2">
          {totalFills === 0
            ? ""
            : `${totalFills} fill${totalFills === 1 ? "" : "s"} · ${fmtCompactUSD(totalUsd)} volume`}
        </span>
      </div>

      {totalFills === 0 ? (
        <div className="grid h-32 place-items-center text-[11px] text-muted-2">
          {loading
            ? "Loading trades…"
            : error
              ? "Couldn't load earlier trades. New ones will be counted here."
              : "No trades yet."}
        </div>
      ) : (
        <div className="h-32">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={buckets}
              margin={{ top: 4, right: 4, left: -20, bottom: 0 }}
            >
              <XAxis
                dataKey="label"
                tick={{ fill: "#5d6478", fontSize: 10 }}
                axisLine={{ stroke: "#1d2230" }}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: "#5d6478", fontSize: 10 }}
                axisLine={{ stroke: "#1d2230" }}
                tickLine={false}
                width={30}
              />
              <Tooltip
                cursor={{ fill: "#1d2230", opacity: 0.4 }}
                contentStyle={{
                  background: "#0d0f14",
                  border: "1px solid #2a3142",
                  borderRadius: 4,
                  fontSize: 11,
                  padding: "6px 8px",
                }}
                labelStyle={{ color: "#e6e8ee", marginBottom: 2 }}
                formatter={(value, _name, item) => {
                  const count = typeof value === "number" ? value : 0;
                  const payload = (item as { payload?: { totalUsd?: number } })
                    ?.payload;
                  const total = payload?.totalUsd ?? 0;
                  return [
                    `${count} fill${count === 1 ? "" : "s"} · ${fmtCompactUSD(total)}`,
                    "Bucket",
                  ];
                }}
              />
              <Bar dataKey="count" radius={[3, 3, 0, 0]}>
                {buckets.map((_, i) => (
                  <Cell key={i} fill={BAR_COLOURS[i]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

