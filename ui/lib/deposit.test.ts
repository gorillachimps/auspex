import { describe, expect, it } from "vitest";
import { networksFrom, readAddresses } from "./deposit";

const BASE_USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const asset = (chainId: string, symbol: string, min: number, address = "0x0") => ({
  chainId,
  token: { symbol, address },
  minCheckoutUsd: min,
});

describe("networksFrom", () => {
  it("lists what Polymarket accepts, best-known tokens first", () => {
    const [base, solana, ...rest] = networksFrom([
      asset("1151111081099710", "SOL", 2),
      asset("8453", "AERO", 2),
      asset("8453", "USDC", 3, BASE_USDC),
      asset("999999", "USDC", 1), // a network this site doesn't offer
    ]);
    expect(rest).toEqual([]);
    expect(base).toMatchObject({
      name: "Base",
      tokens: ["USDC", "AERO"],
      minUsd: 3, // the highest minimum, so no token falls short of it
    });
    expect(base.usdc?.toLowerCase()).toBe(BASE_USDC);
    expect(solana).toMatchObject({ name: "Solana", kind: "svm", usdc: null });
  });

  it("offers no USDC button when that USDC isn't on the list", () => {
    const [base] = networksFrom([asset("8453", "USDC", 3, "0xdead")]);
    expect(base.usdc).toBeNull();
  });
});

describe("readAddresses", () => {
  const evm = "0x1111111111111111111111111111111111111111";
  const svm = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
  const btc = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
  const tron = "TJRabPrwbZy45sbavfcjinPJC18kjpRTv8";

  it("takes one address per kind of network", () => {
    expect(readAddresses({ address: { evm, svm, btc, tron } })).toEqual({
      evm,
      svm,
      btc,
      tron,
    });
  });
  it("drops anything that doesn't look like an address of that kind", () => {
    expect(
      readAddresses({ address: { evm: evm.slice(0, -1), svm: evm, btc: "", tron: 5 } }),
    ).toEqual({});
    expect(readAddresses(null)).toEqual({});
  });
});
