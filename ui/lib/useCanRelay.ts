"use client";

import { useEffect, useState } from "react";

let keyOwner: Promise<string | null> | null = null;

/** The one wallet this site's relayer key works for. Null when the site has no
 *  key. */
function fetchKeyOwner(): Promise<string | null> {
  keyOwner ??= fetch("/api/relay/auth-address")
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { address?: string } | null) => d?.address?.toLowerCase() ?? null)
    .catch(() => {
      keyOwner = null; // ask again next time
      return null;
    });
  return keyOwner;
}

/**
 * Whether the connected wallet can use Polymarket's relayer from this site.
 * Polymarket refuses submissions from any wallet other than the key's own, so
 * everyone else is sent to polymarket.com for approvals and payouts.
 */
export function useCanRelay(wallet: string | null | undefined): boolean {
  const [owner, setOwner] = useState<string | null>(null);
  useEffect(() => {
    if (!wallet) return;
    let cancelled = false;
    fetchKeyOwner().then((address) => {
      if (!cancelled) setOwner(address);
    });
    return () => {
      cancelled = true;
    };
  }, [wallet]);
  return !!wallet && owner === wallet.toLowerCase();
}
