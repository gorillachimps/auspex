import type { Metadata } from "next";
import { ExternalLink } from "lucide-react";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";

export const metadata: Metadata = {
  title: "API · Auspex",
  description:
    "Free JSON endpoints behind the Auspex screener: Polymarket's crypto markets, lookup by token, account lookup and health.",
};

export default function ApiDocsPage() {
  return (
    <>
      <TopNav active="api" />
      <main id="main" className="flex-1">
        <div className="mx-auto max-w-3xl px-4 py-10">
          <h1 className="text-3xl font-semibold tracking-tight">API</h1>
          <p className="mt-2 text-sm text-muted">
            The data behind the screener as plain JSON, free and without a key.
            Market replies are cached for one to five minutes.
          </p>

          <Endpoint
            method="GET"
            path="/api/markets"
            description="Polymarket's open crypto markets, highest total volume first. Binance prices are at most a few minutes old. Odds and volumes come from the snapshot, which is rebuilt several times a day; snapshotAt says when. For current odds, ask Polymarket's order book with tokenYes."
            params={[
              {
                name: "family",
                kind: "string",
                desc: "Only one type: binance_price, up_down, fdv_after_launch, token_launch, holdings_event, public_sale, subjective or unmatched. fdv_after_launch includes token_launch.",
              },
              {
                name: "q",
                kind: "string",
                desc: "Only markets whose question contains this text.",
              },
              {
                name: "limit",
                kind: "number",
                desc: "How many markets to return, up to 5000. Default 500.",
              },
              {
                name: "ids",
                kind: "string",
                desc: "Only these market IDs, separated by commas, up to 200. The other parameters are ignored then.",
              },
            ]}
            curl={`curl -s 'https://www.auspex.to/api/markets?family=binance_price&limit=10' | python3 -m json.tool`}
            sample={`{
  "generatedAt": "2026-12-25T18:45:41.020Z",
  "snapshotAt": "2026-12-25T18:39:51Z",
  "pricesAt": "2026-12-25T18:45:30.112Z",
  "total": 1153,
  "returned": 10,
  "markets": [
    {
      "id": "1339768",
      "question": "Will Bitcoin dip to $40,000 by December 31, 2026?",
      "slug": "will-bitcoin-dip-to-40000-by-december-31-2026-593-…",
      "family": "binance_price",
      "source": "binance",
      "pair": "BTC/USDT",
      "observation": "touch",      // or "close": one price at endDate decides
      "thresholdOp": "<=",         // or ">=" or "between"
      "thresholdValue": 40000,     // "between" also has thresholdUpper
      "currentValue": 49463.55,
      "distancePct": 0.191324,     // must move 19.1%; below 0 = on the YES side
      "alreadyTriggered": false,
      "liveState": "live",
      "rc": 74.6,                  // flip score, 0 to 100
      "impliedYes": 0.0405,
      "bestBid": 0.04, "bestAsk": 0.041,
      "tokenYes": "425589…",
      "tokenNo": "699246…",
      "tickSize": 0.001,
      "negRisk": false,
      "endDate": "2027-01-01T05:00:00Z",
      "volumeTotal": 8996734.94,
      "volume24h": 201955.22,
      "liquidity": 117760.66
    },
    "…"
  ]
}`}
          />

          <Endpoint
            method="GET"
            path="/api/markets/by-token"
            description="Finds the market and outcome that token IDs belong to, for example to name the markets in a list of trades."
            params={[
              {
                name: "ids",
                kind: "string",
                desc: "Token IDs, separated by commas, up to 500.",
              },
            ]}
            curl={`curl -s 'https://www.auspex.to/api/markets/by-token?ids=139156…,138269…' | python3 -m json.tool`}
            sample={`{
  "count": 2,
  "lookup": {
    "139156…": {
      "marketId": "573655",
      "question": "Will Bitcoin hit $150k by June 30, 2026?",
      "outcome": "yes",
      "slug": "will-bitcoin-hit-150k-by-june-30-2026"
    },
    "138269…": {
      "marketId": "573655",
      "question": "Will Bitcoin hit $150k by June 30, 2026?",
      "outcome": "no",
      "slug": "will-bitcoin-hit-150k-by-june-30-2026"
    }
  }
}`}
            extra={
              <p>
                For long lists, send a POST with the body{" "}
                <code className="rounded bg-background/60 px-1 font-mono text-[12px]">
                  {"{ \"tokens\": [\"…\", \"…\"] }"}
                </code>
                . The reply is the same.
              </p>
            }
          />

          <Endpoint
            method="GET"
            path="/api/find-proxy"
            description="Finds the Polymarket account of a wallet, or the owner of an account. Works out the possible account addresses from the wallet's address and checks which exist on Polygon. When there are several, it returns the one with the most money."
            params={[
              {
                name: "eoa",
                kind: "0x-address",
                desc: "A wallet. The reply has its account, or proxy: null when it has none.",
              },
              {
                name: "proxy",
                kind: "0x-address",
                desc: "An account. The reply lists its owners, as far as they are recorded: accounts opened with a MetaMask-type wallet have none on record.",
              },
            ]}
            curl={`curl -s 'https://www.auspex.to/api/find-proxy?eoa=0x1111111111111111111111111111111111111111' | python3 -m json.tool`}
            sample={`{
  "proxy": "0x2222222222222222222222222222222222222222",
  "proxyType": "safe",
  "signatureType": 2
}`}
          />

          <Endpoint
            method="GET"
            path="/api/health"
            description="Says how old the data is. Answers 503 when the snapshot is more than 12 hours old."
            params={[]}
            curl={`curl -s 'https://www.auspex.to/api/health' | python3 -m json.tool`}
            sample={`{
  "status": "ok",
  "snapshotAt": "2026-12-25T18:39:51Z",
  "snapshotAgeSeconds": 352,
  "snapshotSource": "remote",
  "pricesAt": "2026-12-25T18:45:30.112Z",
  "markets": 5131,
  "elapsedMs": 22
}`}
          />

          <Section title="How fresh it is">
            <p>
              A scheduled job rebuilds the snapshot several times a day from
              Polymarket&apos;s and Binance&apos;s public data. It is due every
              four hours but often runs later, so check snapshotAt. Prices are
              read again when you ask.
            </p>
          </Section>

          <Section title="Changes and credit">
            <p>
              Fields can be added at any time. When an existing one changes, it
              is noted in the{" "}
              <a href="/changelog" className="text-accent hover:underline">
                changelog
              </a>
              . The latest change is from December 2026: distancePct is now a
              share of the current price, and it was a share of the level before.
            </p>
            <p>
              The data comes from Polymarket&apos;s and Binance&apos;s public
              sources. Use it freely. A link back to{" "}
              <a
                href="https://www.auspex.to"
                className="text-accent hover:underline"
              >
                auspex.to
              </a>{" "}
              is welcome.
            </p>
          </Section>
        </div>
      </main>
      <Footer />
    </>
  );
}

type Param = { name: string; kind: string; desc: string };

function Endpoint({
  method,
  path,
  description,
  params,
  curl,
  sample,
  extra,
}: {
  method: "GET" | "POST";
  path: string;
  description: string;
  params: Param[];
  curl: string;
  sample: string;
  extra?: React.ReactNode;
}) {
  return (
    <section className="mt-10 scroll-mt-20 first:mt-12">
      <div className="flex flex-wrap items-baseline gap-3 border-b border-border pb-2">
        <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300 ring-1 ring-emerald-400/30">
          {method}
        </span>
        <code className="font-mono text-[14px] text-foreground">{path}</code>
        <a
          href={path}
          target="_blank"
          rel="noopener noreferrer"
          className="ml-auto inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
        >
          Open live JSON
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
      </div>
      <p className="mt-3 text-sm text-foreground/85">{description}</p>

      {params.length > 0 ? (
        <div className="mt-4">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-2">
            Query parameters
          </div>
          <div className="mt-2 space-y-2">
            {params.map((p) => (
              <div
                key={p.name}
                className="grid grid-cols-[140px_1fr] gap-3 rounded-md border border-border/60 bg-surface/30 px-3 py-2 text-sm"
              >
                <div>
                  <div className="font-mono text-[12px] text-foreground">
                    {p.name}
                  </div>
                  <div className="text-[10px] uppercase tracking-wider text-muted-2">
                    {p.kind}
                  </div>
                </div>
                <p className="text-muted">{p.desc}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {extra ? <div className="mt-3 text-sm text-foreground/85">{extra}</div> : null}

      <div className="mt-4">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-2">
          Example request
        </div>
        <pre className="mt-1 overflow-x-auto rounded-md border border-border bg-background/60 px-3 py-2 font-mono text-[12px] text-foreground/90">
          {curl}
        </pre>
      </div>

      <div className="mt-3">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-2">
          Example response
        </div>
        <pre className="mt-1 overflow-x-auto rounded-md border border-border bg-background/60 px-3 py-2 font-mono text-[12px] text-foreground/90">
          {sample}
        </pre>
      </div>
    </section>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-12">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      <div className="mt-2 space-y-3 text-sm leading-relaxed text-foreground/85">
        {children}
      </div>
    </section>
  );
}
