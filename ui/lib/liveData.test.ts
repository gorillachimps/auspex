import { afterEach, describe, expect, it, vi } from "vitest";
import { eventsByAsset } from "./polymarketWs";
import { midOf } from "./useLiveMarket";
import { fetchMidpoints } from "./useLiveOdds";
import { mergeTrades, type MarketTrade } from "./useMarketTrades";

afterEach(() => vi.unstubAllGlobals());

describe("eventsByAsset", () => {
  it("splits a price change between the outcomes it mentions", () => {
    const a1 = { asset_id: "a", price: "0.4", size: "10", side: "BUY" };
    const b = { asset_id: "b", price: "0.6", size: "10", side: "SELL" };
    const a2 = { asset_id: "a", price: "0.5", size: "0", side: "SELL" };
    const events = eventsByAsset({
      event_type: "price_change",
      timestamp: "1",
      price_changes: [a1, b, a2],
    });
    expect(events.map(([id, e]) => [id, e.changes])).toEqual([
      ["a", [a1, a2]],
      ["b", [b]],
    ]);
  });
  it("passes on other events, and ignores ones without an asset", () => {
    const book = { event_type: "book", asset_id: "a" };
    expect(eventsByAsset(book)).toEqual([["a", book]]);
    expect(eventsByAsset({ event_type: "new_market" })).toEqual([]);
  });
});

it("midOf ignores the placeholders for a missing side", () => {
  expect(midOf(0.4, 0.5)).toBeCloseTo(0.45, 10);
  expect(midOf(0, 0.02)).toBe(0.02);
  expect(midOf(0.98, 1)).toBe(0.98);
  expect(midOf(0, 1)).toBeNull();
});

describe("fetchMidpoints", () => {
  function reply(answer: (tokens: string[]) => Record<string, string>) {
    const sizes: number[] = [];
    vi.stubGlobal("fetch", async (_: string, init: { body: string }) => {
      const tokens = (JSON.parse(init.body) as { token_id: string }[]).map(
        (t) => t.token_id,
      );
      sizes.push(tokens.length);
      return { ok: true, json: async () => answer(tokens) };
    });
    return sizes;
  }
  const tokens = (n: number) => Array.from({ length: n }, (_, i) => `t${i}`);

  it("asks for at most 500 at a time", async () => {
    const sizes = reply((ts) => Object.fromEntries(ts.map((t) => [t, "0.5"])));
    expect((await fetchMidpoints(tokens(1_100))).size).toBe(1_100);
    expect(sizes).toEqual([500, 500, 100]);
  });
  it("a token Polymarket leaves out has closed", async () => {
    reply(() => ({ t0: "0.42" }));
    expect([...(await fetchMidpoints(["t0", "t1"]))]).toEqual([
      ["t0", 0.42],
      ["t1", null],
    ]);
  });
  it("an empty reply for many tokens is a fault", async () => {
    reply(() => ({}));
    await expect(fetchMidpoints(tokens(30))).rejects.toThrow(/empty reply/);
  });
});

describe("mergeTrades", () => {
  const trade = (id: string, txHash: string | null, timestampMs: number) =>
    ({ id, txHash, timestampMs }) as MarketTrade;
  it("shows a trade once when both sources have it, newest first", () => {
    const live = [trade("live", "0x1", 30)];
    const past = [trade("same", "0x1", 29), trade("new", "0x2", 40), trade("?", null, 10)];
    expect(mergeTrades(live, past).map((t) => t.id)).toEqual(["new", "live", "?"]);
  });
});
