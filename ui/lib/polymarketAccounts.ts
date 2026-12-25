// Finds the Polymarket accounts a wallet owns. Each possible account address
// follows from the wallet's own address (lib/polymarketDerive), so all that is
// left to ask is which of the four exist and what they hold.

import { erc20Abi, type Address } from "viem";
import { PUSD, USDC_E } from "./contracts";
import { fetchPositionsValue } from "./dataApi";
import { findPolymarketProxy } from "./findPolymarketProxy";
import { polygonReadClient } from "./polygonClient";
import {
  classifyProxy,
  deriveCandidates,
  type ProxyType,
} from "./polymarketDerive";

export type PolymarketAccount = {
  address: Address;
  type: ProxyType;
  /** pUSD that orders can be paid with. Null when it couldn't be read. */
  cashUsd: number | null;
  /** What its open positions are worth. Null when it couldn't be read. */
  positionsUsd: number | null;
  /** Everything it holds: pUSD, positions and USDC.e, which orders can't be
   *  paid with. Null when any of the three couldn't be read. */
  totalUsd: number | null;
};

export type AccountLookup =
  /** `certain` is false when the wallet owns several accounts and it isn't
   *  known which one holds the most. The user should pick then. */
  | { status: "found"; accounts: PolymarketAccount[]; certain: boolean }
  | { status: "none" }
  | { status: "unavailable" };

/** Most money first. Between accounts that hold the same, the one Polymarket's
 *  own site uses goes first. */
export function rankAccounts(
  accounts: PolymarketAccount[],
  polymarketUses: string | null,
): PolymarketAccount[] {
  const known = accounts.every((a) => a.totalUsd != null);
  const uses = (a: PolymarketAccount) =>
    a.address.toLowerCase() === polymarketUses?.toLowerCase() ? 1 : 0;
  return [...accounts].sort(
    (a, b) =>
      (known ? (b.totalUsd ?? 0) - (a.totalUsd ?? 0) : 0) || uses(b) - uses(a),
  );
}

async function isDeployed(address: Address): Promise<boolean> {
  const code = await polygonReadClient.getCode({ address });
  return !!code && code !== "0x";
}

async function readAccount(
  address: Address,
  type: ProxyType,
): Promise<PolymarketAccount> {
  const balance = (token: Address) =>
    polygonReadClient
      .readContract({
        address: token,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [address],
      })
      .then((raw) => Number(raw) / 1e6)
      .catch(() => null);
  const [cash, old, positions] = await Promise.all([
    balance(PUSD),
    balance(USDC_E),
    fetchPositionsValue(address).catch(() => null),
  ]);
  return {
    address,
    type,
    cashUsd: cash,
    positionsUsd: positions,
    totalUsd:
      cash == null || old == null || positions == null
        ? null
        : cash + old + positions,
  };
}

/** The account polymarket.com itself opens for this wallet, if it says. */
async function accountOnPolymarket(eoa: Address): Promise<string | null> {
  try {
    const r = await fetch(
      `https://gamma-api.polymarket.com/public-profile?address=${eoa}`,
    );
    const j = r.ok ? ((await r.json()) as { proxyWallet?: unknown }) : null;
    return typeof j?.proxyWallet === "string" ? j.proxyWallet : null;
  } catch {
    return null;
  }
}

/**
 * Every Polymarket account that belongs to a wallet, best choice first.
 *
 * "none" is only returned when all four addresses were checked and none exists.
 * When Polygon can't be read, the site's own server is asked instead, which
 * uses a different provider and returns the single best account.
 */
export async function findAccounts(eoa: Address): Promise<AccountLookup> {
  const candidates = deriveCandidates(eoa);
  let deployed: boolean[];
  try {
    deployed = await Promise.all(candidates.map((c) => isDeployed(c.address)));
  } catch {
    const server = await findPolymarketProxy(eoa);
    if (server.status === "none") return { status: "none" };
    const type = server.proxy ? classifyProxy(eoa, server.proxy) : null;
    if (!server.proxy || !type) return { status: "unavailable" };
    return {
      status: "found",
      accounts: [
        {
          address: server.proxy,
          type,
          cashUsd: null,
          positionsUsd: null,
          totalUsd: null,
        },
      ],
      // It looks at cash only, so with several accounts the user decides.
      certain: server.count === 1,
    };
  }

  const existing = candidates.filter((_, i) => deployed[i]);
  if (existing.length === 0) return { status: "none" };
  const accounts = await Promise.all(
    existing.map((c) => readAccount(c.address, c.type)),
  );
  if (accounts.length === 1) {
    return { status: "found", accounts, certain: true };
  }
  return {
    status: "found",
    accounts: rankAccounts(accounts, await accountOnPolymarket(eoa)),
    certain: accounts.every((a) => a.totalUsd != null),
  };
}
