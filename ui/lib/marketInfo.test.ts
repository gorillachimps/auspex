import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchBookInfo,
  fetchMarketTitles,
  fetchSettledOutcome,
  NoOrderBook,
  parseBookInfo,
  readBookToSign,
} from "./marketInfo";

const CONDITION = `0x${"ab".repeat(32)}`;

function reply(status: number, body: unknown) {
  const fetched = vi.fn(async () => ({
    ok: status < 400,
    status,
    json: async () => body,
  }));
  vi.stubGlobal("fetch", fetched);
  return fetched;
}
afterEach(() => vi.unstubAllGlobals());

describe("parseBookInfo", () => {
  it("reads a v2 market", () => {
    expect(
      parseBookInfo({
        version: "v2",
        market: CONDITION,
        min_order_size: "5",
        tick_size: "0.0025",
        neg_risk: false,
      }),
    ).toEqual({
      version: "v2",
      conditionId: CONDITION,
      minOrderSize: 5,
      tickSize: 0.0025,
      negRisk: false,
    });
  });
  it("a market without a version is an older one", () => {
    const info = parseBookInfo({ market: "x", min_order_size: "0", neg_risk: "no" });
    expect(info).toEqual({
      version: "v1",
      conditionId: null,
      minOrderSize: null,
      tickSize: null,
      negRisk: null,
    });
  });
});

describe("fetchBookInfo", () => {
  it("remembers an answer, but not a failure", async () => {
    reply(500, {});
    await expect(fetchBookInfo("t1")).rejects.toThrow("HTTP 500");
    const fetched = reply(200, { version: "v2" });
    expect((await fetchBookInfo("t1")).version).toBe("v2");
    await fetchBookInfo("t1");
    expect(fetched).toHaveBeenCalledTimes(1);
  });
});

describe("readBookToSign", () => {
  it("asks again for every order", async () => {
    reply(200, { tick_size: "0.01" });
    expect(await readBookToSign("t2")).toEqual({ tick_size: "0.01" });
    reply(200, { tick_size: "0.001" });
    expect(await readBookToSign("t2")).toEqual({ tick_size: "0.001" });
  });

  it("says that nothing was signed when Polymarket can't be read", async () => {
    reply(500, {});
    await expect(readBookToSign("t3")).rejects.toThrow(/nothing was signed/);
    reply(404, {});
    await expect(readBookToSign("t3")).rejects.toBeInstanceOf(NoOrderBook);
  });
});

describe("fetchMarketTitles", () => {
  it("finds markets by token ID and by position ID", async () => {
    reply(200, [
      { question: "Old?", slug: "old", clobTokenIds: '["1", "2"]' },
      { question: "New?", slug: "new", positionIds: ["3", "4"] },
    ]);
    const titles = await fetchMarketTitles(["1", "4"]);
    expect(titles["1"]).toEqual({ question: "Old?", slug: "old" });
    expect(titles["4"]).toEqual({ question: "New?", slug: "new" });
  });
});

describe("fetchSettledOutcome", () => {
  it("names the outcome that pays, and nothing before that", async () => {
    const market = (prices: string) => [
      { outcomes: '["Up", "Down"]', outcomePrices: prices },
    ];
    reply(200, market('["0", "1"]'));
    expect(await fetchSettledOutcome("a")).toBe("Down");
    reply(200, market('["0.4", "0.6"]'));
    expect(await fetchSettledOutcome("a")).toBeNull();
    reply(200, []);
    expect(await fetchSettledOutcome("a")).toBeNull();
  });
});
