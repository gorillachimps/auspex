"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  fetchApprovals,
  missingApprovals,
  type ApprovalNeed,
  type ApprovalRow,
} from "./approvals";

export type ApprovalsState = {
  /** Approvals the account still has to give. Empty while that isn't known,
   *  so a failed check never blocks an order. */
  missing: ApprovalNeed[];
  checking: boolean;
  recheck: () => Promise<void>;
};

/**
 * Checks on Polymarket whether an account has given the approvals an order
 * needs. While some are missing it checks again whenever the user comes back to
 * this tab, because they are usually given on polymarket.com.
 */
export function useApprovals(
  account: string | null,
  needs: ApprovalNeed[],
): ApprovalsState {
  const [state, setState] = useState<{
    account: string | null;
    rows: ApprovalRow[] | null;
    checking: boolean;
  }>({ account: null, rows: null, checking: false });

  const recheck = useCallback(async () => {
    if (!account) return;
    setState((s) => ({ ...s, checking: true }));
    const rows = await fetchApprovals(account).catch(() => null);
    setState((s) => ({
      account,
      // Keep the last known answer when a later check fails.
      rows: rows ?? (s.account === account ? s.rows : null),
      checking: false,
    }));
  }, [account]);

  const wanted = needs.length > 0;
  useEffect(() => {
    if (wanted) recheck();
  }, [recheck, wanted]);

  const rows = state.account === account ? state.rows : null;
  const missing = useMemo(
    () => (rows ? missingApprovals(rows, needs) : []),
    [rows, needs],
  );

  const waiting = missing.length > 0;
  useEffect(() => {
    if (!waiting) return;
    window.addEventListener("focus", recheck);
    return () => window.removeEventListener("focus", recheck);
  }, [waiting, recheck]);

  return { missing, checking: state.checking, recheck };
}
