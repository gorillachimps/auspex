import { afterEach, describe, expect, it, vi } from "vitest";
import { polygonRpcUrls } from "./env-client";
import {
  findAccounts,
  rankAccounts,
  type PolymarketAccount,
} from "./polymarketAccounts";
import { deriveCandidates } from "./polymarketDerive";

vi.mock("./polygonClient", () => ({
  polygonReadClient: {
    getCode: async () => {
      throw new Error("Polygon can't be read");
    },
  },
}));
afterEach(() => vi.unstubAllGlobals());

const account = (address: string, totalUsd: number | null) =>
  ({ address, totalUsd }) as unknown as PolymarketAccount;
const order = (accounts: PolymarketAccount[], used: string | null) =>
  rankAccounts(accounts, used).map((a) => a.address);

describe("rankAccounts", () => {
  it("puts the account with the most money first", () => {
    expect(order([account("0xa", 0), account("0xb", 12)], "0xa")).toEqual(["0xb", "0xa"]);
  });
  it("between equals, prefers the one polymarket.com uses", () => {
    expect(order([account("0xa", 0), account("0xb", 0)], "0xB")).toEqual(["0xb", "0xa"]);
  });
  it("ignores the amounts when one of them couldn't be read", () => {
    expect(order([account("0xa", 5), account("0xb", null)], "0xb")).toEqual(["0xb", "0xa"]);
    expect(order([account("0xa", 5), account("0xb", null)], null)).toEqual(["0xa", "0xb"]);
  });
});

describe("findAccounts when Polygon can't be read", () => {
  const eoa = "0x00000000000000000000000000000000000000aa";
  const [{ address, type }] = deriveCandidates(eoa);

  /** What the site's own server answers. */
  function server(status: number, body: unknown) {
    vi.stubGlobal("fetch", async () => ({
      ok: status < 400,
      status,
      json: async () => body,
    }));
  }

  it("takes the server's account, and asks the user when there are several", async () => {
    server(200, { proxy: address, count: 1 });
    expect(await findAccounts(eoa)).toMatchObject({
      status: "found",
      accounts: [{ address, type }],
      certain: true,
    });
    for (const count of [2, undefined]) {
      server(200, { proxy: address, count });
      expect(await findAccounts(eoa)).toMatchObject({ certain: false });
    }
  });

  it("never takes an account that isn't this wallet's", async () => {
    server(200, { proxy: `0x${"12".repeat(20)}`, count: 1 });
    expect(await findAccounts(eoa)).toEqual({ status: "unavailable" });
  });

  it("tells no account from no answer", async () => {
    server(200, { proxy: null });
    expect(await findAccounts(eoa)).toEqual({ status: "none" });
    server(503, {});
    expect(await findAccounts(eoa)).toEqual({ status: "unavailable" });
  });
});

describe("polygonRpcUrls", () => {
  const PUBLIC = polygonRpcUrls(undefined);
  it("tries a configured address first", () => {
    expect(polygonRpcUrls("https://my.node/key")).toEqual(["https://my.node/key", ...PUBLIC]);
  });
  it("skips polygon-rpc.com, which was switched off", () => {
    for (const url of ["https://polygon-rpc.com", " https://polygon-rpc.com/ ", ""]) {
      expect(polygonRpcUrls(url)).toEqual(PUBLIC);
    }
    expect(PUBLIC.length).toBeGreaterThan(1);
  });
});
