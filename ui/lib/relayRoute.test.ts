import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "../app/api/relay/[...path]/route";

const OWNER = "0x00000000000000000000000000000000000000Aa";
const upstream = vi.fn(
  async () => new Response('{"transactionID":"t1"}', { status: 200 }),
);

beforeEach(() => {
  vi.stubEnv("RELAYER_API_KEY", "made-up-key");
  vi.stubEnv("RELAYER_API_KEY_ADDRESS", OWNER);
  vi.stubGlobal("fetch", upstream);
  upstream.mockClear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function call(method: "GET" | "POST", path: string, body?: string) {
  const request = new NextRequest(`https://auspex.test/api/relay/${path}`, {
    method,
    body,
  });
  const params = Promise.resolve({ path: path.split("?")[0].split("/") });
  return (method === "GET" ? GET : POST)(request, { params });
}

describe("/api/relay", () => {
  it("forwards a submission from the key's own wallet, with the key", async () => {
    const body = JSON.stringify({ from: OWNER.toLowerCase(), data: "0x" });
    expect((await call("POST", "submit", body)).status).toBe(200);
    expect(upstream).toHaveBeenCalledWith(
      "https://relayer-v2.polymarket.com/submit",
      expect.objectContaining({
        body,
        headers: expect.objectContaining({ RELAYER_API_KEY: "made-up-key" }),
      }),
    );
  });

  it("refuses submissions from any other wallet without using the key", async () => {
    const other = JSON.stringify({ from: `0x${"12".repeat(20)}` });
    for (const body of [other, "{}", "not json", ""]) {
      expect((await call("POST", "submit", body)).status).toBe(403);
    }
    expect(upstream).not.toHaveBeenCalled();
  });

  it("offers only the endpoints the site needs, and never shows the key", async () => {
    for (const path of ["transactions", "submit", "nonce/extra"]) {
      expect((await call("GET", path)).status).toBe(404);
    }
    const reply = await call("GET", "auth-address");
    expect(await reply.text()).toBe(JSON.stringify({ address: OWNER }));
    expect(upstream).not.toHaveBeenCalled();
  });

  it("says so when the site has no key", async () => {
    vi.stubEnv("RELAYER_API_KEY", "");
    expect((await call("GET", "auth-address")).status).toBe(503);
  });
});
