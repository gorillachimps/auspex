// Claims the money of settled positions without gas, through the relayer. The
// payout arrives in the same Polymarket account, as pUSD.
// https://docs.polymarket.com/trading/positions/manage (Redeem Resolved Positions)

import {
  encodeFunctionData,
  parseAbi,
  toHex,
  zeroHash,
  type Address,
  type Hex,
  type WalletClient,
} from "viem";
import {
  CONDITIONAL_TOKENS,
  CTF_ADAPTER,
  NEG_RISK_CTF_ADAPTER,
  POSITION_MANAGER,
  PUSD,
  ROUTER,
} from "./contracts";
import { stageOf, type Position } from "./dataApi";
import { polygonReadClient } from "./polygonClient";
import { relayCalls, type Call } from "./relay";

const ADAPTER_ABI = parseAbi([
  "function redeemPositions(address collateralToken, bytes32 parentCollectionId, bytes32 conditionId, uint256[] indexSets)",
]);
const ROUTER_ABI = parseAbi([
  "function redeem(bytes31 conditionId, uint256 outcomeIndex, uint256 amount)",
]);
const SHARES_ABI = parseAbi([
  "function balanceOf(address account, uint256 id) view returns (uint256)",
  "function isApprovedForAll(address account, address operator) view returns (bool)",
  "function setApprovalForAll(address operator, bool approved)",
]);

/** What settled positions still pay together, in dollars. */
export function claimableUsd(positions: Position[]): number {
  return positions.reduce(
    (sum, p) => sum + (stageOf(p) === "won" ? p.currentValue : 0),
    0,
  );
}

/** Condition and outcome of a v2 position, both contained in its ID. Null for
 *  combos, which this site doesn't pay out. */
function readPositionId(asset: string): {
  conditionId: Hex;
  outcome: bigint;
} | null {
  const id = BigInt(asset);
  const kind = id >> 248n; // 1 = yes/no market, 2 = one of several outcomes
  const outcome = id & 255n;
  if ((kind !== 1n && kind !== 2n) || outcome > 1n) return null;
  return { conditionId: toHex(id >> 8n, { size: 31 }), outcome };
}

/** True when this site knows how to pay the position out. */
export function canClaim(p: Position): boolean {
  if (stageOf(p) !== "won") return false;
  if (!/^\d+$/.test(p.asset)) return false;
  return p.version === "v1"
    ? /^0x[0-9a-f]{64}$/i.test(p.conditionId)
    : readPositionId(p.asset) != null;
}

/**
 * The calls that pay out every claimable position in the list. An older market
 * needs one call, which pays all shares the account holds in it. A v2 market
 * needs one per outcome, with the exact number of shares.
 */
export function buildClaimCalls(
  positions: Position[],
  /** Shares per token ID, in millionths, as the chain reports them. Positions
   *  without any have been paid out already and are left out. */
  held: Map<string, bigint>,
): Call[] {
  const calls: Call[] = [];
  const conditions = new Set<string>();
  for (const p of positions) {
    const amount = held.get(p.asset) ?? 0n;
    if (!canClaim(p) || amount === 0n) continue;
    if (p.version === "v2") {
      const position = readPositionId(p.asset);
      if (!position) continue;
      calls.push({
        to: ROUTER,
        data: encodeFunctionData({
          abi: ROUTER_ABI,
          functionName: "redeem",
          args: [position.conditionId, position.outcome, amount],
        }),
      });
      continue;
    }
    const condition = p.conditionId.toLowerCase();
    if (conditions.has(condition)) continue;
    conditions.add(condition);
    calls.push({
      to: p.negativeRisk ? NEG_RISK_CTF_ADAPTER : CTF_ADAPTER,
      data: encodeFunctionData({
        abi: ADAPTER_ABI,
        functionName: "redeemPositions",
        // 1 and 2 stand for the first and the second outcome.
        args: [PUSD, zeroHash, p.conditionId as Hex, [1n, 2n]],
      }),
    });
  }
  return calls;
}

/** The contract that holds the shares a payout contract takes. */
function sharesHeldBy(target: Address): Address {
  return target === ROUTER ? POSITION_MANAGER : CONDITIONAL_TOKENS;
}

export function approveSharesCall(shares: Address, operator: Address): Call {
  return {
    to: shares,
    data: encodeFunctionData({
      abi: SHARES_ABI,
      functionName: "setApprovalForAll",
      args: [operator, true],
    }),
  };
}

/**
 * Claims the given positions in one transaction. Payout contracts the account
 * hasn't approved yet are approved in the same one. Resolves with the hash of
 * the transaction and the positions it paid out. The hash is null when all of
 * them had been paid out before.
 */
export async function claimPositions({
  walletClient,
  owner,
  account,
  positions,
}: {
  walletClient: WalletClient;
  owner: Address;
  account: Address;
  positions: Position[];
}): Promise<{ hash: string | null; paid: Position[] }> {
  const claimable = positions.filter(canClaim);
  // The Data API still lists a position for a while after it was paid out, and
  // it rounds share counts to four decimals. The chain has the exact numbers.
  const balances = await Promise.all(
    claimable.map((p) =>
      polygonReadClient.readContract({
        address: p.version === "v2" ? POSITION_MANAGER : CONDITIONAL_TOKENS,
        abi: SHARES_ABI,
        functionName: "balanceOf",
        args: [account, BigInt(p.asset)],
      }),
    ),
  );
  const claims = buildClaimCalls(
    claimable,
    new Map(claimable.map((p, i) => [p.asset, balances[i]])),
  );
  if (claims.length === 0) return { hash: null, paid: [] };

  const targets = [...new Set(claims.map((c) => c.to))];
  const approved = await Promise.all(
    targets.map((target) =>
      polygonReadClient.readContract({
        address: sharesHeldBy(target),
        abi: SHARES_ABI,
        functionName: "isApprovedForAll",
        args: [account, target],
      }),
    ),
  );
  const approvals = targets
    .filter((_, i) => !approved[i])
    .map((target) => approveSharesCall(sharesHeldBy(target), target));

  const hash = await relayCalls({
    walletClient,
    owner,
    account,
    calls: [...approvals, ...claims],
  });
  return { hash, paid: claimable.filter((_, i) => balances[i] > 0n) };
}
