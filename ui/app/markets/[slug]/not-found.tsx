import { ChevronLeft } from "lucide-react";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { MarketOnPolymarketLink } from "@/components/MarketOnPolymarketLink";

/** Shown (with status 404) for a market that isn't in the data: usually one
 *  that has been settled, because the screener only lists open markets. */
export default function MarketNotFound() {
  return (
    <>
      <TopNav />
      <main id="main" className="flex flex-1 items-center justify-center px-4 py-16">
        <div className="flex max-w-md flex-col items-center gap-4 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">
            This market isn’t listed here
          </h1>
          <p className="text-sm text-muted">
            It has probably ended: Auspex only lists open markets. If it is new,
            it can take some hours to appear. Polymarket has the result, or the
            market itself.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <MarketOnPolymarketLink />
            <a
              href="/"
              className="inline-flex items-center gap-1 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-[13px] font-medium text-foreground hover:bg-surface-2"
            >
              <ChevronLeft className="h-3 w-3" />
              Open markets
            </a>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
