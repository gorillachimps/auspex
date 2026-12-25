import { z } from "zod";
import { DEFAULT_TAKER_FEE_RATE } from "./fees";

export const FamilySchema = z.enum([
  "binance_price",
  "up_down",
  "fdv_after_launch",
  "token_launch",
  "holdings_event",
  "public_sale",
  "subjective",
  "unmatched",
]);
export type Family = z.infer<typeof FamilySchema>;

export const LiveStateSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("live"),
    current_value: z.number(),
    already_triggered: z.boolean().optional(),
    distance_to_trigger_pct: z.number().nullable().optional(),
  }),
  z.object({ state: z.literal("deferred") }),
]);

export const EnrichedMarketSchema = z
  .object({
    id: z.string(),
    question: z.string(),
    slug: z.string(),
    end_date: z.string().nullable().optional(),
    volume_total: z.number().nullable().optional(),
    volume_24h: z.number().nullable().optional(),
    liquidity: z.number().nullable().optional(),
    best_bid: z.number().nullable().optional(),
    best_ask: z.number().nullable().optional(),
    implied_yes: z.number().nullable().optional(),
    one_hour_change: z.number().nullable().optional(),
    one_day_change: z.number().nullable().optional(),
    one_week_change: z.number().nullable().optional(),
    one_month_change: z.number().nullable().optional(),
    neg_risk: z.boolean().optional(),
    tick_size: z.number().optional(),
    token_yes: z.string().optional(),
    token_no: z.string().optional(),
    condition_id: z.string().nullable().optional(),
    fee_rate: z.number().nullable().optional(),
    /** Names of the two outcomes when they aren't Yes and No. */
    outcomes: z.tuple([z.string(), z.string()]).optional(),
    family: FamilySchema,
    // Pipeline emits `source: null` for many markets; projectToRow already does
    // `m.source ?? null`, but a bare .optional() rejected null and silently
    // dropped ~72 markets from the screener. Accept null.
    source: z.string().nullable().optional(),
    pair: z.string().optional(),
    symbol: z.string().optional(),
    entity: z.string().optional(),
    action: z.string().optional(),
    asset: z.string().optional(),
    project: z.string().nullable().optional(),
    launch_by: z.string().nullable().optional(),
    observation: z.enum(["touch", "close"]).optional(),
    threshold_value: z.number().optional(),
    threshold_upper: z.number().optional(),
    threshold_op: z.string().optional(),
    currency: z.string().optional(),
    live: LiveStateSchema.optional(),
    resolution_confidence: z.number().nullable().optional(),
  })
  .passthrough();
export type EnrichedMarket = z.infer<typeof EnrichedMarketSchema>;

export type TableRow = {
  id: string;
  question: string;
  slug: string;
  family: Family;
  source: string | null;
  pair: string | null;
  symbol: string | null;
  currency: string | null;
  entity: string | null;
  action: string | null;
  asset: string | null;
  /** Token IDs needed to place orders (Conditional Token IDs). */
  tokenYes: string | null;
  tokenNo: string | null;
  tickSize: number | null;
  negRisk: boolean;
  impliedYes: number | null;
  bestBid: number | null;
  bestAsk: number | null;
  /** Latest price in USD, for price markets. */
  currentValue: number | null;
  /** The level, or the lower end of a "between" range. */
  thresholdValue: number | null;
  /** ">=", "<=" or "between". */
  thresholdOp: string | null;
  /** Share of the current price it still has to move for YES. Zero or negative:
   *  on the YES side now, by that margin. See lib/priceRule.ts. */
  distancePct: number | null;
  /** The level was touched in a market where any touch counts, so YES is
   *  decided. Never true for markets settled on one closing price. */
  alreadyTriggered: boolean;
  liveState: "live" | "deferred";
  /** Flip score, 0-100: how easily the outcome can still change. */
  rc: number | null;
  endDate: string | null;
  oneHourChange: number | null;
  oneDayChange: number | null;
  oneWeekChange: number | null;
  oneMonthChange: number | null;
  volumeTotal: number;
  volume24h: number;
  liquidity: number | null;

  // Fields below are left out of a row when they don't apply, because the home
  // page sends 500 rows to every visitor.

  /** "touch": any trade at the level decides the market. "close": one closing
   *  price at the end date decides it. */
  observation?: "touch" | "close";
  /** Upper end of a "between" range. */
  thresholdUpper?: number;
  /** Names of the two outcomes when they aren't Yes and No. */
  outcomes?: [string, string];
  /** Project a launch market is about. */
  project?: string;
  /** Last day (YYYY-MM-DD) on which a launch counts. */
  launchBy?: string;
  /** Polymarket's taker fee rate, when it isn't the usual one (lib/fees.ts). */
  feeRate?: number;
};

/** What Polymarket calls an outcome: "Yes" or "No", in some markets "Up" or
 *  "Down". */
export function outcomeName(
  r: Pick<TableRow, "outcomes"> | null | undefined,
  side: "yes" | "no",
): string {
  if (r?.outcomes) return r.outcomes[side === "yes" ? 0 : 1];
  return side === "yes" ? "Yes" : "No";
}

export function projectToRow(m: EnrichedMarket): TableRow {
  const live = m.live;
  const isLive = live?.state === "live";
  const row: TableRow = {
    id: m.id,
    question: m.question,
    slug: m.slug,
    family: m.family,
    source: m.source ?? null,
    pair: m.pair ?? null,
    symbol: m.symbol ?? null,
    currency: m.currency ?? null,
    entity: m.entity ?? null,
    action: m.action ?? null,
    asset: m.asset ?? null,
    tokenYes: m.token_yes ?? null,
    tokenNo: m.token_no ?? null,
    tickSize: m.tick_size ?? null,
    negRisk: !!m.neg_risk,
    impliedYes: m.implied_yes ?? null,
    bestBid: m.best_bid ?? null,
    bestAsk: m.best_ask ?? null,
    currentValue: isLive ? live.current_value : null,
    thresholdValue: m.threshold_value ?? null,
    thresholdOp: m.threshold_op ?? null,
    distancePct: isLive ? (live.distance_to_trigger_pct ?? null) : null,
    alreadyTriggered: isLive ? !!live.already_triggered : false,
    liveState: live?.state ?? "deferred",
    rc: m.resolution_confidence ?? null,
    endDate: m.end_date ?? null,
    oneHourChange: m.one_hour_change ?? null,
    oneDayChange: m.one_day_change ?? null,
    oneWeekChange: m.one_week_change ?? null,
    oneMonthChange: m.one_month_change ?? null,
    volumeTotal: m.volume_total ?? 0,
    volume24h: m.volume_24h ?? 0,
    liquidity: m.liquidity ?? null,
  };
  if (m.observation) row.observation = m.observation;
  if (m.threshold_upper != null) row.thresholdUpper = m.threshold_upper;
  if (m.outcomes) row.outcomes = m.outcomes;
  if (m.project) row.project = m.project;
  if (m.launch_by) row.launchBy = m.launch_by;
  if (m.fee_rate != null && m.fee_rate !== DEFAULT_TAKER_FEE_RATE) {
    row.feeRate = m.fee_rate;
  }
  return row;
}
