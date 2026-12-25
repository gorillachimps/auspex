import type { Metadata } from "next";
import {
  ArrowRight,
  Bell,
  KeyRound,
  Search,
  ShieldCheck,
  Sparkles,
  Wallet,
  Zap,
} from "lucide-react";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { WelcomeStatsBanner } from "@/components/WelcomeStatsBanner";

export const metadata: Metadata = {
  title: "Welcome to Auspex, the screener for crypto bets",
  description:
    "Every open crypto market on Polymarket in one table, with its odds and, where a Binance price decides it, that price live. Look around without an account, and trade with your own wallet.",
};

/**
 * First-time-user landing page. Pitches the product in 30 seconds, with
 * three CTAs — browse, connect, learn — and a static walkthrough of what
 * the app does. Linked from the footer ("New here? Start here →").
 *
 * Not the default landing route — that's the screener at `/`, which is
 * the product itself. This page exists for users who land cold and want
 * orientation before clicking around.
 */
export default function WelcomePage() {
  return (
    <>
      <TopNav />
      <main id="main" className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-border">
          <div
            aria-hidden
            className="absolute inset-0 bg-gradient-to-b from-accent/10 to-transparent"
          />
          <div className="relative mx-auto max-w-[1100px] px-4 py-14 sm:py-20">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] font-medium text-accent ring-1 ring-accent/30">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Beta · No account required
            </div>
            <h1 className="mt-4 max-w-2xl text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
              Every crypto bet on Polymarket in one table.
            </h1>
            <p className="mt-4 max-w-2xl text-base text-muted">
              Where a market settles on a Binance price, you see that price live
              and how far it is from the level that decides the market. You can
              trade from the same page.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <a
                href="/"
                className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-sm font-semibold text-background hover:bg-accent/90"
              >
                Browse the screener
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <a
                href="/docs"
                className="inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-surface px-4 py-2 text-sm font-medium text-foreground hover:bg-surface-2"
              >
                Read the docs
              </a>
            </div>
            <p className="mt-4 text-[12px] text-muted-2">
              No signup and no email address.
            </p>
            <WelcomeStatsBanner />
          </div>
        </section>

        {/* Three-step explainer */}
        <section className="mx-auto max-w-[1100px] px-4 py-12">
          <h2 className="text-[10px] font-semibold uppercase tracking-wider text-muted-2">
            How it works
          </h2>
          <div className="mt-3 grid gap-4 lg:grid-cols-3">
            <Step
              index={1}
              icon={<Search className="h-4 w-4 text-accent" aria-hidden="true" />}
              title="Browse markets"
              body="One table with the odds, the live price, the distance to the line, the end date and the trading volume of each market. Click a column to sort."
            />
            <Step
              index={2}
              icon={<Wallet className="h-4 w-4 text-accent" aria-hidden="true" />}
              title="Connect your wallet"
              body="Use the wallet you signed up to Polymarket with. Auspex finds the account that belongs to it. Add funds from Base, Arbitrum, Solana and other networks."
            />
            <Step
              index={3}
              icon={<Zap className="h-4 w-4 text-accent" aria-hidden="true" />}
              title="Trade"
              body="Pick Yes or No, enter an amount and sign in your wallet. The form shows the price and Polymarket's fee before you sign. Auspex charges nothing."
            />
          </div>
        </section>

        {/* Feature highlights */}
        <section className="border-t border-border bg-surface/20">
          <div className="mx-auto max-w-[1100px] px-4 py-12">
            <h2 className="text-[10px] font-semibold uppercase tracking-wider text-muted-2">
              What else it does
            </h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Feature
                icon={<Search className="h-4 w-4 text-accent" aria-hidden="true" />}
                title="Your own views"
                body="Star markets, save a set of filters under a name, and share your watchlist as a link."
              />
              <Feature
                icon={<Zap className="h-4 w-4 text-accent" aria-hidden="true" />}
                title="Large trades and other traders"
                body="See trades above $100 in the busiest markets as they happen. Follow a wallet to see its trades and positions."
              />
              <Feature
                icon={<Bell className="h-4 w-4 text-accent" aria-hidden="true" />}
                title="Notifications"
                body="While Auspex is open in a tab, it tells you when an order fills, a market settles or a price reaches the level you set."
              />
              <Feature
                icon={<KeyRound className="h-4 w-4 text-accent" aria-hidden="true" />}
                title="Keyboard shortcuts"
                body="Press / to search and ? for the full list."
              />
              <Feature
                icon={<ShieldCheck className="h-4 w-4 text-accent" aria-hidden="true" />}
                title="Your money stays yours"
                body="Your wallet signs every order, and the money stays in your Polymarket account. Auspex never holds funds or keys."
              />
              <Feature
                icon={<Sparkles className="h-4 w-4 text-accent" aria-hidden="true" />}
                title="Works on a phone"
                body="On small screens the tables turn into cards."
              />
            </div>
          </div>
        </section>

        {/* CTA strip */}
        <section className="border-t border-border">
          <div className="mx-auto max-w-[1100px] px-4 py-12 text-center">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
              Ready to look around?
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted">
              You don&apos;t need a wallet to use the screener.
            </p>
            <div className="mt-5 flex justify-center gap-3">
              <a
                href="/"
                className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-sm font-semibold text-background hover:bg-accent/90"
              >
                Browse the screener
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <a
                href="/api"
                className="inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-surface px-4 py-2 text-sm font-medium text-foreground hover:bg-surface-2"
              >
                Or use the JSON API
              </a>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}

function Step({
  index,
  icon,
  title,
  body,
}: {
  index: number;
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <div className="rounded-md border border-border bg-surface/40 p-4">
      <div className="flex items-center gap-2">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-accent/15 text-[11px] font-bold text-accent ring-1 ring-accent/30">
          {index}
        </span>
        {icon}
      </div>
      <h3 className="mt-2 text-[15px] font-semibold text-foreground">{title}</h3>
      <p className="mt-1 text-[13px] text-muted">{body}</p>
    </div>
  );
}

function Feature({
  icon,
  title,
  body,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <div className="rounded-md border border-border bg-background/40 p-4">
      <div className="flex items-center gap-2">
        {icon}
        <h3 className="text-[13px] font-semibold text-foreground">{title}</h3>
      </div>
      <p className="mt-1 text-[12px] text-muted">{body}</p>
    </div>
  );
}
