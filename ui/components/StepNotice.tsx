import { cn } from "@/lib/cn";
import type { Step } from "@/lib/sessionStep";

/** A line that says what is in the way, with the button that solves it. */
export function StepNotice({
  step: { text, action },
  className,
}: {
  step: Step;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 rounded-md border border-amber-400/30 bg-amber-500/10 px-3 py-2",
        className,
      )}
    >
      <span className="text-[12px] text-amber-200">{text}</span>
      {action ? (
        <button
          type="button"
          onClick={action.run}
          className="shrink-0 rounded-md border border-amber-300/50 bg-amber-400/20 px-3 py-1.5 text-[12px] font-semibold text-amber-100 hover:bg-amber-400/30"
        >
          {action.label}
        </button>
      ) : null}
    </div>
  );
}
