import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ChevronLeft, ExternalLink } from "lucide-react";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { DeltaBar } from "@/components/DeltaBar";
import { RcBar } from "@/components/RcBar";
import { BuyPanel } from "@/components/BuyPanel";
import { StarToggle } from "@/components/StarToggle";
import { PositionCard } from "@/components/PositionCard";
import { OrderBookView } from "@/components/OrderBookView";
import { DepthChart } from "@/components/DepthChart";
import { LivePmImpliedStat } from "@/components/LivePmImpliedStat";
import { TradePressureBar } from "@/components/TradePressureBar";
import { PriceHistoryChart } from "@/components/PriceHistoryChart";
import { RecentTradesView } from "@/components/RecentTradesView";
import { TradeSizeDistribution } from "@/components/TradeSizeDistribution";
import { ShareButtons } from "@/components/ShareButtons";
import { TriggerAlertButton } from "@/components/TriggerAlertButton";
import { DisqusComments } from "@/components/DisqusComments";
import { TopHolders } from "@/components/TopHolders";
import { cn } from "@/lib/cn";
import { getConditionId, getMarketBySlug, getMarkets } from "@/lib/data";
import { outcomeName, type TableRow } from "@/lib/types";
import { getLivePrices } from "@/lib/livePrices";
import { applyLivePrices } from "@/lib/liveOverlay";
import {
  fmtCoinPrice,
  fmtCompactUSD,
  fmtDaysLeft,
  fmtDeadlineDate,
  fmtEtMoment,
  fmtImpliedPct,
  fmtSignedPP,
  fmtSourceLabel,
  urgencyForEnd,
} from "@/lib/format";
import { distanceText, lineText, priceSide } from "@/lib/priceRule";
import { chipFamily, familyMeta, FAMILY_TONE_CLASSES } from "@/lib/families";
import { summarizeRules } from "@/lib/rules";
import { SITE_URL } from "@/lib/env-client";

// ISR: serve cached HTML at the edge, re-render at most every 5 minutes.
// Crawler traffic across the ~1k-URL sitemap was previously a fresh lambda
// render per hit (force-dynamic) and dominated Fluid CPU. Live prices reach
// the user via client hooks (WS mid + polling) regardless of SSR age, and the
// ?copy deep link is read client-side in BuyPanel so it can't force dynamic.
export const revalidate = 300;

// Present (returning nothing) to switch this dynamic-param route from
// per-request rendering to on-demand ISR: each slug renders once on first
// visit, then serves from cache for `revalidate`. Deliberately empty — the
// data pipeline redeploys many times a day, and prebuilding ~1k pages per
// deploy would burn build minutes for pages a crawler may never hit.
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

type Props = {
  params: Promise<{ slug: string }>;
};

/** Search-snippet description: front-load what someone googling the question
 *  actually wants (odds, live value, distance, deadline) before the rules
 *  prose. Week-1 analytics showed market pages rank for question-shaped
 *  queries — the snippet is the ad. Google truncates ~160 chars, so the
 *  numbers go first and the rules tail is free to be cut. */
function metaDescription(row: TableRow): string {
  const bits: string[] = [];
  if (row.impliedYes != null && isFinite(row.impliedYes)) {
    bits.push(
      `Market odds: ${Math.round(row.impliedYes * 100)}% ${outcomeName(row, "yes")}`,
    );
  }
  const distance = distanceText(row);
  if (distance) {
    bits.push(`price ${fmtCoinPrice(row.currentValue)}, ${distance}`);
  }
  const end = fmtDeadlineDate(row.endDate);
  if (end) bits.push(`ends ${end}`);
  const head = bits.join(" · ");
  const rules = summarizeRules(row);
  return head ? `${head}. ${rules}` : rules;
}

/** When the market ends: the exact moment if one price decides it then,
 *  otherwise the last day. New York time, as in Polymarket's rules. */
function endText(row: TableRow): string | null {
  return row.observation === "close" || row.family === "up_down"
    ? fmtEtMoment(row.endDate)
    : fmtDeadlineDate(row.endDate);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const row = await getMarketBySlug(slug);
  if (!row) notFound();
  return {
    title: `${row.question} · Auspex`,
    description: metaDescription(row),
    // row.slug (not the request param) so drifted/legacy slugs that resolve
    // via the base-slug fallback canonicalise to the current URL.
    alternates: { canonical: `/markets/${row.slug}` },
    openGraph: { url: `/markets/${row.slug}` },
  };
}

/** Open markets for the related-markets block, busiest first: the same project
 *  or coin, then the same kind of market. Search visitors often land on a
 *  market that is about to end, and this is their way to the next one. */
function pickRelated(all: TableRow[], current: TableRow, n = 5): TableRow[] {
  const nearness = (r: TableRow) => {
    if (current.project && r.project === current.project) return 0;
    if (current.symbol && r.symbol === current.symbol) return 0;
    if (chipFamily(r.family) === chipFamily(current.family)) return 1;
    return 2;
  };
  return all
    .filter(
      (r) =>
        r.id !== current.id &&
        // Minutes long; over by the time someone clicks.
        r.family !== "up_down" &&
        nearness(r) < 2 &&
        urgencyForEnd(r.endDate) !== "ended",
    )
    .sort((a, b) => nearness(a) - nearness(b) || b.volume24h - a.volume24h)
    .slice(0, n);
}

export default async function MarketDetailPage({ params }: Props) {
  const { slug } = await params;
  const snapshotRow = await getMarketBySlug(slug);
  if (!snapshotRow) notFound();
  // Overlay live Binance prices so "current state" + distance reflect now, not
  // the last committed snapshot. Falls back to the snapshot row if unavailable.
  const live = await getLivePrices();
  const row = live
    ? applyLivePrices([snapshotRow], live.prices).rows[0]
    : snapshotRow;
  // Same load() snapshot as getMarketBySlug — no extra I/O; ISR-cached with
  // the page.
  const related = pickRelated(await getMarkets(), row);
  const conditionId = await getConditionId(row.id);
  const rowEnded = urgencyForEnd(row.endDate) === "ended";
  const side = priceSide(row);

  const meta = familyMeta(row.family);
  const tone = FAMILY_TONE_CLASSES[meta.tone];

  return (
    <>
      <TopNav />
      <main id="main" className="flex-1">
        <div className="mx-auto max-w-[1100px] px-4 py-6">
          <a
            href="/"
            className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-foreground"
          >
            <ChevronLeft className="h-3 w-3" />
            Back to screener
          </a>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span
                className={cn(
                  "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ring-1",
                  tone,
                )}
              >
                {meta.label}
              </span>
              {rowEnded ? (
                <span
                  className="inline-flex items-center rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300 ring-1 ring-amber-400/40"
                  title="The end date has passed. The market is waiting for its result."
                >
                  Settling
                </span>
              ) : null}
              <span className="text-[12px] text-muted">
                {fmtSourceLabel(row.source, row.pair)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {/* No-wallet retention hooks, in the order a search visitor can
                  use them: star it (watchlist), arm a near-trigger alert,
                  share. Week-1: search visitors bounced with nothing to keep. */}
              <StarToggle marketId={row.id} />
              <TriggerAlertButton
                marketId={row.id}
                slug={row.slug}
                question={row.question}
                live={row.liveState === "live"}
              />
              <ShareButtons
                text={buildShareText(row)}
                url={`${SITE_URL}/markets/${row.slug}`}
                slug={row.slug}
              />
            </div>
          </div>
          <h1 className="mt-2 text-xl font-semibold leading-tight tracking-tight sm:text-2xl">
            {row.question}
          </h1>

          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <LivePmImpliedStat
              tokenYes={row.tokenYes ?? null}
              bestBid={row.bestBid ?? null}
              bestAsk={row.bestAsk ?? null}
              fallbackImpliedYes={row.impliedYes}
            />
            {row.liveState === "live" ? (
              <BigStat
                label="Price now"
                value={fmtCoinPrice(row.currentValue)}
                hint={fmtSourceLabel(row.source, row.pair)}
              />
            ) : (
              <BigStat
                label="Liquidity"
                value={fmtCompactUSD(row.liquidity)}
                hint="near the current odds"
              />
            )}
            <BigStat
              label="Volume"
              value={fmtCompactUSD(row.volumeTotal)}
              hint={`24h ${fmtCompactUSD(row.volume24h)}`}
            />
            <BigStat
              label="Closes in"
              value={fmtDaysLeft(row.endDate)}
              valueTone={
                urgencyForEnd(row.endDate) === "urgent"
                  ? "text-rose-300"
                  : urgencyForEnd(row.endDate) === "soon"
                    ? "text-amber-300"
                    : urgencyForEnd(row.endDate) === "ended"
                      ? "text-muted-2"
                      : undefined
              }
              hint={endText(row) ?? undefined}
            />
          </div>

          {side ? (
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <Card title={`Distance to ${outcomeName(row, "yes")}`}>
                <DeltaBar row={row} />
                <p className="mt-2 text-[12px] text-muted">
                  Needs {lineText(row)} · price now{" "}
                  {fmtCoinPrice(row.currentValue)} · {distanceText(row)}.{" "}
                  {side === "decided"
                    ? "Any trade at the level counts, so this decides the market."
                    : row.observation === "close"
                      ? "Only the closing price at the end counts."
                      : row.observation === "touch"
                        ? "Any trade at the level before the end counts."
                        : null}
                </p>
              </Card>
              <Card title="Flip score">
                <RcBar rc={row.rc} />
                <p className="mt-2 text-[12px] text-muted">
                  {row.rc == null
                    ? "The market is decided, so there is nothing left to flip."
                    : "How easily the outcome can still change: price near its line (55%), end date close (30%), high volume (15%). It says nothing about which side wins."}
                </p>
              </Card>
            </div>
          ) : null}

          <div className="mt-6">
            {/* Suspense boundary required: BuyPanel reads useSearchParams
                (the ?copy deep link), which client-renders up to the nearest
                boundary on a prerendered route. */}
            <Suspense fallback={null}>
              <BuyPanel market={row} />
            </Suspense>
          </div>

          <div className="mt-4">
            <PositionCard market={row} />
          </div>

          {/* Recent fills + order book directly under the trade panel.
              After a user places an order they want to see their fill print
              in the tape — burying these below the analytics charts hides
              that confirmation. RecentTradesView on the left so the eye
              lands on the tape first. */}
          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            <RecentTradesView
              conditionId={conditionId}
              tokenYes={row.tokenYes ?? null}
              tokenNo={row.tokenNo ?? null}
              outcomes={row.outcomes}
            />
            <OrderBookView
              tokenYes={row.tokenYes ?? null}
              tokenNo={row.tokenNo ?? null}
              outcomes={row.outcomes}
            />
          </div>

          <div className="mt-6">
            <DepthChart
              tokenYes={row.tokenYes ?? null}
              tokenNo={row.tokenNo ?? null}
              outcomes={row.outcomes}
            />
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            <TradePressureBar tokenYes={row.tokenYes ?? null} />
            <TradeSizeDistribution
              conditionId={conditionId}
              tokenYes={row.tokenYes ?? null}
              tokenNo={row.tokenNo ?? null}
            />
          </div>

          <div className="mt-6">
            <TopHolders
              conditionId={conditionId}
              tokenYes={row.tokenYes ?? null}
              tokenNo={row.tokenNo ?? null}
              outcomes={row.outcomes}
            />
          </div>

          <Card className="mt-6" title="How this resolves">
            <p className="text-[13px] leading-relaxed text-foreground/90">
              {summarizeRules(row)}
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
              <ResolveFact
                label="Settles by"
                value={
                  row.source
                    ? fmtSourceLabel(row.source, row.pair)
                    : "Polymarket's rules"
                }
              />
              <ResolveFact label="Ends" value={endText(row) ?? "—"} />
            </dl>
            <p className="mt-3 text-[12px] leading-relaxed text-muted">
              This is a summary. Polymarket settles the market under its own
              rules, which have more detail:{" "}
              <a
                href={`https://polymarket.com/market/${row.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-accent hover:underline"
              >
                read them on Polymarket
              </a>
              .
            </p>
          </Card>

          <div className="mt-6">
            <PriceHistoryChart tokenId={row.tokenYes ?? null} />
            <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2 text-[12px]">
              <ChangeStat label="1h" value={row.oneHourChange} />
              <ChangeStat label="24h" value={row.oneDayChange} />
              <ChangeStat label="7d" value={row.oneWeekChange} />
              <ChangeStat label="30d" value={row.oneMonthChange} />
            </div>
          </div>

          {related.length > 0 ? (
            <Card
              title={
                rowEnded
                  ? "This market has ended. Related open markets"
                  : "Related open markets"
              }
              className="mt-6"
            >
              <ul className="divide-y divide-border/60">
                {related.map((r) => (
                  <li key={r.id}>
                    <a
                      href={`/markets/${r.slug}`}
                      className="flex items-center justify-between gap-3 py-2 text-sm hover:text-accent"
                    >
                      <span className="min-w-0 truncate text-foreground/90">
                        {r.question}
                      </span>
                      <span className="flex shrink-0 items-center gap-3 text-[12px] tabular">
                        <span className="text-muted">
                          {r.impliedYes != null
                            ? `${outcomeName(r, "yes")} ${fmtImpliedPct(r.impliedYes)}`
                            : "—"}
                        </span>
                        <span className="text-muted-2">
                          {fmtDaysLeft(r.endDate)}
                        </span>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          <div className="mt-6">
            <DisqusComments
              identifier={row.slug}
              title={row.question}
              url={`${process.env.NEXT_PUBLIC_SITE_URL ?? "https://auspex.to"}/markets/${row.slug}`}
            />
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3 text-[12px] text-muted">
            <a
              href={`https://polymarket.com/market/${row.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded border border-border-strong bg-surface px-3 py-1.5 text-foreground hover:bg-surface-2"
            >
              Open on Polymarket <ExternalLink className="h-3 w-3" />
            </a>
            <span className="font-mono text-muted-2">id {row.id}</span>
            <span className="font-mono text-muted-2">slug {row.slug}</span>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}

function BigStat({
  label,
  value,
  hint,
  valueTone,
}: {
  label: string;
  value: string;
  hint?: string;
  /** Optional Tailwind classes applied to the headline value — used by the
   *  "Closes in" stat to surface urgency (red <24h, amber <7d). */
  valueTone?: string;
}) {
  return (
    <div className="rounded-md border border-border bg-surface/40 px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-muted-2">
        {label}
      </div>
      <div className={cn("tabular text-lg font-semibold", valueTone)}>
        {value}
      </div>
      {hint ? (
        <div className="tabular text-[11px] text-muted">{hint}</div>
      ) : null}
    </div>
  );
}

function Card({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-md border border-border bg-surface/40 p-4",
        className,
      )}
    >
      <h2 className="mb-3 text-[10px] font-semibold uppercase tracking-wider text-muted-2">
        {title}
      </h2>
      {children}
    </section>
  );
}

function ResolveFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-[10px] uppercase tracking-wider text-muted-2">{label}</dt>
      <dd className="tabular text-[12px] text-foreground/90">{value}</dd>
    </div>
  );
}

/** Text for sharing on X and Farcaster: the question, where the price stands and
 *  the odds, so that a reader gets the point without opening the link. */
function buildShareText(row: TableRow): string {
  const parts: string[] = [row.question];
  const distance = distanceText(row);
  if (distance) {
    parts.push(`Price ${fmtCoinPrice(row.currentValue)}, ${distance}.`);
  }
  if (row.impliedYes != null) {
    parts.push(
      `Odds of ${outcomeName(row, "yes")}: ${fmtImpliedPct(row.impliedYes)}.`,
    );
  }
  return parts.join(" ");
}

function ChangeStat({
  label,
  value,
}: {
  label: string;
  value: number | null;
}) {
  const v = fmtSignedPP(value);
  return (
    <div className="flex flex-col">
      <span className="text-[10px] uppercase tracking-wider text-muted-2">
        Δ {label}
      </span>
      <span className="tabular font-medium">
        {v == null ? (
          <span className="text-muted-2">—</span>
        ) : v.sign === 0 ? (
          <span className="text-muted">0%</span>
        ) : (
          <span className={v.sign > 0 ? "text-emerald-300" : "text-rose-300"}>
            {v.sign > 0 ? "▲" : "▼"} {v.text}
          </span>
        )}
      </span>
    </div>
  );
}
