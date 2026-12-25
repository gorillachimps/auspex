// Runs contract calls from a Polymarket account through Polymarket's relayer.
// The connected wallet signs them and the relayer pays the gas.

import {
  RelayClient,
  RelayerTxType,
} from "@polymarket/builder-relayer-client";
import type { Address, Hex, WalletClient } from "viem";
import { polygon } from "viem/chains";
import { classifyProxy } from "./polymarketDerive";

export type Call = { to: Address; data: Hex };

/** The connected wallet doesn't own the account the calls are for. */
export class NotYourAccount extends Error {
  constructor() {
    super("The connected wallet doesn't own this Polymarket account.");
  }
}

/**
 * Submits the calls as one transaction of `account`: either all of them run or
 * none. Resolves with the transaction hash once it is on chain, and throws when
 * it fails or takes longer than about three minutes.
 *
 * The client talks to /api/relay, which adds this site's relayer key on the
 * server. That key only works for one wallet, see useCanRelay.
 */
export async function relayCalls({
  walletClient,
  owner,
  account,
  calls,
}: {
  walletClient: WalletClient;
  /** The connected wallet, which owns `account`. */
  owner: Address;
  account: Address;
  calls: Call[];
}): Promise<string> {
  if (calls.length === 0) throw new Error("There is nothing to send.");
  const type = classifyProxy(owner, account);
  if (!type) throw new NotYourAccount();

  const client = new RelayClient(
    "/api/relay",
    polygon.id,
    walletClient,
    undefined,
    type === "proxy" ? RelayerTxType.PROXY : RelayerTxType.SAFE,
    { chain: polygon },
  );
  const sent =
    type === "deposit"
      ? await client.executeDepositWalletBatch(
          calls.map((c) => ({ target: c.to, value: "0", data: c.data })),
          account,
          // The signature expires after an hour.
          String(Math.floor(Date.now() / 1000) + 3600),
        )
      : await client.execute(calls.map((c) => ({ ...c, value: "0" })));
  const done = await sent.wait();
  if (!done) {
    throw new Error(
      "Polymarket didn't confirm the transaction. Check your account before trying again.",
    );
  }
  return done.transactionHash;
}
