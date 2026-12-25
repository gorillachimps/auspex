import type { Metadata } from "next";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { LeaderboardView } from "@/components/LeaderboardView";

export const metadata: Metadata = {
  title: "Leaderboard · Auspex",
  description:
    "The Polymarket traders with the highest profits and the most money traded, live from Polymarket.",
};

export default function LeaderboardPage() {
  return (
    <>
      <TopNav />
      <main id="main" className="flex-1">
        <div className="mx-auto max-w-[1100px] px-4 py-8">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] font-medium text-accent ring-1 ring-accent/30">
            Live from Polymarket
          </div>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight">
            Leaderboard
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            The Polymarket traders who made the most and who traded the most.
            Open one to see their positions, recent trades and realized
            profit.
          </p>
          <div className="mt-6">
            <LeaderboardView />
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
