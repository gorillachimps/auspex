// Polymarket's contracts on Polygon.
// https://docs.polymarket.com/resources/contracts

import type { Address } from "viem";

/** Pays for orders. */
export const PUSD: Address = "0xC011a7E12a19f7B1f670d46F03B03f3342E82DFB";
/** Paid for orders before pUSD. */
export const USDC_E: Address = "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174";

// Markets created since 2026-12-01 ("v2").
/** Holds the shares. */
export const POSITION_MANAGER: Address =
  "0x006F54F7f9A22e0000CC2AB60031000000ae9fEF";
/** Matches orders. */
export const EXCHANGE_V3: Address =
  "0xe3333700cA9d93003F00f0F71f8515005F6c00Aa";
/** Pays out settled shares. */
export const ROUTER: Address = "0x12121212006e4CD160D18e3f00711DA5c3372600";

// Older markets ("v1"). Negative-risk markets, where one of several outcomes
// wins, have their own exchange and payout contract.
/** Holds the shares. */
export const CONDITIONAL_TOKENS: Address =
  "0x4D97DCd97eC945f40cF65F87097ACe5EA0476045";
/** Matches orders. */
export const EXCHANGE: Address = "0xE111180000d2663C0091e4f400237545B87B996B";
export const NEG_RISK_EXCHANGE: Address =
  "0xe2222d279d744050d28e00520010520000310F59";
/** Orders on negative-risk markets need its approval too. */
export const NEG_RISK_ADAPTER: Address =
  "0xd91E80cF2E7be2e162c6513ceD06f1dD0dA35296";
/** Pays out settled shares. */
export const CTF_ADAPTER: Address =
  "0xAdA100Db00Ca00073811820692005400218FcE1f";
export const NEG_RISK_CTF_ADAPTER: Address =
  "0xadA2005600Dec949baf300f4C6120000bDB6eAab";
