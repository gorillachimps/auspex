"use client";

import { useLayoutEffect, useRef } from "react";
import { useClobSession } from "./useClobSession";

/**
 * Asks the wallet to sign in to Polymarket as soon as an account is linked. Use
 * it only where people come to trade: the order form, /portfolio and /orders.
 *
 * It asks once for each account, so that declining doesn't bring the prompt
 * straight back. From then on the user presses "Sign in" or "Try again".
 * Disconnecting the wallet starts over.
 */
export function useAutoSignIn() {
  const session = useClobSession();
  const asked = useRef<string | null>(null);
  // Runs before the browser paints, so the "Sign in" button doesn't flash up.
  useLayoutEffect(() => {
    const { status } = session;
    if (status === "unconnected" || status === "no-funder") {
      asked.current = null;
    }
    if (status !== "linked" && status !== "error") return;
    const account = `${session.signerAddress} ${session.funderAddress}`;
    if (asked.current === account) return;
    asked.current = account;
    session.ensureClient().catch(() => {}); // shown through session.error
  }, [session]);
}
