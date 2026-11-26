import { Suspense } from "react";
import type { Metadata } from "next";
import { TopNav } from "@/components/TopNav";
import { ApprovalBanner } from "@/components/ApprovalBanner";
import { Footer } from "@/components/Footer";
import { HomeShell } from "@/components/HomeShell";
import { getMarkets, getSnapshotMeta } from "@/lib/data";
import { getLivePrices } from "@/lib/livePrices";
import { applyLivePrices } from "@/lib/liveOverlay";

// Resolved against metadataBase (root layout) to the canonical www origin.
export const metadata: Metadata = {
  alternates: { canonical: "/" },
  openGraph: { url: "/" },
};

const MAX_ROWS = 500;

// ISR (30 min). One re-render of the ~500-row table costs ~0.5 s of CPU
// (measured on a local production build, 2026-11-26), so the earlier 60 s
// window could cost up to ~12 CPU-minutes a day against a Hobby budget of
// ~8 a day (4 CPU-hours per rolling 30 days).
// The snapshot changes only a few times a day. Visitors still get live
// prices: HomeShell refetches /api/markets on mount whenever this render is
// more than a minute old. Trade-off accepted: deadline-relative labels
// ("<1h left") can straddle a boundary between SSR and hydration — rare,
// cosmetic, and React patches it on hydrate.
export const revalidate = 1800;

export default async function HomePage() {
  const [all, snapshot, live] = await Promise.all([
    getMarkets(),
    getSnapshotMeta(),
    getLivePrices(),
  ]);
  const ranked = [...all].sort((a, b) => b.volumeTotal - a.volumeTotal);
  // Overlay live prices on the SSR paint too, so first render matches the
  // "Live" pill instead of showing snapshot prices until the first client poll.
  const base = ranked.slice(0, MAX_ROWS);
  const topRows = live ? applyLivePrices(base, live.prices).rows : base;

  const liveCount = topRows.filter((r) => r.liveState === "live").length;
  const totalVolume24h = topRows.reduce((s, r) => s + (r.volume24h || 0), 0);

  return (
    <>
      <TopNav active="screener" />
      <ApprovalBanner />
      <Suspense fallback={null}>
        <HomeShell
          initialRows={topRows}
          initialSnapshotAt={snapshot.snapshotAt}
          renderedAt={Date.now()}
          liveCount={liveCount}
          totalVolume24h={totalVolume24h}
        />
      </Suspense>
      <Footer />
    </>
  );
}
