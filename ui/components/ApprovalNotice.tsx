"use client";

import { useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { approvalCalls } from "@/lib/approvals";
import { explainOrderError, type SideMode } from "@/lib/orderRules";
import { relayCalls } from "@/lib/relay";
import { track } from "@/lib/track";
import type { ApprovalsState } from "@/lib/useApprovals";
import { useCanRelay } from "@/lib/useCanRelay";
import type { ClobSession } from "@/lib/useClobSession";

/**
 * Shown in the order form when Polymarket's contracts may not use the account's
 * money or shares yet, which happens mostly to accounts created minutes ago.
 * Polymarket's own site asks for this at the first trade. Doing it here needs
 * its relayer, which this site's key can use for one wallet only.
 */
export function ApprovalNotice({
  session,
  slug,
  side,
  approvals,
}: {
  session: ClobSession;
  slug: string;
  side: SideMode;
  approvals: ApprovalsState;
}) {
  const canRelay = useCanRelay(session.signerAddress);
  const [sending, setSending] = useState(false);
  const { walletClient, signerAddress, funderAddress } = session;

  async function approve() {
    if (!walletClient || !signerAddress || !funderAddress) return;
    setSending(true);
    const id = toast.loading("Confirm the approval in your wallet…");
    try {
      await relayCalls({
        walletClient,
        owner: signerAddress,
        account: funderAddress,
        calls: approvalCalls(approvals.missing),
      });
      toast.success("Approved. You can place your order now.", { id });
      track("approval_sent", { side, slug });
    } catch (e) {
      const reason = explainOrderError((e as Error).message ?? "");
      toast.error(`Not approved: ${reason}`, { id, duration: 8000 });
      track("approval_failed", { side, slug, reason: reason.slice(0, 80) });
    } finally {
      await approvals.recheck();
      setSending(false);
    }
  }

  const button =
    "inline-flex items-center gap-1.5 rounded-md border border-amber-300/50 bg-amber-400/20 px-3 py-1.5 text-[12px] font-semibold text-amber-100 hover:bg-amber-400/30 disabled:cursor-not-allowed disabled:opacity-60";
  return (
    <div className="mt-3 rounded-md border border-amber-400/30 bg-amber-500/10 px-3 py-2.5 text-[12px] text-amber-200">
      <div className="font-medium">
        {canRelay
          ? "Approve trading for this account"
          : "Trading isn't enabled on your Polymarket account yet"}
      </div>
      <p className="mt-0.5 text-amber-200/80">
        {canRelay
          ? "Polymarket's contracts need your permission to use your pUSD and shares for orders. You sign once and pay no gas."
          : `Open this market on Polymarket, press ${side === "buy" ? "Buy" : "Sell"} there and confirm what it asks. It's free and only needed once. Then come back to this tab.`}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {canRelay ? (
          <button
            type="button"
            onClick={approve}
            disabled={sending}
            className={button}
          >
            {sending ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : null}
            {sending ? "Approving…" : "Approve"}
          </button>
        ) : (
          <a
            href={`https://polymarket.com/market/${slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className={button}
          >
            Open on Polymarket
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        )}
        <button
          type="button"
          onClick={() => approvals.recheck()}
          disabled={approvals.checking || sending}
          className="rounded px-2 py-1.5 text-[12px] font-medium text-amber-200 hover:text-amber-100 disabled:opacity-60"
        >
          {approvals.checking ? "Checking…" : "Check again"}
        </button>
      </div>
    </div>
  );
}
