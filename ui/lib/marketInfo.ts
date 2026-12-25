// What the order form needs to know about a market before it can sign an order,
// read from Polymarket's public order book reply.

export const CLOB_HOST = "https://clob.polymarket.com";

/**
 * Which Polymarket contracts a market uses. Crypto markets created since
 * 2026-12-01 are "v2": their orders are signed for a different exchange and
 * their shares are held in a different contract. "v1" covers everything older.
 */
export type MarketVersion = "v1" | "v2";

export type BookInfo = {
  version: MarketVersion;
  conditionId: string | null;
  /** Smallest limit order, in shares. */
  minOrderSize: number | null;
  tickSize: number | null;
  negRisk: boolean | null;
};

type RawBook = {
  version?: unknown;
  market?: unknown;
  min_order_size?: unknown;
  tick_size?: unknown;
  neg_risk?: unknown;
};

function positive(v: unknown): number | null {
  const n = typeof v === "string" || typeof v === "number" ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Read the market fields of a `/book` reply. Only v2 markets carry `version`. */
export function parseBookInfo(book: RawBook): BookInfo {
  return {
    version: book.version === "v2" ? "v2" : "v1",
    conditionId:
      typeof book.market === "string" && /^0x[0-9a-f]{64}$/i.test(book.market)
        ? book.market
        : null,
    minOrderSize: positive(book.min_order_size),
    tickSize: positive(book.tick_size),
    negRisk: typeof book.neg_risk === "boolean" ? book.neg_risk : null,
  };
}

/** Polymarket has no order book for a token: the market has closed. */
export class NoOrderBook extends Error {
  constructor() {
    super("Polymarket has closed this market. It can't be traded any more.");
  }
}

const inFlight = new Map<string, Promise<Record<string, unknown>>>();

/** A token's order book. Components that ask at the same moment share one
 *  request. Rejects with NoOrderBook for a closed market. */
export function fetchBook(tokenId: string): Promise<Record<string, unknown>> {
  const running = inFlight.get(tokenId);
  if (running) return running;
  const request = (async () => {
    const r = await fetch(
      `${CLOB_HOST}/book?token_id=${encodeURIComponent(tokenId)}`,
      { cache: "no-store" },
    );
    if (r.status === 404) throw new NoOrderBook();
    if (!r.ok) throw new Error(`order book: HTTP ${r.status}`);
    return (await r.json()) as Record<string, unknown>;
  })().finally(() => inFlight.delete(tokenId));
  inFlight.set(tokenId, request);
  return request;
}

const cache = new Map<string, Promise<BookInfo>>();

/** Market fields for a token, fetched once per page load. Rejects when
 *  Polymarket has no order book for it (closed or settled markets). */
export function fetchBookInfo(tokenId: string): Promise<BookInfo> {
  const cached = cache.get(tokenId);
  if (cached) return cached;
  const request = fetchBook(tokenId).then(parseBookInfo);
  cache.set(tokenId, request);
  request.catch(() => cache.delete(tokenId));
  return request;
}

/**
 * A token's order book, for an order that is about to be signed. It is read now
 * rather than taken from the cache, because prices and their steps change. When
 * Polymarket can't be read, this throws and nothing is signed.
 */
export async function readBookToSign(
  tokenId: string,
): Promise<Record<string, unknown>> {
  try {
    return await fetchBook(tokenId);
  } catch (e) {
    if (e instanceof NoOrderBook) throw e;
    throw new Error(
      "Couldn't read this market's details from Polymarket, so nothing was signed. Please try again.",
    );
  }
}

/** The outcome a market has settled on, e.g. "Yes" or "Up". Null while there is
 *  no result. */
export async function fetchSettledOutcome(
  slug: string,
): Promise<string | null> {
  const r = await fetch(
    `https://gamma-api.polymarket.com/markets?closed=true&slug=${encodeURIComponent(slug)}`,
  );
  if (!r.ok) throw new Error(`market: HTTP ${r.status}`);
  const [market] = (await r.json()) as Array<{
    outcomes?: string;
    outcomePrices?: string;
  }>;
  if (!market?.outcomes || !market.outcomePrices) return null;
  const names = JSON.parse(market.outcomes) as string[];
  const prices = (JSON.parse(market.outcomePrices) as string[]).map(Number);
  return names[prices.indexOf(1)] ?? null;
}

export type MarketTitle = { question: string; slug: string };

/** Names of markets by token ID. For the ones Auspex doesn't list: closed
 *  markets, and markets about anything else than crypto. */
export async function fetchMarketTitles(
  tokenIds: string[],
): Promise<Record<string, MarketTitle>> {
  const found: Record<string, MarketTitle> = {};
  const requests: Array<Promise<void>> = [];
  // Polymarket returns at most 100 markets per request, and the IDs are long.
  for (let i = 0; i < tokenIds.length; i += 40) {
    // It leaves out closed markets unless a request asks for those only.
    for (const closed of ["false", "true"]) {
      const query = new URLSearchParams({ closed, limit: "100" });
      for (const id of tokenIds.slice(i, i + 40)) {
        query.append("clob_token_ids", id);
      }
      requests.push(addTitles(query, found));
    }
  }
  await Promise.all(requests);
  return found;
}

async function addTitles(
  query: URLSearchParams,
  found: Record<string, MarketTitle>,
): Promise<void> {
  const r = await fetch(`https://gamma-api.polymarket.com/markets?${query}`);
  if (!r.ok) throw new Error(`markets: HTTP ${r.status}`);
  const markets = (await r.json()) as Array<{
    question?: string;
    slug?: string;
    clobTokenIds?: string;
    /** The IDs of v2 markets. */
    positionIds?: string[];
  }>;
  for (const { question, slug, clobTokenIds, positionIds } of markets) {
    if (!question || !slug) continue;
    const ids = clobTokenIds ? (JSON.parse(clobTokenIds) as string[]) : [];
    for (const id of [...ids, ...(positionIds ?? [])]) {
      found[id] = { question, slug };
    }
  }
}
