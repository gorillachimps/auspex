import type { Metadata } from "next";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { FundingBanner } from "@/components/FundingBanner";
import { OrdersView } from "@/components/OrdersView";
import { PortfolioTabs } from "@/components/PortfolioTabs";

// Static shell — all content is client-fetched per wallet.

export const metadata: Metadata = {
  title: "Orders · Auspex",
  description: "Your open Polymarket orders, attributed to the Auspex builder code.",
};

export default function OrdersPage() {
  return (
    <>
      <TopNav active="portfolio" />
      <FundingBanner />
      <main id="main" className="flex-1">
        <div className="mx-auto max-w-[1480px] px-4 py-6">
          <h1 className="text-xl font-semibold tracking-tight">Portfolio</h1>
          <PortfolioTabs active="orders" />
          <p className="mt-3 max-w-2xl text-sm text-muted">
            Your limit orders that haven&apos;t filled yet. Cancelling one is
            free.
          </p>
          <OrdersView />
        </div>
      </main>
      <Footer />
    </>
  );
}
