import { describe, expect, it } from "vitest";
import { summarizeRules } from "./rules";
import type { TableRow } from "./types";

const rules = (r: Partial<TableRow>) =>
  summarizeRules({ thresholdValue: null, endDate: null, ...r } as TableRow);

const PRICE = {
  family: "binance_price",
  source: "binance",
  pair: "BTC/USDT",
  thresholdValue: 90_000,
} as const;

describe("summarizeRules", () => {
  it("any trade at the level decides a touch market", () => {
    expect(
      rules({
        ...PRICE,
        observation: "touch",
        thresholdOp: "<=",
        endDate: "2027-01-01T05:00:00Z",
      }),
    ).toBe(
      "Resolves YES as soon as Binance BTC/USDT trades at $90,000 or lower by Dec 31, 2026.",
    );
  });

  it("one closing price decides the others", () => {
    const close = { ...PRICE, observation: "close", endDate: "2026-12-26T17:00:00Z" } as const;
    expect(rules({ ...close, thresholdOp: ">=" })).toBe(
      "Resolves YES if Binance BTC/USDT is above $90,000 at 12:00 PM ET on Dec 26, 2026. The price before that moment doesn't count.",
    );
    expect(
      rules({ ...close, thresholdOp: "between", thresholdUpper: 92_000 }),
    ).toContain("is at least $90,000 and below $92,000 at 12:00 PM ET");
  });

  it("launch-value markets settle NO without a launch", () => {
    expect(
      rules({
        family: "fdv_after_launch",
        project: "MegaETH",
        thresholdValue: 2_000_000_000,
        thresholdOp: ">=",
        launchBy: "2027-12-31",
      }),
    ).toBe(
      "Resolves YES if the fully diluted value of MegaETH's token is above $2,000,000,000 at 4:00 PM ET on the day after launch. No other moment counts. Resolves NO if there is no launch by Dec 31, 2027.",
    );
  });

  it("points to Polymarket when the rules weren't read", () => {
    expect(rules({ family: "unmatched" })).toBe("The exact rules are on Polymarket.");
    expect(rules({ family: "public_sale" })).toBe("The exact rules are on Polymarket.");
    expect(rules({ family: "token_launch", project: "X", action: "other" })).toBe(
      "The exact rules are on Polymarket.",
    );
  });
});
