import { describe, expect, it } from "vitest";
import { listTotals } from "./listTotals";
import type { TableRow } from "./types";

const row = (over: Partial<TableRow>) =>
  ({ family: "unmatched", symbol: null, liveState: "deferred", volume24h: 0, ...over }) as TableRow;

describe("listTotals", () => {
  it("counts token launches under the Launch button", () => {
    const { families } = listTotals([
      row({ family: "fdv_after_launch" }),
      row({ family: "token_launch" }),
      row({ family: "subjective" }),
    ]);
    expect(families).toEqual({ all: 3, fdv_after_launch: 2, subjective: 1 });
  });

  it("lists coins of price markets only, the largest first", () => {
    const btc = row({ family: "binance_price", symbol: "BTC", liveState: "live" });
    const eth = row({ family: "binance_price", symbol: "ETH", liveState: "live" });
    const upDown = row({ family: "up_down", symbol: "SOL" });
    const t = listTotals([eth, btc, upDown, btc, row({ volume24h: 12.5 })]);
    expect(t.tickers).toEqual([
      { ticker: "BTC", count: 2 },
      { ticker: "ETH", count: 1 },
    ]);
    expect(t.live).toBe(3);
    expect(t.volume24h).toBe(12.5);
  });

  it("names ten coins at most, in the same order every time", () => {
    const rows = [..."LKJIHGFEDCBA"].map((symbol) =>
      row({ family: "binance_price", symbol }),
    );
    expect(listTotals(rows).tickers.map((t) => t.ticker).join("")).toBe("ABCDEFGHIJ");
  });
});
