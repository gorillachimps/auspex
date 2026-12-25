import { describe, expect, it } from "vitest";
import { maxBuyUsd, takerFeeUsd } from "./fees";
import { decimalsForTick, tickToString } from "./tick";

describe("takerFeeUsd", () => {
  it("is shares × rate × price × (1 − price)", () => {
    expect(takerFeeUsd(100, 0.5, 0.01)).toBeCloseTo(0.25, 10);
    expect(takerFeeUsd(100, 0.9, 0.05)).toBeCloseTo(0.45, 10);
  });
  it("is zero for impossible input", () => {
    expect(takerFeeUsd(0, 0.5, 0.01)).toBe(0);
    expect(takerFeeUsd(100, 1, 0.01)).toBe(0);
    expect(takerFeeUsd(100, 0.5, 0)).toBe(0);
  });
});

describe("maxBuyUsd", () => {
  it("leaves room for the fee", () => {
    for (const [balance, ask, rate] of [
      [100, 0.4, 0.01],
      [25.37, 0.03, 0.05],
      [7, 0.97, 0.01],
    ]) {
      const spend = maxBuyUsd(balance, ask, rate);
      const fee = takerFeeUsd(spend / ask, ask, rate);
      expect(spend + fee).toBeLessThanOrEqual(balance + 1e-9);
      expect(spend + fee).toBeGreaterThan(balance - 0.02);
    }
  });
  it("assumes the highest fee when there is no price", () => {
    expect(maxBuyUsd(100, null, 0.01)).toBe(99);
    expect(maxBuyUsd(0, 0.5, 0.01)).toBe(0);
  });
});

describe("price steps", () => {
  it("knows Polymarket's steps", () => {
    expect([0.1, 0.01, 0.005, 0.0025, 0.001, 0.0001].map(decimalsForTick)).toEqual([
      1, 2, 3, 4, 3, 4,
    ]);
    expect(tickToString(null)).toBe("0.01");
    expect(tickToString(0.2)).toBe("0.01");
  });
});
