"use client";

import { openDepositDialog } from "@/lib/depositDialog";
import { explainOrderError } from "@/lib/orderRules";
import type { ClobSession } from "@/lib/useClobSession";
import { EmptyState } from "./ui/EmptyState";
import { LoadingState } from "./ui/LoadingState";

/**
 * Shown on the portfolio pages while they can't load anything yet: what is
 * going on, or what the user has to do and the button for it.
 */
export function SessionNotice({
  session,
  what,
}: {
  session: ClobSession;
  /** What the page lists, such as "positions". */
  what: string;
}) {
  return <div className="mt-8">{notice(session, what)}</div>;
}

function notice(session: ClobSession, what: string) {
  switch (session.status) {
    case "disabled":
      return (
        <EmptyState
          title="Trading isn't switched on for this copy of the site"
          body="You can still browse markets on the home page."
        />
      );
    case "unconnected":
      return (
        <EmptyState
          title={`Connect your wallet to see your ${what}`}
          body="Your money stays in your Polymarket account. Every order needs your signature."
          cta={<ActionButton onClick={openDepositDialog}>Connect</ActionButton>}
        />
      );
    case "no-funder":
      return (
        <EmptyState
          title="Link your Polymarket account"
          body="Auspex finds it from your wallet's address."
          cta={
            <ActionButton onClick={openDepositDialog}>Link account</ActionButton>
          }
        />
      );
    case "error":
      return (
        <EmptyState
          title="Couldn't sign in to Polymarket"
          body={explainOrderError(session.error ?? "")}
          tone="error"
          cta={
            <ActionButton
              onClick={() => {
                session.ensureClient().catch(() => {}); // shown right here
              }}
            >
              Try again
            </ActionButton>
          }
        />
      );
    case "linked":
      return (
        <EmptyState
          title={`Sign in to Polymarket to see your ${what}`}
          body="Your wallet asks for a signature. It costs nothing and moves no money."
          cta={
            <ActionButton
              onClick={() => {
                session.ensureClient().catch(() => {}); // shown right here
              }}
            >
              Sign in
            </ActionButton>
          }
        />
      );
    case "deriving":
      return (
        <LoadingState
          variant="panel"
          title="Waiting for your wallet…"
          body="Confirm the sign-in to Polymarket there. It costs nothing and moves no money."
        />
      );
    case "linking":
      return (
        <LoadingState
          variant="panel"
          title="Connecting…"
          body="Looking up your Polymarket account."
        />
      );
    default:
      return <LoadingState variant="panel" />;
  }
}

function ActionButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-md border border-accent/40 bg-accent/15 px-3 py-1.5 text-[13px] font-semibold text-accent hover:bg-accent/25"
    >
      {children}
    </button>
  );
}
