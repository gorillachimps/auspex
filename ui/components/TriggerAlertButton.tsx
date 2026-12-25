"use client";

import { Bell, BellRing } from "lucide-react";
import { toast } from "sonner";
import {
  DEFAULT_ALERT_PCT,
  useTriggerAlerts,
} from "@/lib/useTriggerAlerts";
import { cn } from "@/lib/cn";

type Props = {
  marketId: string;
  slug: string;
  question: string;
  /** Whether the market settles on a price we follow. Other markets have no
   *  distance to watch, so their button is off and says why. */
  live: boolean;
  thresholdPct?: number;
};

/**
 * Turns a price alert on or off for one market. useTriggerAlertsWatcher then
 * reports when the price comes near the market's line or reaches it, for as long
 * as Auspex is open in a tab.
 */
export function TriggerAlertButton({
  marketId,
  slug,
  question,
  live,
  thresholdPct = DEFAULT_ALERT_PCT,
}: Props) {
  const { has, add, remove } = useTriggerAlerts();
  const armed = has(marketId);

  if (!live) {
    return (
      <span
        className="inline-flex h-7 items-center gap-1 rounded-md border border-border-strong bg-surface px-2 text-[11px] font-medium text-muted-2 opacity-60"
        title="Alerts follow the price a market settles on. This market doesn't settle on one."
      >
        <Bell className="h-3 w-3" aria-hidden="true" />
        Alert
      </span>
    );
  }

  function toggle() {
    if (armed) {
      remove(marketId);
      toast.success("Alert removed.", { duration: 3000 });
      return;
    }
    add({ marketId, slug, question, thresholdPct, createdAt: Date.now() });
    toast.success(
      `Alert set. You'll hear when the price is within ${thresholdPct}% of the line, as long as Auspex is open in a tab.`,
      { duration: 5000 },
    );
    // Best-effort: ask for browser-notification permission so the alert can
    // pop a system notification (the in-app inbox entry fires either way).
    if (
      typeof Notification !== "undefined" &&
      Notification.permission === "default"
    ) {
      Notification.requestPermission().catch(() => {});
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={armed}
      title={
        armed
          ? "Remove the alert"
          : `Alert me when the price is within ${thresholdPct}% of the line`
      }
      className={cn(
        "inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium",
        armed
          ? "border-accent/40 bg-accent/15 text-accent hover:bg-accent/25"
          : "border-border-strong bg-surface text-muted hover:bg-surface-2 hover:text-foreground",
      )}
    >
      {armed ? (
        <BellRing className="h-3 w-3" aria-hidden="true" />
      ) : (
        <Bell className="h-3 w-3" aria-hidden="true" />
      )}
      {armed ? "Alerting" : "Alert"}
    </button>
  );
}
