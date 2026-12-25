"use client";

import { usePolledResource } from "./usePolledResource";
import type { TableRow } from "./types";

const POLL_MS = 60_000;
/** The API's limit for one request. */
const MAX_IDS = 200;

export type MarketQuery = { ids: string[] } | { text: string };

async function fetchRows(params: string): Promise<TableRow[]> {
  const r = await fetch(`/api/markets?${params}`);
  if (!r.ok) throw new Error(`markets: HTTP ${r.status}`);
  const j = (await r.json()) as { markets?: TableRow[] };
  if (!Array.isArray(j.markets)) throw new Error("markets: unexpected reply");
  return j.markets;
}

/**
 * Markets by id or by words in the question, whatever their volume. For what
 * the home page's list of the 500 most traded markets can't answer: starred
 * markets and searches. Pass null for no request.
 */
export function useMarketRows(query: MarketQuery | null) {
  const ids = query && "ids" in query ? [...query.ids].sort() : null;
  const requests = !query
    ? []
    : ids
      ? Array.from({ length: Math.ceil(ids.length / MAX_IDS) }, (_, i) =>
          `ids=${ids.slice(i * MAX_IDS, (i + 1) * MAX_IDS).join(",")}`,
        )
      : [`q=${encodeURIComponent((query as { text: string }).text)}`];
  return usePolledResource<TableRow[]>(
    async () => (await Promise.all(requests.map(fetchRows))).flat(),
    {
      intervalMs: POLL_MS,
      enabled: requests.length > 0,
      deps: [requests.join("&")],
      pauseWhenHidden: true,
    },
  );
}
