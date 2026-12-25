"use client";

import { useParams } from "next/navigation";
import { ExternalLink } from "lucide-react";

/** Link to Polymarket's page of the market in the address bar. A client
 *  component because not-found.tsx isn't told which page was asked for. */
export function MarketOnPolymarketLink() {
  const { slug } = useParams<{ slug?: string }>();
  if (!slug || !/^[a-z0-9-]+$/i.test(slug)) return null;
  return (
    <a
      href={`https://polymarket.com/market/${slug}`}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 rounded-md border border-accent/40 bg-accent/15 px-3 py-1.5 text-[13px] font-semibold text-accent hover:bg-accent/25"
    >
      Open on Polymarket
      <ExternalLink className="h-3 w-3" />
    </a>
  );
}
