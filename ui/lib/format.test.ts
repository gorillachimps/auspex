import { describe, expect, it } from "vitest";
import {
  fmtCoinPrice,
  fmtDay,
  fmtDeadlineDate,
  fmtEtMoment,
  fmtSignedPP,
  positionCloses,
} from "./format";

describe("fmtCoinPrice", () => {
  it("keeps the digits of cheap coins", () => {
    expect([0.0021, 0.00001234, 0.5, 1.23, 65_000, 0, null].map(fmtCoinPrice)).toEqual([
      "$0.0021",
      "$0.00001234",
      "$0.50",
      "$1.23",
      "$65,000",
      "$0.00",
      "—",
    ]);
  });
});

describe("deadlines are in New York time", () => {
  it("midnight belongs to the day before", () => {
    expect(fmtDeadlineDate("2027-01-01T05:00:00Z")).toBe("Dec 31, 2026");
    expect(fmtDeadlineDate("2026-07-01T04:00:00Z")).toBe("Jun 30, 2026");
    expect(fmtDeadlineDate("2026-12-26T17:00:00Z")).toBe("Dec 26, 2026");
    expect(fmtDeadlineDate("soon")).toBeNull();
  });
  it("names the moment one price decides a market", () => {
    expect(fmtEtMoment("2026-12-26T17:00:00Z")).toBe("12:00 PM ET on Dec 26, 2026");
    expect(fmtEtMoment("2026-07-04T16:00:00Z")).toBe("12:00 PM ET on Jul 4, 2026");
    expect(fmtEtMoment(null)).toBeNull();
  });
  it("shows a plain day as it is", () => {
    expect(fmtDay("2027-12-31")).toBe("Dec 31, 2027");
  });
});

describe("positionCloses", () => {
  // 11 PM on Dec 25 in New York, already Dec 26 in UTC.
  const now = new Date("2026-12-26T04:00:00Z");
  const closes = (day: string | null | undefined) => positionCloses(day, now);
  it("counts days in New York", () => {
    expect(closes("2026-12-24")).toEqual({ text: "ended", urgency: "ended" });
    expect(closes("2026-12-25")).toEqual({ text: "today", urgency: "urgent" });
    expect(closes("2026-12-26T00:00:00Z")).toEqual({ text: "1d", urgency: "soon" });
    expect(closes("2027-01-31")).toEqual({ text: "37d", urgency: "later" });
  });
  it("says nothing without a day", () => {
    expect(closes(null)).toEqual({ text: "—", urgency: "unknown" });
    expect(closes("")).toEqual({ text: "—", urgency: "unknown" });
  });
});

it("fmtSignedPP rounds rises and falls the same way", () => {
  expect(fmtSignedPP(0.053)).toEqual({ text: "5%", sign: 1 });
  expect(fmtSignedPP(-0.053)).toEqual({ text: "5%", sign: -1 });
  expect(fmtSignedPP(-0.004)).toEqual({ text: "0.4%", sign: -1 });
  expect(fmtSignedPP(0.0001)).toEqual({ text: "0%", sign: 0 });
});
