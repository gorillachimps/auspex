import { describe, it, expect } from "vitest";
import {
  estimateMarketFill,
  limitFillNow,
  marketPriceLimit,
  sellsFarBelow,
  sortLevels,
} from "./orderBook";

// Polymarket book convention: inside-of-book (best price) sits at array[last].
describe("estimateMarketFill", () => {
  it("BUY: spends USD against the best ask", () => {
    const f = estimateMarketFill({
      side: "buy",
      amount: 10, // $10
      asks: [{ price: "0.50", size: "100" }], // best ask 0.50, deep
      bids: [],
      mid: 0.5,
    });
    expect(f.shares).toBeCloseTo(20, 6); // $10 / 0.50
    expect(f.usdc).toBeCloseTo(10, 6);
    expect(f.avgPrice).toBeCloseTo(0.5, 6);
    expect(f.fullyFillable).toBe(true);
  });

  it("SELL: sells shares into the best bid", () => {
    const f = estimateMarketFill({
      side: "sell",
      amount: 10, // 10 shares
      asks: [],
      bids: [{ price: "0.40", size: "50" }],
      mid: 0.4,
    });
    expect(f.shares).toBeCloseTo(10, 6);
    expect(f.usdc).toBeCloseTo(4, 6); // 10 * 0.40
    expect(f.avgPrice).toBeCloseTo(0.4, 6);
    expect(f.fullyFillable).toBe(true);
  });

  it("BUY: walks multiple levels best→worst (array[last] is best)", () => {
    const f = estimateMarketFill({
      side: "buy",
      amount: 10,
      // worst→best ordering; best (0.50) at the end
      asks: [
        { price: "0.60", size: "100" },
        { price: "0.50", size: "10" }, // 10 shares * 0.50 = $5 of depth
      ],
      bids: [],
      mid: 0.55,
    });
    // $5 fills at 0.50 (10 shares), remaining $5 fills at 0.60 (8.333 shares)
    expect(f.shares).toBeCloseTo(10 + 5 / 0.6, 5);
    expect(f.usdc).toBeCloseTo(10, 6);
    expect(f.avgPrice).toBeCloseTo(10 / (10 + 5 / 0.6), 5);
    expect(f.fullyFillable).toBe(true);
  });

  it("BUY: not fully fillable when the book is too thin", () => {
    const f = estimateMarketFill({
      side: "buy",
      amount: 100,
      asks: [{ price: "0.50", size: "10" }], // only $5 of depth
      bids: [],
      mid: 0.5,
    });
    expect(f.usdc).toBeCloseTo(5, 6);
    expect(f.shares).toBeCloseTo(10, 6);
    expect(f.fullyFillable).toBe(false);
  });

  it("empty book → empty estimate (drives the 'no depth' UI)", () => {
    const f = estimateMarketFill({ side: "buy", amount: 10, asks: [], bids: [], mid: null });
    expect(f.shares).toBe(0);
    expect(f.avgPrice).toBeNull();
    expect(f.fullyFillable).toBe(false);
  });

  it("non-positive amount → empty estimate", () => {
    const f = estimateMarketFill({
      side: "buy",
      amount: 0,
      asks: [{ price: "0.5", size: "100" }],
      bids: [],
      mid: 0.5,
    });
    expect(f.shares).toBe(0);
  });

  it("computes slippage vs mid", () => {
    const f = estimateMarketFill({
      side: "buy",
      amount: 10,
      asks: [{ price: "0.55", size: "100" }],
      bids: [],
      mid: 0.5,
    });
    // avg 0.55 vs mid 0.50 → +10pp
    expect(f.slippagePct).toBeCloseTo(10, 4);
  });

  it("SELL: below-mid fill is positive (unfavorable) slippage", () => {
    const f = estimateMarketFill({
      side: "sell",
      amount: 10,
      asks: [],
      bids: [{ price: "0.40", size: "100" }],
      mid: 0.5,
    });
    // Selling at 0.40 vs mid 0.50 is 20% unfavorable → +20, not -20.
    expect(f.slippagePct).toBeCloseTo(20, 4);
  });

  it("SELL: above-mid fill is negative (favorable) slippage", () => {
    const f = estimateMarketFill({
      side: "sell",
      amount: 10,
      asks: [],
      bids: [{ price: "0.55", size: "100" }],
      mid: 0.5,
    });
    // Selling above mid is favorable → negative slippage.
    expect(f.slippagePct).toBeCloseTo(-10, 4);
  });
});

describe("Polymarket's fee", () => {
  const asks = [
    { price: "0.60", size: "100" },
    { price: "0.50", size: "10" },
  ];

  it("is added up level by level", () => {
    const f = estimateMarketFill({
      side: "buy",
      amount: 11, // 10 shares at 0.50, 10 at 0.60
      asks,
      bids: [],
      mid: 0.5,
      feeRate: 0.01,
    });
    expect(f.usdc).toBeCloseTo(11, 6);
    expect(f.feeUsd).toBeCloseTo(10 * 0.01 * 0.25 + 10 * 0.01 * 0.24, 6);
  });

  it("only applies to the part of a limit order that fills at once", () => {
    const fill = (shares: number, price: number) =>
      limitFillNow({ side: "buy", shares, price, asks, bids: [], feeRate: 0.01 });
    expect(fill(50, 0.55).shares).toBe(10);
    expect(fill(50, 0.55).feeUsd).toBeCloseTo(10 * 0.01 * 0.25, 6);
    expect(fill(50, 0.49)).toEqual({ shares: 0, feeUsd: 0 });
  });

  it("stops at the number of shares a limit buy asks for", () => {
    // 10 shares at 0.50, the other 40 at 0.60.
    const f = limitFillNow({
      side: "buy",
      shares: 50,
      price: 0.6,
      asks,
      bids: [],
      feeRate: 0.01,
    });
    expect(f.shares).toBeCloseTo(50, 6);
    expect(f.feeUsd).toBeCloseTo(10 * 0.01 * 0.25 + 40 * 0.01 * 0.24, 6);
  });

  it("limit sells take bids at or above their price", () => {
    const bids = [
      { price: "0.30", size: "100" },
      { price: "0.40", size: "10" },
    ];
    const f = limitFillNow({ side: "sell", shares: 50, price: 0.35, asks: [], bids });
    expect(f.shares).toBe(10);
  });
});

describe("price limit of a market order", () => {
  it("starts from the last level the estimate needs", () => {
    const asks = [
      { price: "0.90", size: "100" },
      { price: "0.60", size: "100" },
      { price: "0.50", size: "10" },
    ];
    const worst = (amount: number) =>
      estimateMarketFill({ side: "buy", amount, asks, bids: [], mid: null })
        .worstPrice;
    expect(worst(5)).toBe(0.5);
    expect(worst(6)).toBe(0.6);
    expect(worst(1000)).toBe(0.9);
  });

  it("allows up to 5% more on a buy and 5% less on a sale", () => {
    expect(marketPriceLimit("buy", 0.4, 0.01)).toBe(0.42);
    expect(marketPriceLimit("sell", 0.4, 0.01)).toBe(0.38);
    expect(marketPriceLimit("buy", 0.445, 0.001)).toBe(0.467);
    expect(marketPriceLimit("sell", 0.445, 0.001)).toBe(0.423);
    expect(marketPriceLimit("buy", 0.3, 0.0025)).toBe(0.315);
  });

  it("allows nothing when one price step is already more than 5%", () => {
    expect(marketPriceLimit("buy", 0.05, 0.01)).toBe(0.05);
    expect(marketPriceLimit("sell", 0.05, 0.01)).toBe(0.05);
    expect(marketPriceLimit("buy", 0.29, 0.1)).toBe(0.3);
  });

  it("stays between 0 and 1", () => {
    expect(marketPriceLimit("buy", 0.98, 0.01)).toBe(0.99);
    expect(marketPriceLimit("buy", 0.999, 0.001)).toBe(0.999);
    expect(marketPriceLimit("sell", 0.001, 0.001)).toBe(0.001);
  });
});

describe("closing a position", () => {
  it("asks first when more than 5% and more than a dollar would be lost", () => {
    expect(sellsFarBelow(94, 100)).toBe(true);
    expect(sellsFarBelow(95.5, 100)).toBe(false);
    expect(sellsFarBelow(101, 100)).toBe(false);
    expect(sellsFarBelow(0.5, 1.4)).toBe(false); // ninety cents
    expect(sellsFarBelow(0.3, 1.4)).toBe(true);
  });

  it("reads a book in any order and skips empty levels", () => {
    const raw = [
      { price: "0.4", size: "10" },
      { price: "0.2", size: "0" },
      { price: "0.1", size: "5" },
      { price: "0.5", size: "1" },
    ];
    expect(sortLevels(raw, "bids").map((l) => l.price)).toEqual(["0.1", "0.4", "0.5"]);
    expect(sortLevels(raw, "asks").map((l) => l.price)).toEqual(["0.5", "0.4", "0.1"]);
    expect(sortLevels(undefined, "bids")).toEqual([]);
  });
});
