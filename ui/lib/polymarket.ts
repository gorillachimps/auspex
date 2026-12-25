import {
  ApiError,
  AssetType,
  Chain,
  ClobClient,
  OrderType,
  Side,
  SignatureTypeV2,
  type ApiKeyCreds,
  type BalanceAllowanceResponse,
  type SignedOrder,
  type TickSize,
} from "@polymarket/clob-client-v2";
import type { WalletClient } from "viem";
import type { ProxyType } from "./polymarketDerive";
import { BUILDER_CODE } from "./builder";
import {
  CLOB_HOST,
  parseBookInfo,
  readBookToSign,
  type MarketVersion,
} from "./marketInfo";
import { marketPriceLimit } from "./orderBook";
import { TICK_SIZES } from "./tick";

/** Map a derived Polymarket account kind to the CLOB signature type its orders
 *  must be signed with. Unknown/missing → POLY_1271 (the deposit-wallet flow),
 *  which is the historical default, so existing links keep working. */
function sigTypeFor(proxyType?: ProxyType): SignatureTypeV2 {
  switch (proxyType) {
    case "proxy":
      return SignatureTypeV2.POLY_PROXY;
    case "safe":
      return SignatureTypeV2.POLY_GNOSIS_SAFE;
    case "deposit":
    default:
      return SignatureTypeV2.POLY_1271;
  }
}

// BUILDER_CODE is imported above from ./builder (shared, dependency-light);
// re-export it so existing importers of `@/lib/polymarket` keep working.
export { BUILDER_CODE };

export { CLOB_HOST };
export type { MarketVersion };
export const POLYMARKET_CHAIN: Chain = Chain.POLYGON;

// Storage prefixes are intentionally frozen at the pre-rebrand value: users
// who saved a deposit wallet or derived L2 creds under the old brand should
// not have to redo onboarding on upgrade. The user-facing event name is
// renamed to the new brand namespace.
const CREDS_STORAGE_PREFIX = "polycrypto.creds.v1.";
const FUNDER_STORAGE_PREFIX = "polycrypto.funder.v1.";
const FUNDER_CHANGE_EVENT = "auspex:funder-changed";

/** ClobClient cannot be constructed in a Server Component / SSR pass — guard it. */
function ensureClient() {
  if (typeof window === "undefined") {
    throw new Error("ClobClient is browser-only");
  }
}

export type ClobSetup = {
  walletClient: WalletClient;
  signerAddress: `0x${string}`;
  funderAddress: `0x${string}`;
  creds: ApiKeyCreds;
};

/** Build a ClobClient configured for V2 + builder code, signing orders with the
 *  signature type that matches the user's account kind (`proxyType`): Safe →
 *  POLY_GNOSIS_SAFE, Magic proxy → POLY_PROXY, Deposit Wallet → POLY_1271.
 *  Defaults to POLY_1271 when the kind is unknown. */
export function buildClobClient({
  walletClient,
  funderAddress,
  creds,
  proxyType,
}: Pick<ClobSetup, "walletClient" | "funderAddress" | "creds"> & {
  proxyType?: ProxyType;
}): ClobClient {
  ensureClient();
  // Defence in depth: the funder must be the smart-contract account proxy, NOT
  // the signing EOA — for every account type the maker is the proxy and the
  // signer is the EOA. A signer==funder pair posts orders the API rejects with
  // "the order signer address has to be the address of the API KEY".
  const signerAddress = walletClient.account?.address;
  if (
    signerAddress &&
    signerAddress.toLowerCase() === funderAddress.toLowerCase()
  ) {
    throw new Error(
      "Funder must be the Polymarket account proxy, not the signing EOA — refusing to construct a ClobClient that would post broken orders.",
    );
  }
  return new ClobClient({
    host: CLOB_HOST,
    chain: POLYMARKET_CHAIN,
    signer: walletClient,
    creds,
    signatureType: sigTypeFor(proxyType),
    funderAddress,
    builderConfig: { builderCode: BUILDER_CODE },
    throwOnError: true,
  });
}

/** Caches creds per (signer, funder) so we only force the user to sign the
 *  L1 derivation message once per session. */
function credsKey(signer: string, funder: string) {
  return `${CREDS_STORAGE_PREFIX}${signer.toLowerCase()}.${funder.toLowerCase()}`;
}

export function readCachedCreds(
  signer: string,
  funder: string,
): ApiKeyCreds | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(credsKey(signer, funder));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      typeof parsed.key === "string" &&
      typeof parsed.secret === "string" &&
      typeof parsed.passphrase === "string"
    ) {
      return parsed as ApiKeyCreds;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeCachedCreds(
  signer: string,
  funder: string,
  creds: ApiKeyCreds,
) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      credsKey(signer, funder),
      JSON.stringify(creds),
    );
  } catch {
    // sessionStorage might be blocked (privacy mode); fail open
  }
}

// Sign-ins that wait for the wallet. Coming back to an account while its prompt
// is still open uses that prompt. A wallet that was connected again gets a new
// one, because it may never answer the old one.
const inFlightDerivations = new Map<
  string,
  { walletClient: WalletClient; creds: Promise<ApiKeyCreds> }
>();

/** First-time auth: derive (or re-use) the L2 API key bound to the funder. */
export async function ensureCreds(
  walletClient: WalletClient,
  signerAddress: `0x${string}`,
  funderAddress: `0x${string}`,
  proxyType?: ProxyType,
): Promise<ApiKeyCreds> {
  const cached = readCachedCreds(signerAddress, funderAddress);
  if (cached) return cached;

  const key = `${signerAddress.toLowerCase()}.${funderAddress.toLowerCase()}`;
  const existing = inFlightDerivations.get(key);
  if (existing?.walletClient === walletClient) return existing.creds;

  const promise = (async () => {
    // Without throwOnError, a refused request comes back with an empty key,
    // which is how an account without one is told apart below.
    const bootstrap = new ClobClient({
      host: CLOB_HOST,
      chain: POLYMARKET_CHAIN,
      signer: walletClient,
      signatureType: sigTypeFor(proxyType),
      funderAddress,
    });
    try {
      // Each request needs its own signature. Anyone who has traded on
      // polymarket.com has a key already, so asking for that one first keeps it
      // to a single prompt. The SDK's createOrDeriveApiKey does it the other
      // way round, which costs all of them two.
      let creds = await bootstrap.deriveApiKey();
      if (!creds?.key) creds = await bootstrap.createApiKey();
      if (!creds?.key || !creds?.secret || !creds?.passphrase) {
        throw new Error(
          "Polymarket didn't accept the sign-in. Check your connection and your computer's clock, then try again.",
        );
      }
      writeCachedCreds(signerAddress, funderAddress, creds);
      return creds;
    } finally {
      if (inFlightDerivations.get(key)?.walletClient === walletClient) {
        inFlightDerivations.delete(key);
      }
    }
  })();
  inFlightDerivations.set(key, { walletClient, creds: promise });
  return promise;
}

/** Persist the user's deposit-wallet address per-EOA. The address comes from
 *  polymarket.com → settings → Builder Codes → Address (or the proxy created
 *  during MetaMask onboarding). */
export function readFunderAddress(signerAddress: string): `0x${string}` | null {
  if (typeof window === "undefined") return null;
  try {
    const v = window.localStorage.getItem(
      `${FUNDER_STORAGE_PREFIX}${signerAddress.toLowerCase()}`,
    );
    if (!v) return null;
    if (/^0x[0-9a-fA-F]{40}$/.test(v)) return v as `0x${string}`;
    return null;
  } catch {
    return null;
  }
}

export function writeFunderAddress(
  signerAddress: string,
  funder: `0x${string}`,
) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${FUNDER_STORAGE_PREFIX}${signerAddress.toLowerCase()}`,
      funder,
    );
    // Broadcast so every useClobSession instance picks up the new funder
    // immediately, without waiting for a page reload or wallet change.
    window.dispatchEvent(
      new CustomEvent(FUNDER_CHANGE_EVENT, {
        detail: { signer: signerAddress.toLowerCase(), funder },
      }),
    );
  } catch {
    // ignore
  }
}

export const FUNDER_CHANGED_EVENT = FUNDER_CHANGE_EVENT;

/** The outcome shares a balance query is about. */
export type ShareToken = { tokenId: string; version: MarketVersion };

/** Shares of v2 markets are a separate asset type. The SDK's enum doesn't list
 *  it, but its request passes the value through unchanged. */
function balanceQuery(token?: ShareToken) {
  if (!token) return { asset_type: AssetType.COLLATERAL };
  return {
    asset_type:
      token.version === "v2"
        ? ("CONDITIONAL-V2" as AssetType)
        : AssetType.CONDITIONAL,
    token_id: token.tokenId,
  };
}

/** pUSD balance of the linked account, or its balance of `token` when given.
 *  Amounts are in millionths for both. */
export async function getBalanceAllowance(
  client: ClobClient,
  token?: ShareToken,
): Promise<BalanceAllowanceResponse> {
  return client.getBalanceAllowance(balanceQuery(token));
}

/** Ask Polymarket to re-read a balance and its approvals from the chain. This
 *  only refreshes Polymarket's cached copy: it signs nothing and grants no
 *  approval. Call it after a deposit or a new approval. */
export async function refreshBalanceAllowance(
  client: ClobClient,
  token?: ShareToken,
): Promise<void> {
  await client.updateBalanceAllowance(balanceQuery(token));
}

/** An order names its outcome as `positionID` on v2 markets, which makes the
 *  SDK sign for the new exchange, and as `tokenID` on older ones. */
function orderAsset(tokenID: string, version: MarketVersion) {
  return version === "v2" ? { positionID: tokenID } : { tokenID };
}

/** What became of an order, as far as Polymarket's reply says. */
export type OrderReply = {
  /**
   * - "traded": it was filled, at least in part. The rest of a limit order waits
   *   in the order book, the rest of a market order is dropped.
   * - "waiting": a limit order that nobody has accepted yet.
   * - "held": the market delays orders. This one trades when the delay is over.
   * - "nothing": a market order that found nobody on the other side.
   */
  outcome: "traded" | "waiting" | "held" | "nothing";
  /** Shares traded, and the dollars for them before the fee. Null when the reply
   *  doesn't say. */
  shares: number | null;
  usd: number | null;
};

/** Sending an order failed in a way that leaves open whether Polymarket got it.
 *  A second try could trade twice. */
export class OrderUnconfirmed extends Error {
  constructor() {
    super(
      "Polymarket didn't confirm your order. It may have gone through, so check your portfolio and open orders before you try again.",
    );
  }
}

function amountOf(v: unknown): number | null {
  // An empty amount means that the reply doesn't say, not zero.
  const n =
    typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function readOrderReply(
  reply: unknown,
  order: {
    type: OrderType.GTC | OrderType.FAK;
    side: Side;
    /** What the order gives away: dollars in a buy, shares in a sell. */
    offers: number;
  },
): OrderReply {
  const r = (reply ?? {}) as Record<string, unknown>;
  const status = String(r.status ?? "").toLowerCase();
  if (status === "delayed") return { outcome: "held", shares: null, usd: null };

  let gave = amountOf(r.makingAmount);
  let got = amountOf(r.takingAmount);
  // No order gives more than it offers, so a larger amount is in millionths.
  const most = order.offers * 1.01 + 0.01;
  if (gave != null && got != null && gave > most) {
    gave /= 1e6;
    got /= 1e6;
  }
  const filled = gave != null && got != null && gave > 0 && got > 0;
  if (!filled && status !== "matched") {
    if (order.type === OrderType.GTC) {
      return { outcome: "waiting", shares: null, usd: null };
    }
    if (gave === 0) return { outcome: "nothing", shares: 0, usd: 0 };
  }
  if (!filled || gave! > most) {
    return { outcome: "traded", shares: null, usd: null };
  }
  return order.side === Side.BUY
    ? { outcome: "traded", shares: got, usd: gave }
    : { outcome: "traded", shares: gave, usd: got };
}

/** Errors that come with a 5xx status although the order was turned down.
 *  https://docs.polymarket.com/resources/error-codes */
const TURNED_DOWN =
  /order timed out|no matching orders|filled or killed|rounding issues|discrepancy|trading is currently|post.only mode/i;

function mayHaveArrived(e: unknown): boolean {
  // Everything that goes wrong before the order is sent is another error.
  if (!(e instanceof ApiError)) return false;
  if (/could not process order/i.test(e.message)) return true;
  if (TURNED_DOWN.test(e.message)) return false;
  const status = e.status ?? Number(/status code (\d{3})/.exec(e.message)?.[1]);
  return !(status < 500); // no status at all: the connection broke
}

/** How long to wait for Polymarket's answer to an order. */
const REPLY_WAIT_MS = 30_000;

async function send(
  client: ClobClient,
  sign: () => Promise<SignedOrder>,
  type: OrderType.GTC | OrderType.FAK,
) {
  for (let attempt = 1; ; attempt++) {
    const order = await sign();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const reply = await Promise.race([
        client.postOrder(order, type),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new OrderUnconfirmed()),
            REPLY_WAIT_MS,
          );
        }),
      ]);
      if (reply?.success === false || (reply?.errorMsg && !reply.orderID)) {
        throw new Error(reply.errorMsg || "Polymarket refused the order.");
      }
      return reply;
    } catch (e) {
      // Polymarket has moved to a new order format. The client has noted that,
      // so signing once more gives the right one.
      const outdated =
        e instanceof ApiError && /order_version_mismatch/.test(e.message);
      if (outdated && attempt === 1) continue;
      throw mayHaveArrived(e) ? new OrderUnconfirmed() : e;
    } finally {
      clearTimeout(timer);
    }
  }
}

type OrderInput = {
  client: ClobClient;
  tokenID: string;
  side: Side;
  /** Contract version and price step from the market's order book. Leave them
   *  out when that hasn't just been read: it is then read before signing. */
  version?: MarketVersion | null;
  tick?: number | null;
  /** Leave out when unknown: the SDK then asks Polymarket. */
  negRisk?: boolean;
};

/** The SDK remembers the first price step it sees and rounds to it, although a
 *  market's step gets finer when its price nears 0 or 1. So it is always given
 *  the current one. */
async function marketToSign(
  tokenID: string,
  version?: MarketVersion | null,
  tick?: number | null,
): Promise<{ version: MarketVersion; tickSize: TickSize }> {
  const info =
    version && tick ? null : parseBookInfo(await readBookToSign(tokenID));
  const step = tick ?? info?.tickSize;
  const tickSize = TICK_SIZES.find((t) => Number(t) === step);
  if (!tickSize) {
    throw new Error(
      "Auspex doesn't know this market's price steps yet, so nothing was signed. You can trade it on Polymarket.",
    );
  }
  return { version: version ?? info!.version, tickSize };
}

export async function placeLimitOrder({
  client,
  tokenID,
  version,
  price,
  size,
  side,
  tick,
  negRisk,
}: OrderInput & { price: number; size: number }): Promise<OrderReply> {
  const market = await marketToSign(tokenID, version, tick);
  // The SDK would round such a price without saying so.
  const steps = price / Number(market.tickSize);
  if (Math.abs(steps - Math.round(steps)) > 1e-6) {
    throw new Error(
      `Prices in this market move in steps of $${market.tickSize}. Nothing was signed. Change your price and try again.`,
    );
  }
  const type = OrderType.GTC;
  const reply = await send(
    client,
    () =>
      client.createOrder(
        {
          ...orderAsset(tokenID, market.version),
          price,
          size,
          side,
          builderCode: BUILDER_CODE,
        },
        { tickSize: market.tickSize, negRisk },
      ),
    type,
  );
  return readOrderReply(reply, {
    type,
    side,
    offers: side === Side.BUY ? size * price : size,
  });
}

/** Submit a Fill-and-Kill market order: take what the book offers for `amount`
 *  up to a price limit, and drop the rest. */
export async function placeMarketOrder({
  client,
  tokenID,
  version,
  amount,
  side,
  tick,
  negRisk,
  worstPrice,
  balanceUsd,
}: OrderInput & {
  /** BUY: USD amount to spend. SELL: shares to sell. */
  amount: number;
  /** The last price the order needs, by the book the user saw. It may trade a
   *  little beyond that: see marketPriceLimit. */
  worstPrice: number;
  /** BUY only: the account's pUSD. When the amount plus Polymarket's fee would
   *  exceed it, the SDK lowers the amount so the order isn't refused. */
  balanceUsd?: number;
}): Promise<OrderReply> {
  const market = await marketToSign(tokenID, version, tick);
  const limit = marketPriceLimit(
    side === Side.BUY ? "buy" : "sell",
    worstPrice,
    Number(market.tickSize),
  );
  const type = OrderType.FAK;
  const reply = await send(
    client,
    () =>
      client.createMarketOrder(
        {
          ...orderAsset(tokenID, market.version),
          amount,
          side,
          price: limit,
          orderType: type,
          builderCode: BUILDER_CODE,
          ...(side === Side.BUY && balanceUsd != null
            ? { userUSDCBalance: balanceUsd }
            : {}),
        },
        { tickSize: market.tickSize, negRisk },
      ),
    type,
  );
  return readOrderReply(reply, { type, side, offers: amount });
}

export { Side, OrderType };
