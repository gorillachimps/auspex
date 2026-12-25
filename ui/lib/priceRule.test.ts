import { describe, expect, it } from "vitest";
import {
  distanceFromLine,
  distanceLabel,
  distanceText,
  distanceToYes,
  fmtMove,
  isCloseCall,
  lineText,
  priceSide,
} from "./priceRule";
import type { TableRow } from "./types";

function row(over: Partial<TableRow>): TableRow {
  return {
    liveState: "live",
    thresholdOp: ">=",
    thresholdValue: 100,
    currentValue: 95,
    distancePct: 0.05,
    alreadyTriggered: false,
    ...over,
  } as TableRow;
}

describe("distanceToYes", () => {
  it("excludes the upper end of a range, as Polymarket's rules do", () => {
    const range = {
      thresholdOp: "between",
      thresholdValue: 44_000,
      thresholdUpper: 46_000,
    };
    expect(distanceToYes(range, 44_000)).toBeLessThanOrEqual(0);
    expect(distanceToYes(range, 45_999)).toBeLessThan(0);
    // At the upper end the market is NO, but there is no distance left to show.
    expect(distanceToYes(range, 46_000)).toBe(0);
  });

  it("is null without a level, a direction or a price", () => {
    expect(distanceToYes({ thresholdOp: ">=", thresholdValue: null }, 1)).toBeNull();
    expect(distanceToYes({ thresholdOp: null, thresholdValue: 1 }, 1)).toBeNull();
    expect(distanceToYes({ thresholdOp: ">=", thresholdValue: 1 }, 0)).toBeNull();
  });
});

describe("what the table and the sentences say", () => {
  it("price still has to rise or fall", () => {
    expect(distanceLabel(row({}))).toBe("↑ 5.0%");
    expect(distanceText(row({}))).toBe("must rise 5.0%");
    const below = row({ thresholdOp: "<=", distancePct: 0.393 });
    expect(distanceLabel(below)).toBe("↓ 39.3%");
    expect(distanceText(below)).toBe("must fall 39.3%");
  });

  it("price is past the line in a market that one price decides", () => {
    const r = row({ distancePct: -0.03 });
    expect(priceSide(r)).toBe("yes");
    expect(distanceLabel(r)).toBe("above by 3.0%");
    expect(distanceText(r)).toBe("3.0% above the line now");
  });

  it("ranges", () => {
    const range = row({ thresholdOp: "between", thresholdUpper: 110 });
    expect(distanceLabel({ ...range, currentValue: 95, distancePct: 0.05 })).toBe("↑ 5.0%");
    expect(distanceLabel({ ...range, currentValue: 120, distancePct: 0.08 })).toBe("↓ 8.0%");
    expect(distanceLabel({ ...range, currentValue: 105, distancePct: -0.04 })).toBe("in range");
    expect(lineText({ ...range, thresholdValue: 44_000, thresholdUpper: 46_000 })).toBe(
      "$44,000–$46,000",
    );
  });

  it("decided markets have no distance", () => {
    const r = row({ alreadyTriggered: true, distancePct: -0.01 });
    expect(distanceLabel(r)).toBe("triggered");
    expect(distanceFromLine(r)).toBeNull();
  });

  it("says nothing without a live price", () => {
    expect(distanceLabel(row({ liveState: "deferred" }))).toBeNull();
    expect(distanceText(row({ distancePct: null }))).toBeNull();
  });

  it("uses fewer decimals as the number grows", () => {
    expect([0.0004, 0.052, 1.5].map(fmtMove)).toEqual(["0.04%", "5.2%", "150%"]);
  });
});

it("a close call needs a high flip score and open odds", () => {
  expect(isCloseCall({ rc: 80, impliedYes: 0.5 })).toBe(true);
  expect(isCloseCall({ rc: 80, impliedYes: 0.95 })).toBe(false);
  expect(isCloseCall({ rc: 40, impliedYes: 0.5 })).toBe(false);
  expect(isCloseCall({ rc: null, impliedYes: 0.5 })).toBe(false);
});
