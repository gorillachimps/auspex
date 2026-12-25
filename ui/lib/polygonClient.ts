import { createPublicClient, fallback, http } from "viem";
import { polygon } from "viem/chains";
import { POLYGON_RPC_URLS } from "./env-client";

/**
 * Read-only Polygon client shared by everything that checks an account on
 * chain: whether it exists, what it holds and which approvals it has given.
 * When one address fails, viem moves on to the next one in the list.
 */
export const polygonReadClient = createPublicClient({
  chain: polygon,
  transport: fallback(
    POLYGON_RPC_URLS.map((url) => http(url, { timeout: 8_000, retryCount: 1 })),
  ),
  batch: { multicall: true },
});
