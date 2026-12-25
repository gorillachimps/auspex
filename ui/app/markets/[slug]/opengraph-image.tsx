import { ImageResponse } from "next/og";
import { getMarketBySlug } from "@/lib/data";
import { familyMeta } from "@/lib/families";
import { OgMark, OgStat } from "@/components/og";
import {
  fmtCoinPrice,
  fmtCompactUSD,
  fmtDeadlineDate,
  fmtImpliedPct,
} from "@/lib/format";
import { distanceText, priceSide } from "@/lib/priceRule";
import { summarizeRules } from "@/lib/rules";
import { outcomeName } from "@/lib/types";

export const alt = "Auspex market";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
// Cache rendered PNGs for an hour — satori image generation is the most
// CPU-expensive request in the app, and link-preview crawlers re-fetch OG
// images aggressively. Numbers an hour stale are fine for a preview card.
export const revalidate = 3600;

const FAMILY_TONE_HEX: Record<string, { bg: string; fg: string }> = {
  violet: { bg: "rgba(167,139,250,0.18)", fg: "#c4b5fd" },
  sky: { bg: "rgba(56,189,248,0.18)", fg: "#bae6fd" },
  amber: { bg: "rgba(251,191,36,0.18)", fg: "#fde68a" },
  emerald: { bg: "rgba(52,211,153,0.18)", fg: "#a7f3d0" },
  rose: { bg: "rgba(248,113,113,0.18)", fg: "#fecaca" },
  zinc: { bg: "rgba(161,161,170,0.18)", fg: "#e4e4e7" },
  neutral: { bg: "rgba(244,244,245,0.10)", fg: "#fafafa" },
};

export default async function Image({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const row = await getMarketBySlug(slug);

  if (!row) {
    return new ImageResponse(
      (
        <div
          style={{
            width: "100%",
            height: "100%",
            background: "#07080b",
            color: "#e6e8ee",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 64,
            fontFamily: "sans-serif",
          }}
        >
          Market not found
        </div>
      ),
      size,
    );
  }

  const meta = familyMeta(row.family);
  const tone = FAMILY_TONE_HEX[meta.tone] ?? FAMILY_TONE_HEX.neutral;
  const summary = summarizeRules(row);
  const ends = fmtDeadlineDate(row.endDate);
  // Preview services keep the image for days, so it shows the end date and not
  // the time left. The bar is only for markets that settle on a live price.
  const side = priceSide(row);
  const gapPct =
    side === "no" ? Math.min((row.distancePct ?? 0) * 100, 100) : 0;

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
          padding: "64px 72px",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 16,
            fontSize: 24,
          }}
        >
          <OgMark size={36} />
          <span style={{ display: "flex", fontWeight: 700, color: "#e6e8ee" }}>
            Auspex
          </span>
          <span
            style={{
              padding: "4px 10px",
              borderRadius: 999,
              background: tone.bg,
              color: tone.fg,
              border: `1px solid ${tone.fg}40`,
              fontSize: 18,
              fontWeight: 600,
              textTransform: "uppercase",
              letterSpacing: 1.5,
            }}
          >
            {meta.label}
          </span>
        </div>

        <div
          style={{
            marginTop: 28,
            fontSize: 56,
            fontWeight: 700,
            lineHeight: 1.15,
            letterSpacing: "-0.02em",
            display: "flex",
          }}
        >
          {row.question}
        </div>

        <div
          style={{
            marginTop: 32,
            fontSize: 24,
            color: "#bdc2cf",
            lineHeight: 1.4,
            display: "flex",
            maxWidth: "100%",
          }}
        >
          {summary.length > 220 ? summary.slice(0, 217) + "…" : summary}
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
          <OgStat
            label={`Odds of ${outcomeName(row, "yes")}`}
            value={fmtImpliedPct(row.impliedYes)}
          />
          {side ? (
            <OgStat label="Price" value={fmtCoinPrice(row.currentValue)} />
          ) : null}
          {ends ? <OgStat label="Ends" value={ends} /> : null}
          <OgStat label="Volume" value={fmtCompactUSD(row.volumeTotal)} />
        </div>

        {side ? (
          <div
            style={{
              marginTop: 24,
              height: 36,
              width: "100%",
              borderRadius: 10,
              background:
                side === "no" ? "rgba(248,113,113,0.35)" : "rgba(52,211,153,0.3)",
              border: "1px solid rgba(63,63,70,0.7)",
              position: "relative",
              overflow: "hidden",
              display: "flex",
            }}
          >
            {side === "no" ? (
              <div
                style={{
                  width: `${100 - gapPct}%`,
                  background: "#1c4a3c",
                  display: "flex",
                }}
              />
            ) : null}
            <div
              style={{
                position: "absolute",
                top: 0, // the image renderer doesn't know `inset`
                left: 0,
                width: "100%",
                height: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 700,
                fontSize: 20,
                color: "#fafafa",
              }}
            >
              {`Price ${distanceText(row)}`}
            </div>
          </div>
        ) : null}
      </div>
    ),
    size,
  );
}
