import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/env-client";

// Crawlers that send no visitors: AI-training scrapers, SEO and backlink
// tools, and a heavy low-traffic search crawler. Each page they fetch after
// its ISR window has passed is a server render, paid out of the Hobby plan's
// 4 CPU-hours per rolling 30 days. Search engines, AI search and answer
// bots (OAI-SearchBot, ChatGPT-User, PerplexityBot, Claude-SearchBot,
// Claude-User) and link-preview bots stay allowed. robots.txt is voluntary;
// Vercel's Firewall "AI bots" managed rule can block the bots that ignore it.
const BLOCKED_BOTS = [
  // AI training and dataset crawlers
  "GPTBot",
  "ClaudeBot",
  "CCBot",
  "Bytespider",
  "meta-externalagent",
  "FacebookBot",
  "Amazonbot",
  "cohere-ai",
  "cohere-training-data-crawler",
  "Diffbot",
  "ImagesiftBot",
  "Omgilibot",
  "Timpibot",
  "AI2Bot",
  "PanguBot",
  "img2dataset",
  // SEO and backlink tools
  "AhrefsBot",
  "SemrushBot",
  "MJ12bot",
  "DotBot",
  "BLEXBot",
  "DataForSeoBot",
  "Barkrowler",
  "SeekportBot",
  "serpstatbot",
  // Huawei Petal Search: heavy crawling, negligible referrals for this site
  "PetalBot",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Wallet pages are rendered per request (~40 ms of CPU each) and are
        // thin client-side views of public wallets; bots following leaderboard
        // and trade links would otherwise render one per address.
        disallow: ["/api/", "/wallets/"],
      },
      {
        userAgent: BLOCKED_BOTS,
        disallow: "/",
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
