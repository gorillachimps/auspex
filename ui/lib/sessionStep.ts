import { openDepositDialog } from "./depositDialog";
import { explainOrderError } from "./orderRules";
import type { ClobSession } from "./useClobSession";

/** Something the user has to do or wait for, with the button for it. */
export type Step = {
  text: string;
  action?: { label: string; run: () => void };
};

/** What still has to happen before the account can trade. Null when it can. */
export function sessionStep(session: ClobSession): Step | null {
  const signIn = () => {
    session.ensureClient().catch(() => {}); // shown through session.error
  };
  switch (session.status) {
    case "ready":
      return null;
    case "disabled":
      return { text: "Trading isn't switched on for this copy of the site." };
    case "loading":
      return {
        text: session.signerAddress
          ? "Connecting… If your wallet asks to switch to Polygon, confirm it."
          : "Connecting…",
      };
    case "unconnected":
      return {
        text: "Connect a wallet to trade.",
        action: { label: "Connect", run: openDepositDialog },
      };
    case "linking":
      return { text: "Finding your Polymarket account…" };
    case "no-funder":
      return {
        text: "Link your Polymarket account to trade.",
        action: { label: "Link account", run: openDepositDialog },
      };
    case "linked":
      return {
        text: "Sign in to Polymarket to trade.",
        action: { label: "Sign in", run: signIn },
      };
    case "deriving":
      return { text: "Confirm the sign-in to Polymarket in your wallet." };
    case "error":
      return {
        text: `Couldn't sign in to Polymarket. ${explainOrderError(session.error ?? "")}`,
        action: { label: "Try again", run: signIn },
      };
  }
}
