import { Suspense } from "react";
import type { Metadata } from "next";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { WatchlistsView } from "@/components/WatchlistsView";

export const metadata: Metadata = {
  title: "Watchlists · Auspex",
  description: "Your starred crypto-vertical prediction markets.",
};

// Static: stars live in the browser, which asks /api/markets for those markets.
export default function WatchlistsPage() {
  return (
    <>
      <TopNav active="watchlists" />
      <main id="main" className="flex-1">
        <div className="mx-auto max-w-[1480px] px-4 py-6">
          <h1 className="text-xl font-semibold tracking-tight">Watchlists</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Markets you&apos;ve starred, with the same columns as the screener.
          </p>
          {/* Suspense boundary required: WatchlistsView reads useSearchParams,
              and the build refuses to prerender a page where that hook has no
              boundary above it. The root loading.tsx used to supply one
              implicitly; it is now scoped to the home route (see
              app/(home)/loading.tsx), so each page declares its own. */}
          <Suspense fallback={null}>
            <WatchlistsView />
          </Suspense>
        </div>
      </main>
      <Footer />
    </>
  );
}
