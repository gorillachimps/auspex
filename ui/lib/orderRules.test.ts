import { describe, expect, it } from "vitest";
import type { OrderReply } from "./polymarket";
import {
  describeReply,
  explainOrderError,
  floorCents,
  fmtTickPrice,
  orderProblems,
  parseAmount,
  sharesForUsd,
  snapToTick,
  type OrderDraft,
} from "./orderRules";

describe("parseAmount", () => {
  it("reads numbers as people type them", () => {
    expect(["12.5", " 12 ", ".43", "12.", "12,5", "0,25"].map(parseAmount)).toEqual([
      12.5, 12, 0.43, 12, 12.5, 0.25,
    ]);
  });
  it("refuses anything that could mean two amounts", () => {
    for (const t of ["", "1,000", "1.000,50", "-5", "1e3", "abc", "$5", "."]) {
      expect(parseAmount(t), t).toBeNaN();
    }
  });
});

describe("prices", () => {
  it("snap to the market's step and stay between 0 and 1", () => {
    expect(snapToTick(0.304, 0.01)).toBe(0.3);
    expect(snapToTick(0.3036, 0.0025)).toBe(0.3025);
    expect(snapToTick(0, 0.01)).toBe(0.01);
    expect(snapToTick(1, 0.001)).toBe(0.999);
    expect(fmtTickPrice(0.5, 0.0025)).toBe("0.5000");
  });
});

describe("amounts", () => {
  it("never round up", () => {
    expect(sharesForUsd(10, 0.3)).toBe(33.33);
    expect(sharesForUsd(3, 0.3)).toBe(10); // 3 / 0.3 is 9.999… or 10.000…1
    expect(sharesForUsd(0, 0.3)).toBe(0);
    expect(floorCents(16.6666)).toBe(16.66);
    expect(floorCents(1.15)).toBe(1.15);
  });
});

const draft = (over: Partial<OrderDraft>): OrderDraft => ({
  side: "buy",
  mode: "limit",
  outcome: "Yes",
  amount: 10,
  price: 0.4,
  tick: 0.01,
  minShares: 5,
  held: null,
  fill: { shares: 100 },
  ...over,
});

describe("orderProblems", () => {
  it("accepts normal orders", () => {
    expect(orderProblems(draft({}))).toEqual([]);
    expect(orderProblems(draft({ mode: "market", amount: 1 }))).toEqual([]);
    expect(
      orderProblems(draft({ side: "sell", mode: "market", amount: 3, held: 3 })),
    ).toEqual([]);
  });

  it("limit orders need five shares", () => {
    expect(orderProblems(draft({ amount: 1 }))).toEqual([
      "The smallest limit order here is 5 shares, $2.00 at this price.",
    ]);
    expect(
      orderProblems(draft({ side: "sell", amount: 4, held: 50 })),
    ).toEqual(["The smallest limit order here is 5 shares."]);
  });

  it("a buy that fills at once needs a dollar, a waiting one doesn't", () => {
    const cheap = { amount: 0.6, price: 0.1 };
    expect(orderProblems(draft(cheap))).toEqual([
      "An order that fills right away has to be at least $1.00.",
    ]);
    expect(orderProblems(draft({ ...cheap, fill: { shares: 0 } }))).toEqual([]);
    expect(orderProblems(draft({ mode: "market", amount: 0.5 }))).toEqual([
      "The smallest market order is $1.00.",
    ]);
  });

  it("checks the price against the market's range and step", () => {
    expect(orderProblems(draft({ price: 1 }))).toEqual([
      "Enter a price from 0.01 to 0.99.",
    ]);
    expect(orderProblems(draft({ price: 0.405 }))).toEqual([
      "The price has to be a multiple of 0.01.",
    ]);
    expect(orderProblems(draft({ price: 0.405, tick: 0.005 }))).toEqual([]);
    expect(orderProblems(draft({ price: NaN }))).toHaveLength(1);
  });

  it("doesn't let you sell more than you hold", () => {
    const sell = { side: "sell", mode: "market", amount: 10 } as const;
    expect(orderProblems(draft({ ...sell, held: 9.5, outcome: "Up" }))).toEqual([
      "You hold 9.50 Up shares.",
    ]);
    expect(orderProblems(draft({ ...sell, held: 0 }))).toEqual([
      "You hold no Yes shares.",
    ]);
    expect(orderProblems(draft({ ...sell, held: null }))).toEqual([]);
  });

  it("asks for an amount, and says when nobody is on the other side", () => {
    expect(orderProblems(draft({ amount: NaN }))).toEqual([
      "Enter how much to spend.",
    ]);
    expect(
      orderProblems(draft({ mode: "market", fill: { shares: 0 } }))[0],
    ).toMatch(/^Nobody is selling Yes shares/);
    // The book hasn't loaded yet: nothing to complain about.
    expect(orderProblems(draft({ mode: "market", fill: null }))).toEqual([]);
  });
});

describe("describeReply", () => {
  const traded = (shares: number | null, usd: number | null): OrderReply => ({
    outcome: "traded",
    shares,
    usd,
  });
  const market = { mode: "market", outcome: "Yes" } as const;
  const limit = { mode: "limit", outcome: "Yes", price: "0.40" } as const;

  it("market orders: what was traded, and what became of the rest", () => {
    const buy = (r: OrderReply) =>
      describeReply(r, { ...market, side: "buy", amount: 10 }).text;
    expect(buy(traded(23.256, 10))).toBe(
      "Bought 23.26 Yes shares for $10.00 before any fee.",
    );
    expect(buy(traded(14, 6.2))).toBe(
      "Bought 14.00 Yes shares for $6.20 before any fee. The rest of your $10.00 wasn't spent.",
    );
    const sell = (r: OrderReply) =>
      describeReply(r, { ...market, side: "sell", amount: 20 }).text;
    expect(sell(traded(20, 8))).toBe("Sold 20.00 Yes shares for $8.00 before any fee.");
    expect(sell(traded(15, 6))).toBe(
      "Sold 15.00 Yes shares for $6.00 before any fee. You keep the other 5.00.",
    );
  });

  it("limit orders: what waits, if anything", () => {
    const buy = (r: OrderReply) =>
      describeReply(r, { ...limit, side: "buy", amount: 25 });
    expect(buy({ outcome: "waiting", shares: null, usd: null })).toEqual({
      tone: "success",
      text: "Order placed: buy 25.00 Yes shares at $0.40. It waits until someone accepts your price.",
    });
    expect(buy(traded(10, 4)).text).toBe(
      "Bought 10.00 Yes shares for $4.00 before any fee. The rest waits at $0.40.",
    );
    // Cheaper than the limit: the same shares for less, or more for the same.
    expect(buy(traded(25, 9)).text).not.toMatch(/waits/);
    expect(buy(traded(27, 10)).text).not.toMatch(/waits/);
  });

  it("never states amounts that Polymarket didn't send", () => {
    const order = { ...market, side: "buy", amount: 10 } as const;
    const { tone, text } = describeReply(traded(null, null), order);
    expect(tone).toBe("success");
    expect(text).not.toMatch(/\d/);
    expect(
      describeReply({ outcome: "held", shares: null, usd: null }, order).tone,
    ).toBe("info");
    expect(
      describeReply({ outcome: "nothing", shares: 0, usd: 0 }, order),
    ).toMatchObject({ tone: "error", text: expect.stringMatching(/nothing was filled/) });
  });
});

describe("explainOrderError", () => {
  it.each([
    ["User rejected the request.", /declined it in your wallet/],
    ["not enough balance / allowance", /doesn't have enough available/],
    ["Trading restricted in your region", /from your country/],
    ["No orderbook exists for the requested token id", /closed this market/],
    ["no orders found to match with FAK order", /nothing was filled/],
    ["Size (2.5) lower than the minimum: 5", /takes here is 5 shares/],
    ["order timed out", /Nothing was placed/],
    ["matching engine is restarting", /restarting/],
    ["Trading is currently cancel-only. New orders are not accepted", /paused trading/],
    ["post-only mode: only post-only orders and cancels are allowed", /paused trading/],
    ["Network Error", /can't be reached/],
  ])("%s", (message, expected) => {
    expect(explainOrderError(message)).toMatch(expected);
  });
  it("passes on what it doesn't know", () => {
    expect(explainOrderError("order x is invalid")).toBe("order x is invalid");
  });
});
