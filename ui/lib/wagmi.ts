import { arbitrum, base, mainnet, optimism, polygon } from "viem/chains";
import { fallback, http } from "wagmi";
import { createConfig } from "@privy-io/wagmi";
import { POLYGON_RPC_URLS } from "./env-client";

// Polygon stays the trading chain. The other four are here so the user's wallet
// can switch to them when sending a deposit from there. They use viem's public
// default addresses, except that Ethereum's often refuses requests, so another
// one is tried first.
export const wagmiConfig = createConfig({
  chains: [polygon, mainnet, optimism, arbitrum, base],
  transports: {
    [polygon.id]: fallback(POLYGON_RPC_URLS.map((url) => http(url))),
    [mainnet.id]: fallback([
      http("https://ethereum-rpc.publicnode.com"),
      http(),
    ]),
    [optimism.id]: http(),
    [arbitrum.id]: http(),
    [base.id]: http(),
  },
});
