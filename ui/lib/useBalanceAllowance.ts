"use client";

import { useEffect, useState } from "react";
import type { ClobClient } from "@polymarket/clob-client-v2";
import { getBalanceAllowance, type ShareToken } from "./polymarket";

const DEFAULT_REFRESH_MS = 30_000;

/** Fired when money or approvals of the linked account have changed, so every
 *  balance on the page is read again at once. */
const BALANCE_CHANGED_EVENT = "auspex:balance-changed";

export function notifyBalanceChanged() {
  window.dispatchEvent(new CustomEvent(BALANCE_CHANGED_EVENT));
}

/** Call after sending an order: positions, open orders and balances are then
 *  read again. */
export function notifyOrderSent() {
  window.dispatchEvent(new CustomEvent("auspex:order-placed"));
  notifyBalanceChanged();
}

export type BalanceAllowanceState = {
  /** pUSD, or shares of the given token, in millionths. Null until read. */
  balance: bigint | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
};

const NONE: BalanceAllowanceState = {
  balance: null,
  loading: false,
  error: null,
  refresh: () => {},
};

/**
 * What the linked account can trade with, as Polymarket counts it. Without a
 * token that is its pUSD. With one it is the shares it holds of it; pass null
 * while the token isn't known yet.
 */
export function useBalanceAllowance(
  client: ClobClient | null,
  token?: ShareToken | null,
): BalanceAllowanceState {
  const [state, setState] = useState<BalanceAllowanceState>(NONE);
  const wanted = token !== null;
  const tokenId = token?.tokenId;
  const version = token?.version;

  useEffect(() => {
    if (!client || !wanted) {
      setState(NONE);
      return;
    }
    const share = tokenId && version ? { tokenId, version } : undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let latest = 0;

    async function load() {
      const request = ++latest;
      if (timer) clearTimeout(timer);
      setState((s) => ({ ...s, loading: true, error: null, refresh: load }));
      let next: Partial<BalanceAllowanceState>;
      try {
        const r = await getBalanceAllowance(client!, share);
        next = { balance: toBigInt(r.balance), error: null };
      } catch (e) {
        next = { balance: null, error: (e as Error).message };
      }
      // A newer request has been sent since, or the token has changed.
      if (cancelled || request !== latest) return;
      setState((s) => ({ ...s, ...next, loading: false }));
      timer = setTimeout(load, DEFAULT_REFRESH_MS);
    }

    setState({ ...NONE, refresh: load });
    load();
    window.addEventListener(BALANCE_CHANGED_EVENT, load);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener(BALANCE_CHANGED_EVENT, load);
    };
  }, [client, wanted, tokenId, version]);

  return state;
}

/** Polymarket sends whole millionths as text. Anything else counts as zero. */
function toBigInt(raw: unknown): bigint {
  try {
    return BigInt((raw as string) ?? "0");
  } catch {
    return 0n;
  }
}

/** Format a 6-decimal pUSD bigint into a human "$1.23" string. */
export function fmtCollateral(v: bigint | null): string {
  if (v == null) return "—";
  const dollars = Number(v) / 1_000_000;
  if (!isFinite(dollars)) return "—";
  // Rounded down, so the amount shown is never more than there is.
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(Math.floor(dollars * 100 + 1e-6) / 100);
}
