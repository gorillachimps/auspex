import { Suspense } from "react";
import type { Metadata } from "next";
import { TopNav } from "@/components/TopNav";
import { FundingBanner } from "@/components/FundingBanner";
import { Footer } from "@/components/Footer";
import { HomeFallback } from "@/components/HomeFallback";
import { HomeShell } from "@/components/HomeShell";
import { getRankedMarkets, getSnapshotMeta } from "@/lib/data";
import { getLivePrices } from "@/lib/livePrices";
import { applyLivePrices } from "@/lib/liveOverlay";
import { listTotals } from "@/lib/listTotals";
import { sortRows } from "@/lib/sortRows";

// Resolved against metadataBase (root layout) to the canonical www origin.
// A page's openGraph replaces the layout's object whole, image included, so the
// image has to be named again here.
export const metadata: Metadata = {
  alternates: { canonical: "/" },
  openGraph: { url: "/", images: ["/opengraph-image"] },
  twitter: { card: "summary_large_image" },
};

const MAX_ROWS = 500;
/** Rows sent with the page: one screenful plus some scrolling. All 500 made it
 *  628 KB, and the browser fetches the current list right away in any case. */
const FIRST_ROWS = 60;

// ISR (30 min). The market data changes only a few times a day, and prices and
// odds are fetched by the browser. Trade-off accepted: deadline labels
// ("<1h left") can be off until the browser has fetched the list.
export const revalidate = 1800;

export default async function HomePage() {
  const [ranked, snapshot, live] = await Promise.all([
    getRankedMarkets(),
    getSnapshotMeta(),
    getLivePrices(),
  ]);
  const top = ranked.slice(0, MAX_ROWS);
  // In the screener's default order, so these rows stay on top of the list
  // once the rest of it arrives.
  const base = sortRows(top, [{ id: "days", desc: false }]).slice(0, FIRST_ROWS);
  const rows = live ? applyLivePrices(base, live.prices).rows : base;

  return (
    <>
      <TopNav active="screener" />
      <FundingBanner />
      <Suspense fallback={<HomeFallback rows={rows} />}>
        <HomeShell
          initialRows={rows}
          initialTotals={listTotals(top)}
          initialSnapshotAt={snapshot.snapshotAt}
        />
      </Suspense>
      <Footer />
    </>
  );
}
