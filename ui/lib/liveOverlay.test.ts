import { describe, expect, it } from "vitest";
import { applyLivePrices } from "./liveOverlay";
import type { TableRow } from "./types";

/** "Will BTC reach $62,000?", with BTC at $60,000 in the snapshot. */
function row(over: Partial<TableRow>): TableRow {
  return {
    liveState: "live",
    observation: "touch",
    pair: "BTC/USDT",
    thresholdValue: 62_000,
    thresholdOp: ">=",
    currentValue: 60_000,
    alreadyTriggered: false,
    distancePct: 2_000 / 60_000,
    ...over,
  } as TableRow;
}

const P = { BTCUSDT: 62_185, ETHUSDT: 1_746 };
const one = (over: Partial<TableRow>) => applyLivePrices([row(over)], P).rows[0];

describe("applyLivePrices", () => {
  it("triggers a touch market once the price is at the level", () => {
    const r = one({});
    expect(r.currentValue).toBe(62_185);
    expect(r.alreadyTriggered).toBe(true);
    expect(r.distancePct).toBeCloseTo((62_000 - 62_185) / 62_185, 10);
  });

  it("gives the move still needed as a share of the current price", () => {
    const up = one({ thresholdValue: 70_000 });
    expect(up.alreadyTriggered).toBe(false);
    expect(up.distancePct).toBeCloseTo((70_000 - 62_185) / 62_185, 10);
    const down = one({ thresholdValue: 60_000, thresholdOp: "<=" });
    expect(down.alreadyTriggered).toBe(false);
    expect(down.distancePct).toBeCloseTo((62_185 - 60_000) / 62_185, 10);
  });

  it("never triggers a market that one closing price decides", () => {
    const r = one({ observation: "close" });
    expect(r.distancePct).toBeLessThan(0);
    expect(r.alreadyTriggered).toBe(false);
  });

  it("does not trigger a row whose kind isn't known", () => {
    expect(one({ observation: undefined }).alreadyTriggered).toBe(false);
  });

  it("handles ranges from below, inside and above", () => {
    const range = { observation: "close", thresholdOp: "between" } as const;
    const below = one({ ...range, thresholdValue: 64_000, thresholdUpper: 66_000 });
    expect(below.distancePct).toBeCloseTo((64_000 - 62_185) / 62_185, 10);
    const inside = one({ ...range, thresholdValue: 62_000, thresholdUpper: 64_000 });
    expect(inside.distancePct).toBeCloseTo(-185 / 62_185, 10);
    const above = one({ ...range, thresholdValue: 58_000, thresholdUpper: 60_000 });
    expect(above.distancePct).toBeCloseTo((62_185 - 60_000) / 62_185, 10);
  });
});

describe("rows it leaves alone", () => {
  it.each<[string, Partial<TableRow>]>([
    ["no live price in the snapshot", { liveState: "deferred" }],
    ["coin without a price", { pair: "DOGE/USDT" }],
    ["no pair", { pair: null }],
    ["no direction", { thresholdOp: null }],
    ["range without an upper end", { thresholdOp: "between" }],
    ["same price as before", { currentValue: 62_185 }],
  ])("%s", (_, over) => {
    const r = row(over);
    const { rows, updated } = applyLivePrices([r], P);
    expect(updated).toBe(0);
    expect(rows[0]).toBe(r);
  });
});
