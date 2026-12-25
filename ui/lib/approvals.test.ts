import { describe, expect, it } from "vitest";
import { decodeFunctionData, erc20Abi, maxUint256 } from "viem";
import {
  approvalCalls,
  approvalsNeeded,
  missingApprovals,
  type ApprovalRow,
} from "./approvals";
import {
  CONDITIONAL_TOKENS,
  EXCHANGE,
  EXCHANGE_V3,
  NEG_RISK_ADAPTER,
  NEG_RISK_EXCHANGE,
  POSITION_MANAGER,
  PUSD,
} from "./contracts";

describe("approvalsNeeded", () => {
  it("v2 markets use one exchange, with or without negative risk", () => {
    expect(approvalsNeeded("buy", "v2", true)).toEqual([
      { token: PUSD, spender: EXCHANGE_V3 },
    ]);
    expect(approvalsNeeded("sell", "v2", false)).toEqual([
      { token: POSITION_MANAGER, spender: EXCHANGE_V3 },
    ]);
  });
  it("older markets use theirs", () => {
    expect(approvalsNeeded("buy", "v1", false)).toEqual([
      { token: PUSD, spender: EXCHANGE },
    ]);
    expect(approvalsNeeded("sell", "v1", true)).toEqual([
      { token: CONDITIONAL_TOKENS, spender: NEG_RISK_EXCHANGE },
      { token: CONDITIONAL_TOKENS, spender: NEG_RISK_ADAPTER },
    ]);
  });
});

describe("missingApprovals", () => {
  const need = approvalsNeeded("buy", "v2", false);
  const row = (over: Partial<ApprovalRow>): ApprovalRow => ({
    token: PUSD.toLowerCase(),
    spender: EXCHANGE_V3.toLowerCase(),
    standard: "erc20",
    amount: "max",
    approved: true,
    ...over,
  });

  it("only the maximum counts for pUSD", () => {
    expect(missingApprovals([row({})], need)).toEqual([]);
    expect(missingApprovals([row({ amount: "5000000" })], need)).toEqual(need);
    expect(missingApprovals([row({ approved: false })], need)).toEqual(need);
    expect(missingApprovals([], need)).toEqual(need);
  });
  it("shares have no amount", () => {
    const shares = approvalsNeeded("sell", "v2", false);
    const given = row({ token: POSITION_MANAGER, amount: null });
    expect(missingApprovals([given], shares)).toEqual([]);
  });
});

it("approvalCalls gives the maximum for pUSD and 'all' for shares", () => {
  const [money, shares] = approvalCalls([
    { token: PUSD, spender: EXCHANGE_V3 },
    { token: POSITION_MANAGER, spender: EXCHANGE_V3 },
  ]);
  expect(money.to).toBe(PUSD);
  expect(decodeFunctionData({ abi: erc20Abi, data: money.data })).toEqual({
    functionName: "approve",
    args: [EXCHANGE_V3, maxUint256],
  });
  expect(shares.to).toBe(POSITION_MANAGER);
  expect(shares.data.startsWith("0xa22cb465")).toBe(true); // setApprovalForAll
});
