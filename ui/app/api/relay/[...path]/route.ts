import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Authenticated pass-through to Polymarket's relayer (gasless on-chain ops).
 *
 * The browser runs @polymarket/builder-relayer-client pointed at THIS route
 * instead of relayer-v2 directly; we attach the builder's relayer credentials
 * server-side so the key never ships to the client. The client does all the
 * signing (Safe / proxy / deposit-wallet EIP-712) with the user's wallet —
 * this proxy only adds auth and forwards.
 *
 * Only the endpoints the RelayClient actually uses are allowed through.
 */
const RELAYER_HOST = "https://relayer-v2.polymarket.com";

// Exactly the endpoints RelayClient's execute/wait paths call — nothing more.
// Notably NOT /transactions (plural): the app never uses it, and proxying it
// would hand any visitor a keyed listing of the operator's relayer history.
const ALLOWED: Record<string, "GET" | "POST"> = {
  nonce: "GET",
  "relay-payload": "GET",
  transaction: "GET",
  deployed: "GET",
  submit: "POST",
};

/** The wallet a submission is for. Null when it can't be read. */
function senderOf(body: string): string | null {
  try {
    const { from } = JSON.parse(body) as { from?: unknown };
    return typeof from === "string" ? from.toLowerCase() : null;
  } catch {
    return null;
  }
}

async function forward(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  const key = process.env.RELAYER_API_KEY;
  const address = process.env.RELAYER_API_KEY_ADDRESS;
  if (!key || !address) {
    return NextResponse.json(
      { error: "relayer not configured on this deploy" },
      { status: 503 },
    );
  }

  const { path } = await ctx.params;
  const endpoint = path?.length === 1 ? path[0] : null;

  // Local (non-forwarded) endpoint: which EOA this deploy's relayer key is
  // scoped to. The relayer only accepts submissions FROM the key's own signer
  // ("from X does not match auth Y" otherwise), so the UI uses this to show
  // in-app redemption only to that wallet. The address is public information.
  if (endpoint === "auth-address" && req.method === "GET") {
    return NextResponse.json({ address });
  }

  if (!endpoint || ALLOWED[endpoint] !== req.method) {
    return NextResponse.json({ error: "unsupported endpoint" }, { status: 404 });
  }

  const body = req.method === "POST" ? await req.text() : undefined;
  if (body !== undefined && senderOf(body) !== address.toLowerCase()) {
    return NextResponse.json(
      { error: "this relayer key only works for its owner's wallet" },
      { status: 403 },
    );
  }

  const upstream = `${RELAYER_HOST}/${endpoint}${req.nextUrl.search}`;
  try {
    const resp = await fetch(upstream, {
      method: req.method,
      headers: {
        RELAYER_API_KEY: key,
        RELAYER_API_KEY_ADDRESS: address,
        "content-type": "application/json",
      },
      body,
      cache: "no-store",
    });
    return new NextResponse(await resp.text(), {
      status: resp.status,
      headers: {
        "content-type": resp.headers.get("content-type") ?? "application/json",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "relayer unreachable" },
      { status: 502 },
    );
  }
}

export { forward as GET, forward as POST };
