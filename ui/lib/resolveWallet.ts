"use client";

import { createPublicClient, fallback, http, isAddress } from "viem";
import { normalize } from "viem/ens";
import { mainnet } from "viem/chains";
import { findAccounts } from "./polymarketAccounts";

// ENS names are looked up on Ethereum. The first address accepts requests from
// browsers without a key; viem's own default is the second try.
const mainnetClient = createPublicClient({
  chain: mainnet,
  transport: fallback([
    http("https://ethereum-rpc.publicnode.com", { timeout: 8_000 }),
    http(),
  ]),
});

/** Thrown when the proxy lookup couldn't run — the caller should offer a retry
 *  rather than route to a possibly-wrong address. */
export const LOOKUP_UNAVAILABLE =
  "Account lookup is temporarily unavailable — please try again in a moment.";

export type ResolvedWallet = {
  /** The address we'll use to query /trades and /positions. Always a
   *  Polymarket proxy when one could be found, else the input itself. */
  proxy: `0x${string}`;
  /** The signer EOA we resolved through, if applicable. Useful for display
   *  ("Wallet 0xabc… → Polymarket account 0xdef…"). */
  eoa: `0x${string}` | null;
  /** The ENS name we resolved through, if applicable. */
  ens: string | null;
  /** Original input the user typed. */
  raw: string;
  /** Did the resolution find a known Polymarket proxy? When false, we're
   *  using the input as-is and queries may return empty. */
  resolvedProxy: boolean;
};

/**
 * Resolve a user-supplied wallet identifier to a Polymarket proxy address.
 *
 * Accepted inputs:
 *   - `0x…` wallet: returns the Polymarket account it owns, the one that holds
 *     the most if there are several. Without one, the address itself.
 *   - `0x…` Polymarket account: returned as it is, since it owns no other
 *     account.
 *   - `name.eth` ENS — resolve to EOA via mainnet ENS, then EOA → proxy.
 *
 * Returns null on unparseable input.
 */
export async function resolveWallet(
  input: string,
): Promise<ResolvedWallet | null> {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // ENS path
  if (trimmed.endsWith(".eth")) {
    let normalised: string;
    try {
      normalised = normalize(trimmed);
    } catch {
      return null;
    }
    let resolvedEoa: `0x${string}` | null = null;
    try {
      const r = await mainnetClient.getEnsAddress({ name: normalised });
      if (r) resolvedEoa = r;
    } catch {
      return null;
    }
    if (!resolvedEoa) return null;
    const account = await accountOf(resolvedEoa);
    return {
      proxy: account ?? resolvedEoa, // no account: queries may be empty
      eoa: resolvedEoa,
      ens: normalised,
      raw: trimmed,
      resolvedProxy: account != null,
    };
  }

  // Address path
  if (!isAddress(trimmed)) return null;
  const addr = trimmed.toLowerCase() as `0x${string}`;

  const account = await accountOf(addr);
  return {
    proxy: account ?? addr,
    eoa: account ? addr : null,
    ens: null,
    raw: trimmed,
    resolvedProxy: account != null,
  };
}

/** The Polymarket account a wallet owns, or null when it has none. Throws when
 *  that couldn't be checked: showing the bare wallet then would make a real
 *  account look empty. */
async function accountOf(
  wallet: `0x${string}`,
): Promise<`0x${string}` | null> {
  const lookup = await findAccounts(wallet);
  if (lookup.status === "unavailable") throw new Error(LOOKUP_UNAVAILABLE);
  return lookup.status === "found" ? lookup.accounts[0].address : null;
}

/** Convenience: short-display form of an address (0xabcd…1234). */
export function shortAddress(addr: string, head = 6, tail = 4): string {
  if (!addr || addr.length < head + tail + 2) return addr;
  return `${addr.slice(0, head)}…${addr.slice(-tail)}`;
}
