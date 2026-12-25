import { ImageResponse } from "next/og";
import { OgMark, OgStat } from "@/components/og";
import { getMarkets } from "@/lib/data";
import { fmtUSDCompact } from "@/lib/format";

export const alt = "Auspex — crypto bets sorted by signal";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
// Hour-cached like the market OG images — satori renders are CPU-heavy.
export const revalidate = 3600;

export default async function Image() {
  const markets = await getMarkets();
  const live = markets.filter((m) => m.liveState === "live").length;
  const volume24h = markets.reduce((sum, m) => sum + m.volume24h, 0);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          background:
            "linear-gradient(135deg, #07080b 0%, #0d0f14 60%, #1a1230 100%)",
          color: "#e6e8ee",
          display: "flex",
          flexDirection: "column",
          padding: "72px 80px",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <OgMark size={44} />
          <span style={{ display: "flex", fontWeight: 700, fontSize: 32, color: "#e6e8ee" }}>
            Auspex
          </span>
          <span
            style={{
              padding: "4px 10px",
              borderRadius: 999,
              background: "rgba(52,211,153,0.15)",
              color: "#a7f3d0",
              border: "1px solid rgba(52,211,153,0.3)",
              fontSize: 16,
              fontWeight: 600,
              textTransform: "uppercase",
              letterSpacing: 1.5,
              marginLeft: "auto",
            }}
          >
            0% Auspex fee
          </span>
        </div>

        <div
          style={{
            marginTop: 56,
            fontSize: 72,
            fontWeight: 700,
            letterSpacing: "-0.025em",
            lineHeight: 1.05,
            display: "flex",
            flexDirection: "column",
          }}
        >
          <span>Crypto markets,</span>
          <span style={{ color: "#a78bfa" }}>sorted by signal.</span>
        </div>

        <div
          style={{
            marginTop: 36,
            fontSize: 26,
            color: "#bdc2cf",
            lineHeight: 1.4,
            display: "flex",
            maxWidth: 920,
          }}
        >
          Every open crypto market on Polymarket. Where a Binance price decides
          the outcome, see how far that price is from the line.
        </div>

        <div style={{ flex: 1 }} />

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            gap: 32,
          }}
        >
          <OgStat label="Open markets" value={markets.length.toLocaleString("en-US")} />
          <OgStat label="With live price" value={live.toLocaleString("en-US")} />
          <OgStat label="24h volume" value={fmtUSDCompact(volume24h)} />
        </div>
      </div>
    ),
    size,
  );
}
