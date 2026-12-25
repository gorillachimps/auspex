// Which Polymarket contracts may move an account's pUSD and shares, and which of
// them an order needs. Polymarket reports the live on-chain state for any
// account at /v2/approvals, without a key.

import {
  encodeFunctionData,
  erc20Abi,
  maxUint256,
  parseAbi,
  type Address,
} from "viem";
import {
  CONDITIONAL_TOKENS,
  EXCHANGE,
  EXCHANGE_V3,
  NEG_RISK_ADAPTER,
  NEG_RISK_EXCHANGE,
  POSITION_MANAGER,
  PUSD,
} from "./contracts";
import type { MarketVersion } from "./marketInfo";
import type { Call } from "./relay";

export type ApprovalRow = {
  token: string;
  spender: string;
  standard: string;
  amount?: string | null;
  approved: boolean;
};

export type ApprovalNeed = { token: Address; spender: Address };

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The approvals an order of this kind needs, per Polymarket's docs:
 *  https://docs.polymarket.com/trading/wallets-auth (Set Up Trading Approvals) */
export function approvalsNeeded(
  side: "buy" | "sell",
  version: MarketVersion,
  negRisk: boolean,
): ApprovalNeed[] {
  const spenders =
    version === "v2"
      ? [EXCHANGE_V3]
      : negRisk
        ? [NEG_RISK_EXCHANGE, NEG_RISK_ADAPTER]
        : [EXCHANGE];
  const token =
    side === "buy"
      ? PUSD
      : version === "v2"
        ? POSITION_MANAGER
        : CONDITIONAL_TOKENS;
  return spenders.map((spender) => ({ token, spender }));
}

/**
 * True when an approval is good enough to trade with. Shares are either
 * approved or not. For pUSD Polymarket accepts only the maximum allowance from
 * 2026-12-29 on, which it reports as "max"; a smaller one is refused even when
 * it covers the order.
 */
function isGranted(row: ApprovalRow): boolean {
  if (!row.approved) return false;
  return same(row.token, PUSD) ? row.amount === "max" : true;
}

export function missingApprovals(
  rows: ApprovalRow[],
  needs: ApprovalNeed[],
): ApprovalNeed[] {
  return needs.filter(
    (need) =>
      !rows.some(
        (row) =>
          same(row.token, need.token) &&
          same(row.spender, need.spender) &&
          isGranted(row),
      ),
  );
}

/** The calls that give these approvals, as Polymarket's own setup does: the
 *  maximum amount for pUSD, and "all" for shares. */
export function approvalCalls(needs: ApprovalNeed[]): Call[] {
  return needs.map(({ token, spender }) => ({
    to: token,
    data:
      token === PUSD
        ? encodeFunctionData({
            abi: erc20Abi,
            functionName: "approve",
            args: [spender, maxUint256],
          })
        : encodeFunctionData({
            abi: parseAbi([
              "function setApprovalForAll(address operator, bool approved)",
            ]),
            functionName: "setApprovalForAll",
            args: [spender, true],
          }),
  }));
}

export async function fetchApprovals(account: string): Promise<ApprovalRow[]> {
  const r = await fetch(
    `https://data-api.polymarket.com/v2/approvals?user=${encodeURIComponent(account)}`,
    { cache: "no-store" },
  );
  if (!r.ok) throw new Error(`approvals: HTTP ${r.status}`);
  const j = (await r.json()) as { data?: { contracts?: unknown } | null };
  const rows = j.data?.contracts;
  if (!Array.isArray(rows)) throw new Error("approvals: unexpected reply");
  return rows.filter(
    (row): row is ApprovalRow =>
      typeof row?.token === "string" &&
      typeof row?.spender === "string" &&
      typeof row?.approved === "boolean",
  );
}
