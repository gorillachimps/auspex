import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchPositions,
  fetchPriceHistory,
  fetchUserTrades,
  stageOf,
  toPosition,
  toTrade,
} from "./dataApi";

/** Answers each request with the next of these bodies, and records the URLs. */
function reply(...bodies: unknown[]): string[] {
  const urls: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    urls.push(url);
    return { ok: true, status: 200, json: async () => bodies[urls.length - 1] };
  });
  return urls;
}
afterEach(() => vi.unstubAllGlobals());

const POSITION = {
  token_id: "123",
  condition_id: "0xabc",
  current_size: 20,
  avg_price: 0.4,
  current_price: 0.5,
  current_value: 10,
  unrealized_pnl: 2,
  percent_pnl: 25,
  redeemable: false,
  outcome: "Up",
  outcome_index: 999,
  end_date: "2026-12-31",
  metadata: { module: "binary" },
};

describe("positions", () => {
  it("translate the v2 field names", () => {
    expect(toPosition(POSITION)).toMatchObject({
      asset: "123",
      version: "v2",
      size: 20,
      initialValue: 8,
      currentValue: 10,
      cashPnl: 2,
      percentPnl: 25,
      outcome: "Up",
      outcomeIndex: 0, // 999 is a placeholder, the name decides
      endDate: "2026-12-31",
    });
  });

  it("older contracts are v1, and so are rows that don't say", () => {
    const version = (metadata: unknown) => toPosition({ ...POSITION, metadata }).version;
    expect(version({ module: "v1_ctf" })).toBe("v1");
    expect(version(null)).toBe("v1");
  });

  it("follow the cursor to the last page", async () => {
    const urls = reply(
      { data: [POSITION], pagination: { next_cursor: "abc" } },
      { data: [POSITION], pagination: { next_cursor: null } },
    );
    expect(await fetchPositions("0x1")).toHaveLength(2);
    expect(urls[1]).toContain("cursor=abc");
  });

  it("an unexpected reply is an error, not an empty portfolio", async () => {
    reply({ error: "gone" });
    await expect(fetchPositions("0x1")).rejects.toThrow(/Unexpected reply/);
  });
});

describe("stageOf", () => {
  const stage = (redeemable: boolean, currentValue: number, size: number) =>
    stageOf({ redeemable, currentValue, size });
  it("tells winners, losers and leftovers from open positions", () => {
    expect(stage(false, 5, 10)).toBe("open");
    expect(stage(false, 0, 10)).toBe("open"); // worthless today, still tradable
    expect(stage(false, 0, 0.004)).toBe("done");
    expect(stage(true, 10, 10)).toBe("won");
    expect(stage(true, 0, 500)).toBe("done");
  });
});

describe("trades", () => {
  it("skips rows that aren't a buy or a sell", () => {
    expect(toTrade({ side: "REDEEM", token_id: "1" })).toBeNull();
    expect(toTrade({ side: "BUY", token_id: "" })).toBeNull();
    expect(
      toTrade({ side: "SELL", token_id: "1", outcome: "No", size: "2", price: 0.3 }),
    ).toMatchObject({ side: "SELL", outcomeIndex: 1, size: 2, price: 0.3 });
  });

  it("stops at the page limit", async () => {
    const page = { data: [{ side: "BUY", token_id: "1" }], pagination: { next_cursor: "n" } };
    const urls = reply(page, page, page);
    expect(await fetchUserTrades("0x1", { limit: 500, maxPages: 2 })).toHaveLength(2);
    expect(urls).toHaveLength(2);
  });
});

it("price history comes back oldest first, one point per moment", async () => {
  reply({
    data: [
      { timestamp: 200, price: 0.6 },
      { timestamp: 100, price: 0.5 },
      { timestamp: 200, price: 0.7 },
      { timestamp: 300, price: null },
    ],
  });
  expect(await fetchPriceHistory("1", "1w", 3600)).toEqual([
    { t: 100_000, p: 0.5 },
    { t: 200_000, p: 0.7 },
  ]);
});
