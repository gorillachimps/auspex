"use client";

import { useState } from "react";
import { HelpCircle } from "lucide-react";
import { Dialog } from "./ui/Dialog";

export function HowItWorks() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="How does this work?"
        aria-label="How it works"
        className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-full border border-border-strong bg-surface px-2 text-[11px] font-medium text-muted hover:bg-surface-2 hover:text-foreground"
      >
        <HelpCircle className="h-3 w-3" aria-hidden="true" />
        {/* The label only shows where the header has room for it. */}
        <span className="hidden xl:inline">How it works</span>
      </button>

      {open ? (
        <Dialog title="How Auspex works" onClose={() => setOpen(false)}>
          <Section title="What it shows">
            <p>
              Every open crypto market on Polymarket. Some of them settle on a
              Binance price: “Will Bitcoin reach $60,000 in December?” For those,
              Auspex follows the price and shows how far it is from the level that
              decides the market, next to the odds.
            </p>
          </Section>

          <Section title="Distance">
            <ul className="list-disc space-y-0.5 pl-5">
              <li>
                <b className="font-medium text-foreground">↑ 5%</b>: the price has
                to rise 5% for YES. <b className="font-medium text-foreground">↓</b>{" "}
                means it has to fall.
              </li>
              <li>
                <b className="font-medium text-foreground">above by 3%</b>: it is
                on the YES side now, but only the closing price at the end counts.
              </li>
              <li>
                <b className="font-medium text-foreground">✓ triggered</b>: the
                level was reached in a market where any touch counts, so YES is
                decided.
              </li>
            </ul>
          </Section>

          <Section title="Flip score">
            <p>
              0 to 100: how easily the outcome can still change. It is high when
              the price is near the line, the market ends soon and trading is
              busy. It doesn’t say which side will win.
            </p>
          </Section>

          <Section title="Markets without a live price">
            <p>
              Token launches, sales and markets decided by news have no number to
              follow, so distance and flip score stay empty.{" "}
              <b className="font-medium text-foreground">Live only</b> hides them.
            </p>
          </Section>

          <Section title="Fees and your money">
            <p>
              Auspex charges nothing. Polymarket charges a small fee on orders that
              fill right away; the order form shows it before you sign. Your wallet
              signs every order and your money stays in your Polymarket account.
            </p>
          </Section>

          <Section title="How fresh it is">
            <p>
              Odds and Binance prices refresh at least once a minute. New markets
              are added several times a day. This is information, not financial
              advice.{" "}
              <a href="/docs" className="text-accent hover:underline">
                More in the docs
              </a>
            </p>
          </Section>
        </Dialog>
      ) : null}
    </>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-4 first:mt-0">
      <h3 className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-accent">
        {title}
      </h3>
      <div className="space-y-1 text-[13px] leading-relaxed text-foreground/85">
        {children}
      </div>
    </section>
  );
}
