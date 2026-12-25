"use client";

import { useEffect, useState } from "react";
import { fetchMarketTitles, type MarketTitle } from "./marketInfo";
import { useMarketLookup } from "./useMarketLookup";

export type MarketName = MarketTitle & {
  /** Whether Auspex has a page for it. */
  listed: boolean;
};

/** Question and slug of each token's market. A token is missing while it loads
 *  and when nobody knows it. */
export function useMarketNames(tokenIds: string[]): Record<string, MarketName> {
  const here = useMarketLookup(tokenIds);
  const [titles, setTitles] = useState<Record<string, MarketTitle>>({});
  const key = [...new Set(tokenIds)].sort().join(",");

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    fetchMarketTitles(key.split(","))
      .then((found) => {
        if (!cancelled) setTitles(found);
      })
      .catch(() => {
        // The token number stays visible.
      });
    return () => {
      cancelled = true;
    };
  }, [key]);

  const names: Record<string, MarketName> = {};
  for (const id of tokenIds) {
    const market = here[id] ?? titles[id];
    if (market) {
      names[id] = {
        question: market.question,
        slug: market.slug,
        listed: !!here[id],
      };
    }
  }
  return names;
}
