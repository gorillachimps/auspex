import { ApiError } from "@polymarket/clob-client-v2";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createWalletClient,
  domainSeparator,
  http,
  parseAbiParameters,
  recoverTypedDataAddress,
  type Address,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { polygon } from "viem/chains";
import { EXCHANGE, EXCHANGE_V3, NEG_RISK_EXCHANGE } from "./contracts";
import {
  BUILDER_CODE,
  buildClobClient,
  OrderType,
  OrderUnconfirmed,
  placeLimitOrder,
  placeMarketOrder,
  readOrderReply,
  Side,
  type MarketVersion,
} from "./polymarket";
import type { ProxyType } from "./polymarketDerive";

type SignedOrder = {
  salt: string;
  maker: Address;
  signer: Address;
  tokenId: string;
  makerAmount: string;
  takerAmount: string;
  side: "BUY" | "SELL";
  signatureType: number;
  timestamp: string;
  metadata: Hex;
  builder: Hex;
  signature: string;
};

describe("readOrderReply", () => {
  const buy10 = { type: OrderType.FAK, side: Side.BUY, offers: 10 } as const;
  const sell20 = { type: OrderType.FAK, side: Side.SELL, offers: 20 } as const;
  const limit = { type: OrderType.GTC, side: Side.BUY, offers: 10 } as const;
  const reply = (status: string, makingAmount: unknown, takingAmount: unknown) => ({
    success: true,
    orderID: "0x1",
    status,
    makingAmount,
    takingAmount,
  });

  it("reads what was traded, in dollars and shares or in millionths", () => {
    const bought = { outcome: "traded", shares: 23.25, usd: 10 };
    expect(readOrderReply(reply("matched", "10", "23.25"), buy10)).toEqual(bought);
    expect(
      readOrderReply(reply("matched", "10000000", "23250000"), buy10),
    ).toEqual(bought);
    expect(readOrderReply(reply("matched", "15", "6.45"), sell20)).toEqual({
      outcome: "traded",
      shares: 15,
      usd: 6.45,
    });
  });

  it("tells a waiting limit order from one that was filled in part", () => {
    expect(readOrderReply(reply("live", "", ""), limit).outcome).toBe("waiting");
    expect(readOrderReply(reply("live", "0", "0"), limit).outcome).toBe("waiting");
    expect(readOrderReply(reply("live", "4", "10"), limit)).toEqual({
      outcome: "traded",
      shares: 10,
      usd: 4,
    });
  });

  it("knows orders that the market holds for a moment", () => {
    expect(readOrderReply(reply("delayed", "0", "0"), buy10).outcome).toBe("held");
    expect(readOrderReply(reply("delayed", "", ""), limit).outcome).toBe("held");
  });

  it("says that nothing was filled only when Polymarket says zero", () => {
    expect(readOrderReply(reply("", "0", "0"), buy10).outcome).toBe("nothing");
    expect(readOrderReply(reply("", "0.000000", "0"), sell20).outcome).toBe("nothing");
    // Without amounts it isn't known. An empty text isn't a zero either.
    for (const amount of ["", " ", undefined, null, "abc"]) {
      expect(readOrderReply(reply("matched", amount, amount), buy10)).toEqual({
        outcome: "traded",
        shares: null,
        usd: null,
      });
    }
    expect(readOrderReply(null, buy10).shares).toBeNull();
  });
});

// Signs real orders with a key made up for the test. Nothing is sent: postOrder
// is replaced, and so are the SDK's requests for market details.
const owner = privateKeyToAccount(generatePrivateKey());
const walletClient = createWalletClient({
  account: owner,
  chain: polygon,
  transport: http("http://127.0.0.1:9"),
});
const ACCOUNT = "0x1111111111111111111111111111111111111111";
const TOKEN = "123456789";
const posted: Array<{ order: SignedOrder; type: string }> = [];
/** What Polymarket answers to an order. */
let answer: () => unknown;
/** The price step Polymarket reports. */
let step: number;

function client(proxyType: ProxyType) {
  const c = buildClobClient({
    walletClient,
    funderAddress: ACCOUNT,
    creds: { key: "k", secret: "s", passphrase: "p" },
    proxyType,
  });
  Object.assign(c, {
    get: async () => ({ minimum_tick_size: step }), // the SDK remembers it
    getNegRisk: async () => false,
    resolveVersion: async () => 2,
    _ensureMarketInfoCached: async () => {},
    ensureBuilderFeeRateCached: async () => {},
    postOrder: async (order: SignedOrder, type: string) => {
      posted.push({ order, type });
      return answer();
    },
  });
  return c;
}

beforeEach(() => {
  posted.length = 0;
  step = 0.01;
  answer = () => ({ success: true, orderID: "0x1", status: "matched" });
  vi.stubGlobal("window", {});
});
afterEach(() => vi.unstubAllGlobals());

describe("orders are signed for the exchange their market uses", () => {
  /** Who signed the order, if it was signed for this exchange. */
  function signerFor(order: SignedOrder, version: string, exchange: Address) {
    return recoverTypedDataAddress({
      domain: {
        name: "Polymarket CTF Exchange",
        version,
        chainId: 137,
        verifyingContract: exchange,
      },
      types: {
        Order: [
          ...parseAbiParameters(
            "uint256 salt, address maker, address signer, uint256 tokenId, uint256 makerAmount, uint256 takerAmount, uint8 side, uint8 signatureType, uint256 timestamp, bytes32 metadata, bytes32 builder",
          ),
        ],
      },
      primaryType: "Order",
      message: {
        ...order,
        salt: BigInt(order.salt),
        tokenId: BigInt(order.tokenId),
        makerAmount: BigInt(order.makerAmount),
        takerAmount: BigInt(order.takerAmount),
        timestamp: BigInt(order.timestamp),
        side: order.side === "BUY" ? 0 : 1,
      },
      signature: order.signature as Hex,
    });
  }

  it.each<[string, MarketVersion, boolean, string, Address]>([
    ["v2", "v2", false, "3", EXCHANGE_V3],
    ["v2 with negative risk", "v2", true, "3", EXCHANGE_V3],
    ["older", "v1", false, "2", EXCHANGE],
    ["older with negative risk", "v1", true, "2", NEG_RISK_EXCHANGE],
  ])("limit order on a %s market", async (_, version, negRisk, domain, exchange) => {
    await placeLimitOrder({
      client: client("safe"),
      tokenID: TOKEN,
      version,
      tick: 0.01,
      price: 0.42,
      size: 25,
      side: Side.BUY,
      negRisk,
    });
    const [{ order, type }] = posted;
    expect(type).toBe("GTC");
    expect(await signerFor(order, domain, exchange)).toBe(owner.address);
    expect(order).toMatchObject({
      maker: ACCOUNT,
      signer: owner.address,
      tokenId: TOKEN,
      makerAmount: "10500000", // 25 × $0.42
      takerAmount: "25000000",
      signatureType: 2,
      builder: BUILDER_CODE,
    });
  });

  it("market order on a v2 market, for the shares held", async () => {
    await placeMarketOrder({
      client: client("proxy"),
      tokenID: TOKEN,
      version: "v2",
      tick: 0.01,
      amount: 12.34,
      worstPrice: 0.3,
      side: Side.SELL,
    });
    const [{ order, type }] = posted;
    expect(type).toBe("FAK");
    expect(await signerFor(order, "3", EXCHANGE_V3)).toBe(owner.address);
    expect(order).toMatchObject({
      side: "SELL",
      makerAmount: "12340000",
      signatureType: 1,
      builder: BUILDER_CODE,
    });
  });

  it("deposit wallets wrap the signature with the new exchange's domain", async () => {
    await placeLimitOrder({
      client: client("deposit"),
      tokenID: TOKEN,
      version: "v2",
      tick: 0.01,
      price: 0.5,
      size: 10,
      side: Side.BUY,
      negRisk: false,
    });
    const [{ order }] = posted;
    expect(order).toMatchObject({ maker: ACCOUNT, signer: ACCOUNT, signatureType: 3 });
    const separator = domainSeparator({
      domain: {
        name: "Polymarket CTF Exchange",
        version: "3",
        chainId: 137,
        verifyingContract: EXCHANGE_V3,
      },
    });
    expect(order.signature).toContain(separator.slice(2));
  });
});

describe("the price that is signed", () => {
  const limitOrder = {
    tokenID: TOKEN,
    version: "v2",
    size: 100,
    side: Side.BUY,
    negRisk: false,
  } as const;

  it("is the one asked for, also after the market's step got finer", async () => {
    const c = client("safe");
    await placeLimitOrder({ ...limitOrder, client: c, tick: 0.01, price: 0.02 });
    step = 0.001;
    await placeLimitOrder({ ...limitOrder, client: c, tick: 0.001, price: 0.025 });
    expect(posted.map((p) => p.order.makerAmount)).toEqual(["2000000", "2500000"]);
  });

  it("is refused when it isn't on the market's step, instead of rounded", async () => {
    await expect(
      placeLimitOrder({
        ...limitOrder,
        client: client("safe"),
        tick: 0.01,
        price: 0.025,
      }),
    ).rejects.toThrow(/steps of \$0\.01\. Nothing was signed/);
    expect(posted).toEqual([]);
  });

  it("comes from a fresh read when the caller doesn't know the step", async () => {
    vi.stubGlobal("fetch", async () => ({
      ok: true,
      status: 200,
      json: async () => ({ version: "v2", tick_size: "0.001" }),
    }));
    step = 0.001;
    const { version: _, ...unknown } = limitOrder;
    await placeLimitOrder({ ...unknown, client: client("safe"), price: 0.025 });
    expect(posted[0].order.makerAmount).toBe("2500000");
  });

  it("signs nothing when the market can't be read", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: false, status: 500 }));
    const { version: _, ...unknown } = limitOrder;
    await expect(
      placeLimitOrder({ ...unknown, client: client("safe"), price: 0.5 }),
    ).rejects.toThrow(/nothing was signed/);
    expect(posted).toEqual([]);
  });

  it("limits a market order to 5% beyond the price the user saw", async () => {
    const order = { tokenID: TOKEN, version: "v2", tick: 0.01 } as const;
    await placeMarketOrder({
      ...order,
      client: client("safe"),
      side: Side.BUY,
      amount: 21,
      worstPrice: 0.4,
    });
    await placeMarketOrder({
      ...order,
      client: client("safe"),
      side: Side.SELL,
      amount: 100,
      worstPrice: 0.4,
    });
    const [buy, sell] = posted.map((p) => p.order);
    // $21 for at least 50 shares, so at most $0.42 each.
    expect(buy).toMatchObject({ makerAmount: "21000000", takerAmount: "50000000" });
    // 100 shares for at least $38, so at least $0.38 each.
    expect(sell).toMatchObject({ makerAmount: "100000000", takerAmount: "38000000" });
  });
});

describe("when Polymarket refuses or doesn't answer", () => {
  const place = () =>
    placeMarketOrder({
      client: client("safe"),
      tokenID: TOKEN,
      version: "v2",
      tick: 0.01,
      amount: 10,
      worstPrice: 0.4,
      side: Side.BUY,
      negRisk: false,
    });
  const failing = (e: unknown) => () => {
    throw e;
  };

  it.each([
    ["the connection breaks", new ApiError("Network Error")],
    ["the server fails", new ApiError("Request failed with status code 502", 502)],
    ["the state is unclear", new ApiError("could not process order", 500)],
  ])("%s: the order may have gone through", async (_, e) => {
    answer = failing(e);
    await expect(place()).rejects.toBeInstanceOf(OrderUnconfirmed);
    expect(posted).toHaveLength(1); // never sent twice
  });

  it.each([
    ["not enough balance / allowance", 400],
    ["no orders found to match with FAK order", 400],
    ["order timed out", 500],
    ["Too Many Requests", 429],
    ["Trading is currently disabled. Check polymarket.com for updates", 503],
    ["Trading is currently cancel-only. New orders are not accepted, but cancels are allowed.", 503],
    ["post-only mode: only post-only orders and cancels are allowed", 503],
  ])("%s: the reason is passed on", async (message, status) => {
    answer = failing(new ApiError(message, status));
    await expect(place()).rejects.toThrow(message);
    expect(posted).toHaveLength(1);
  });

  it("a refusal without an error status counts as one", async () => {
    answer = () => ({ success: false, errorMsg: "order is invalid" });
    await expect(place()).rejects.toThrow("order is invalid");
  });

  it("signs once more when Polymarket has moved to a new order format", async () => {
    let first = true;
    answer = () => {
      if (first) {
        first = false;
        throw new ApiError("order_version_mismatch", 400);
      }
      return { success: true, orderID: "0x1", status: "matched" };
    };
    expect((await place()).outcome).toBe("traded");
    expect(posted).toHaveLength(2);
    answer = failing(new ApiError("order_version_mismatch", 400));
    await expect(place()).rejects.toThrow("order_version_mismatch");
    expect(posted).toHaveLength(4);
  });

  it("stops waiting for an answer after half a minute", async () => {
    vi.useFakeTimers();
    try {
      answer = () => new Promise(() => {});
      const placed = expect(place()).rejects.toBeInstanceOf(OrderUnconfirmed);
      await vi.waitFor(() => expect(posted).toHaveLength(1));
      await vi.advanceTimersByTimeAsync(31_000);
      await placed;
    } finally {
      vi.useRealTimers();
    }
  });

  it("a signature declined in the wallet isn't mistaken for a lost answer", async () => {
    const c = client("safe");
    Object.assign(c, {
      createMarketOrder: failing(new Error("User rejected the request.")),
    });
    await expect(
      placeMarketOrder({
        client: c,
        tokenID: TOKEN,
        version: "v2",
        tick: 0.01,
        amount: 10,
        worstPrice: 0.4,
        side: Side.BUY,
      }),
    ).rejects.toThrow("User rejected the request.");
    expect(posted).toEqual([]);
  });
});
