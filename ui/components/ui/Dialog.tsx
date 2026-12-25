"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useFocusTrap } from "@/lib/useFocusTrap";

/** The windows that are open, the last one on top. */
const open: symbol[] = [];

/**
 * A modal window. Render it only while it should be open. Escape, the X and a
 * press outside the window close it. When one window opens another, Escape
 * closes only the one on top.
 */
export function Dialog({
  title,
  intro,
  initialFocus = "button",
  onClose,
  children,
}: {
  title: string;
  /** A line or two under the title. */
  intro?: ReactNode;
  /** Selector of the element that gets the keyboard first. */
  initialFocus?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useFocusTrap(true, ref, initialFocus);

  const [me] = useState(() => Symbol(title));
  useEffect(() => {
    open.push(me);
    return () => {
      open.splice(open.indexOf(me), 1);
    };
  }, [me]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && open.at(-1) === me) onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [me, onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/60 px-4 py-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-md rounded-lg border border-border-strong bg-surface p-4 shadow-2xl sm:p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-base font-semibold tracking-tight text-foreground"
            >
              {title}
            </h2>
            {intro ? (
              <p className="mt-1 text-[12px] leading-relaxed text-muted">
                {intro}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="grid h-7 w-7 shrink-0 place-items-center rounded text-muted hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
