import { describe, expect, it } from "vitest";
import { sortRows } from "./sortRows";
import { outcomeName, projectToRow, type TableRow } from "./types";

const NOW = Date.parse("2026-12-25T12:00:00Z");
const row = (id: string, over: Partial<TableRow>) =>
  ({
    id,
    liveState: "live",
    alreadyTriggered: false,
    distancePct: null,
    oneDayChange: null,
    endDate: "2026-12-31T00:00:00Z",
    volume24h: 0,
    ...over,
  }) as TableRow;
const ids = (rows: TableRow[], id: string, desc: boolean) =>
  sortRows(rows, [{ id, desc }], NOW).map((r) => r.id);

describe("sortRows", () => {
  it("by distance uses the size of the gap, whichever side the price is on", () => {
    const rows = [
      row("far", { distancePct: 0.4 }),
      row("past", { distancePct: -0.03 }),
      row("near", { distancePct: 0.01 }),
      row("decided", { distancePct: -0.001, alreadyTriggered: true }),
      row("no price", { liveState: "deferred" }),
    ];
    expect(ids(rows, "delta", false)).toEqual(["near", "past", "far", "decided", "no price"]);
    expect(ids(rows, "delta", true)).toEqual(["far", "past", "near", "decided", "no price"]);
  });

  it("by time left puts ended markets last either way", () => {
    const rows = [
      row("ended", { endDate: "2026-12-25T11:59:00Z" }),
      row("later", { endDate: "2027-06-01T00:00:00Z" }),
      row("soon", { endDate: "2026-12-25T13:00:00Z" }),
      row("no date", { endDate: null }),
    ];
    expect(ids(rows, "days", false)).toEqual(["soon", "later", "ended", "no date"]);
    expect(ids(rows, "days", true)).toEqual(["later", "soon", "ended", "no date"]);
  });

  it("by 24-hour change uses its size and skips ended markets", () => {
    const rows = [
      row("up", { oneDayChange: 0.02 }),
      row("down", { oneDayChange: -0.3 }),
      row("ended", { oneDayChange: 0.99, endDate: "2026-12-25T00:00:00Z" }),
    ];
    expect(ids(rows, "delta24h", true)).toEqual(["down", "up", "ended"]);
  });

  it("keeps the order of ties and of an unsorted list", () => {
    const rows = [row("a", { volume24h: 5 }), row("b", { volume24h: 5 })];
    expect(ids(rows, "volume24h", true)).toEqual(["a", "b"]);
    expect(sortRows(rows, [], NOW)).toBe(rows);
  });
});

describe("rows", () => {
  it("leave out fields that don't apply", () => {
    const base = { id: "1", question: "Q", slug: "q", family: "unmatched" } as const;
    const plain = projectToRow({ ...base, fee_rate: 0.01 });
    expect(Object.keys(plain)).not.toContain("feeRate");
    expect(Object.keys(plain)).not.toContain("outcomes");
    expect(projectToRow({ ...base, fee_rate: 0.05, outcomes: ["Up", "Down"] })).toMatchObject({
      feeRate: 0.05,
      outcomes: ["Up", "Down"],
    });
  });
  it("name their outcomes", () => {
    expect(outcomeName({ outcomes: ["Up", "Down"] }, "no")).toBe("Down");
    expect(outcomeName({ outcomes: undefined }, "yes")).toBe("Yes");
  });
});
