// Client-side environment helpers. Centralised so we surface clear errors when
// a deploy is missing a required value rather than silently failing at runtime.

export const PRIVY_APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? "";
// Canonical public origin. Vercel serves the site on www (the apex 307s to
// it), so normalise an apex-configured NEXT_PUBLIC_SITE_URL to the www host —
// otherwise every sitemap/canonical/OG URL we emit points at a redirect.
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"
).replace(/^https?:\/\/auspex\.to/, "https://www.auspex.to");
// Public Polygon addresses the browser may call without a key. Both answered a
// request from https://www.auspex.to on 2026-12-25 (preflight, eth_call and
// eth_getCode).
const PUBLIC_POLYGON_RPC_URLS = [
  "https://tenderly.rpc.polygon.community",
  "https://polygon.gateway.tenderly.co",
];

/**
 * Polygon addresses to try, in order. A configured address goes first, except
 * polygon-rpc.com: Polygon switched it off on 2026-07-31 and it now answers 401
 * to every call, but the variable in Vercel still holds it.
 */
export function polygonRpcUrls(configured: string | undefined): string[] {
  const own = configured?.trim();
  const usable =
    own && !/^https?:\/\/(www\.)?polygon-rpc\.com(\/|$)/i.test(own) ? [own] : [];
  return [...new Set([...usable, ...PUBLIC_POLYGON_RPC_URLS])];
}

export const POLYGON_RPC_URLS = polygonRpcUrls(
  process.env.NEXT_PUBLIC_POLYGON_RPC_URL,
);

// Optional: drop a Plausible script tag in <head> when this is set. Default
// host is plausible.io's; override for self-hosted instances. No-op otherwise.
export const PLAUSIBLE_DOMAIN =
  process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN ?? "";
export const PLAUSIBLE_SCRIPT_SRC =
  process.env.NEXT_PUBLIC_PLAUSIBLE_SCRIPT_SRC ??
  "https://plausible.io/js/script.js";

export const isPrivyConfigured = PRIVY_APP_ID.length > 0;
export const isPlausibleConfigured = PLAUSIBLE_DOMAIN.length > 0;
