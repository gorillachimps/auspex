import { describe, expect, it } from "vitest";
import { decodeFunctionData, parseAbi, zeroHash } from "viem";
import {
  CTF_ADAPTER,
  NEG_RISK_CTF_ADAPTER,
  PUSD,
  ROUTER,
} from "./contracts";
import type { Position } from "./dataApi";
import { buildClaimCalls, canClaim, claimableUsd } from "./redeem";

const ADAPTER_ABI = parseAbi([
  "function redeemPositions(address collateralToken, bytes32 parentCollectionId, bytes32 conditionId, uint256[] indexSets)",
]);
const ROUTER_ABI = parseAbi([
  "function redeem(bytes31 conditionId, uint256 outcomeIndex, uint256 amount)",
]);

const CONDITION_A = `0x${"aa".repeat(32)}`;
const CONDITION_B = `0x${"bb".repeat(32)}`;

/** A v2 position ID: one byte of kind, 30 bytes of market, one of outcome. */
function v2Id(kind: number, outcome: number): string {
  const hex = kind.toString(16).padStart(2, "0") + "cd".repeat(30);
  return BigInt(`0x${hex}${outcome.toString(16).padStart(2, "0")}`).toString();
}

/** A settled winner of an older market, worth $10. */
function pos(overrides: Partial<Position>): Position {
  return {
    asset: "1",
    conditionId: CONDITION_A,
    version: "v1",
    size: 10,
    currentValue: 10,
    redeemable: true,
    negativeRisk: false,
    outcomeIndex: 0,
    ...overrides,
  } as Position;
}

const v2 = (overrides: Partial<Position> = {}) =>
  pos({ version: "v2", asset: v2Id(1, 0), ...overrides });

function adapterArgs(data: `0x${string}`) {
  return decodeFunctionData({ abi: ADAPTER_ABI, data }).args;
}

describe("older markets", () => {
  /** What the chain says the account holds. */
  const held = new Map([
    ["1", 10_000_000n],
    ["2", 10_000_000n],
  ]);

  it("one call per market pays both outcomes in pUSD", () => {
    const calls = buildClaimCalls([pos({})], held);
    expect(calls).toHaveLength(1);
    expect(calls[0].to).toBe(CTF_ADAPTER);
    const [collateral, parent, condition, sets] = adapterArgs(calls[0].data);
    expect(collateral).toBe(PUSD);
    expect(parent).toBe(zeroHash);
    expect(condition).toBe(CONDITION_A);
    expect(sets).toEqual([1n, 2n]);
  });

  it("negative-risk markets go to their own payout contract", () => {
    const calls = buildClaimCalls([pos({ negativeRisk: true })], held);
    expect(calls.map((c) => c.to)).toEqual([NEG_RISK_CTF_ADAPTER]);
  });

  it("holding both outcomes still takes one call", () => {
    const calls = buildClaimCalls(
      [pos({ asset: "1" }), pos({ asset: "2", outcomeIndex: 1 })],
      held,
    );
    expect(calls).toHaveLength(1);
  });

  it("skips what has been paid out before", () => {
    const paid = pos({ asset: "1" });
    const other = pos({ asset: "2", conditionId: CONDITION_B });
    const calls = buildClaimCalls([paid, other], new Map([["2", 1n]]));
    expect(calls.map((c) => adapterArgs(c.data)[2])).toEqual([CONDITION_B]);
    expect(buildClaimCalls([paid], new Map([["1", 0n]]))).toEqual([]);
  });

  it("two markets take two calls", () => {
    const calls = buildClaimCalls(
      [pos({ asset: "1" }), pos({ asset: "2", conditionId: CONDITION_B })],
      held,
    );
    expect(calls.map((c) => adapterArgs(c.data)[2])).toEqual([
      CONDITION_A,
      CONDITION_B,
    ]);
  });
});

describe("v2 markets", () => {
  it("claims the exact amount on chain through the Router", () => {
    const p = v2({ asset: v2Id(1, 1), size: 12.3457 });
    const calls = buildClaimCalls([p], new Map([[p.asset, 12_345_678n]]));
    expect(calls).toHaveLength(1);
    expect(calls[0].to).toBe(ROUTER);
    const { args } = decodeFunctionData({
      abi: ROUTER_ABI,
      data: calls[0].data,
    });
    expect(args).toEqual([`0x01${"cd".repeat(30)}`, 1n, 12_345_678n]);
  });

  it("skips shares the chain says are gone", () => {
    const p = v2();
    expect(buildClaimCalls([p], new Map())).toEqual([]);
    expect(buildClaimCalls([p], new Map([[p.asset, 0n]]))).toEqual([]);
  });

  it("doesn't touch combos", () => {
    expect(canClaim(v2({ asset: v2Id(3, 0) }))).toBe(false);
    expect(canClaim(v2({ asset: v2Id(1, 2) }))).toBe(false);
    expect(canClaim(v2({ asset: v2Id(2, 1) }))).toBe(true);
  });
});

describe("what counts as claimable", () => {
  it("leaves out losers and open positions", () => {
    const loser = pos({ currentValue: 0 });
    const open = pos({ redeemable: false });
    expect(canClaim(loser)).toBe(false);
    expect(canClaim(open)).toBe(false);
    expect(buildClaimCalls([loser, open], new Map([["1", 1n]]))).toEqual([]);
    expect(claimableUsd([loser, open, pos({}), v2()])).toBe(20);
  });

  it("leaves out positions without a usable market ID", () => {
    expect(canClaim(pos({ conditionId: "" }))).toBe(false);
    expect(canClaim(pos({ asset: "" }))).toBe(false);
    expect(canClaim(v2({ asset: "" }))).toBe(false);
  });
});
