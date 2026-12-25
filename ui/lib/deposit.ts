// Adds money to a Polymarket account through Polymarket's own deposit service.
// It gives every account one address per kind of network. What is sent there
// arrives in the account as pUSD, the token orders are paid with.
// https://docs.polymarket.com/trading/bridge/deposit

const BASE = "https://bridge.polymarket.com";

/** Networks of the same kind share one deposit address. */
export type AddressKind = "evm" | "svm" | "btc" | "tron";
export type DepositAddresses = Partial<Record<AddressKind, string>>;

export type DepositNetwork = {
  chainId: string;
  name: string;
  kind: AddressKind;
  /** Polymarket doesn't process deposits worth less than this. */
  minUsd: number;
  /** Tokens it accepts, the ones people hold most first. */
  tokens: string[];
  /** USDC on this network, when Polymarket accepts it and wallets can send it
   *  from this page. */
  usdc: `0x${string}` | null;
};

/** Networks offered here, in this order. The service supports more. */
const NETWORKS: Array<{
  chainId: string;
  name: string;
  kind: AddressKind;
  usdc?: `0x${string}`;
}> = [
  {
    chainId: "8453",
    name: "Base",
    kind: "evm",
    usdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  },
  {
    chainId: "42161",
    name: "Arbitrum",
    kind: "evm",
    usdc: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
  },
  {
    chainId: "10",
    name: "Optimism",
    kind: "evm",
    usdc: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85",
  },
  {
    chainId: "137",
    name: "Polygon",
    kind: "evm",
    usdc: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
  },
  {
    chainId: "1",
    name: "Ethereum",
    kind: "evm",
    usdc: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
  },
  { chainId: "56", name: "BNB Chain", kind: "evm" },
  { chainId: "1151111081099710", name: "Solana", kind: "svm" },
  { chainId: "8253038", name: "Bitcoin", kind: "btc" },
  { chainId: "728126428", name: "Tron", kind: "tron" },
];

const COMMON_TOKENS = ["USDC", "USDT", "ETH", "BTC", "SOL", "BNB", "TRX"];

type Asset = {
  chainId?: unknown;
  token?: { symbol?: unknown; address?: unknown } | null;
  minCheckoutUsd?: unknown;
};

/** The networks above, with what Polymarket accepts on each right now. A
 *  network it doesn't list is left out. */
export function networksFrom(assets: Asset[]): DepositNetwork[] {
  const out: DepositNetwork[] = [];
  for (const network of NETWORKS) {
    const own = assets.filter((a) => String(a.chainId) === network.chainId);
    const symbols = [
      ...new Set(own.map((a) => String(a.token?.symbol ?? "")).filter(Boolean)),
    ];
    if (symbols.length === 0) continue;
    const rank = (s: string) => {
      const i = COMMON_TOKENS.indexOf(s);
      return i < 0 ? COMMON_TOKENS.length : i;
    };
    const minimums = own
      .map((a) => Number(a.minCheckoutUsd))
      .filter((n) => Number.isFinite(n) && n >= 0);
    const usdcListed = own.some(
      (a) =>
        String(a.token?.address ?? "").toLowerCase() ===
        network.usdc?.toLowerCase(),
    );
    out.push({
      chainId: network.chainId,
      name: network.name,
      kind: network.kind,
      minUsd: minimums.length > 0 ? Math.max(...minimums) : 0,
      tokens: symbols.sort((a, b) => rank(a) - rank(b)),
      usdc: network.usdc && usdcListed ? network.usdc : null,
    });
  }
  return out;
}

const FORMATS: Record<AddressKind, RegExp> = {
  evm: /^0x[0-9a-fA-F]{40}$/,
  svm: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/,
  btc: /^(bc1[a-z0-9]{25,87}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/,
  tron: /^T[1-9A-HJ-NP-Za-km-z]{33}$/,
};

/** Keeps only addresses that look right for their network. Money sent to a
 *  malformed address would be lost, so a bad one is not shown at all. */
export function readAddresses(reply: unknown): DepositAddresses {
  const given = (reply as { address?: Record<string, unknown> } | null)
    ?.address;
  const out: DepositAddresses = {};
  for (const kind of Object.keys(FORMATS) as AddressKind[]) {
    const value = given?.[kind];
    if (typeof value === "string" && FORMATS[kind].test(value)) {
      out[kind] = value;
    }
  }
  return out;
}

let networks: Promise<DepositNetwork[]> | null = null;

export function fetchNetworks(): Promise<DepositNetwork[]> {
  networks ??= (async () => {
    const r = await fetch(`${BASE}/supported-assets`);
    if (!r.ok) throw new Error(`supported assets: HTTP ${r.status}`);
    const j = (await r.json()) as { supportedAssets?: unknown };
    const found = Array.isArray(j.supportedAssets)
      ? networksFrom(j.supportedAssets as Asset[])
      : [];
    if (found.length === 0) throw new Error("supported assets: empty reply");
    return found;
  })();
  networks.catch(() => {
    networks = null;
  });
  return networks;
}

/**
 * The deposit addresses of a Polymarket account. The service hands out
 * addresses for any address it is given, so callers must have confirmed that
 * the account exists.
 */
export async function fetchDepositAddresses(
  account: string,
  builderCode?: string,
): Promise<DepositAddresses> {
  const r = await fetch(`${BASE}/deposit`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(builderCode ? { "x-builder-code": builderCode } : {}),
    },
    body: JSON.stringify({ address: account }),
  });
  if (!r.ok) throw new Error(`deposit addresses: HTTP ${r.status}`);
  const addresses = readAddresses(await r.json());
  if (Object.keys(addresses).length === 0) {
    throw new Error("deposit addresses: unexpected reply");
  }
  return addresses;
}

export type Deposit = {
  status: "waiting" | "completed" | "failed";
  chainId: string;
  token: string;
  /** Amount sent, in the token's smallest unit. */
  amount: string;
  /** Transaction that credited the account, once it has. */
  txHash: string | null;
  /** Null until the transfer is being processed. */
  createdAt: number | null;
};

/** Transfers Polymarket has seen at a deposit address, newest first. */
export async function fetchDeposits(address: string): Promise<Deposit[]> {
  const r = await fetch(
    `${BASE}/status/${encodeURIComponent(address)}?limit=20`,
    { cache: "no-store" },
  );
  if (!r.ok) throw new Error(`deposit status: HTTP ${r.status}`);
  const j = (await r.json()) as { transactions?: unknown };
  if (!Array.isArray(j.transactions)) {
    throw new Error("deposit status: unexpected reply");
  }
  return (j.transactions as Array<Record<string, unknown>>).map((t) => ({
    status:
      t.status === "COMPLETED"
        ? "completed"
        : t.status === "FAILED"
          ? "failed"
          : "waiting",
    chainId: String(t.fromChainId ?? ""),
    token: String(t.fromTokenAddress ?? ""),
    amount: String(t.fromAmountBaseUnit ?? ""),
    txHash: typeof t.txHash === "string" ? t.txHash : null,
    createdAt: typeof t.createdTimeMs === "number" ? t.createdTimeMs : null,
  }));
}

/** Identifies a transfer between two polls. */
export function depositKey(d: Deposit): string {
  return `${d.chainId}:${d.token}:${d.amount}:${d.createdAt ?? ""}`;
}
