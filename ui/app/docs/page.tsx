import type { Metadata } from "next";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";

export const metadata: Metadata = {
  title: "Docs · Auspex",
  description:
    "What the Auspex screener shows for Polymarket's crypto markets: distance to the line, flip score, market types, fees and where the data comes from.",
};

export default function DocsPage() {
  return (
    <>
      <TopNav active="docs" />
      <main id="main" className="flex-1">
        <div className="mx-auto max-w-3xl px-4 py-10">
          <h1 className="text-3xl font-semibold tracking-tight">Docs</h1>
          <p className="mt-2 text-sm text-muted">
            What the numbers in the screener mean and where they come from. This
            is information, not financial advice.
          </p>

          <Section id="signal" title="What Auspex shows">
            <p>
              Every open crypto market on Polymarket, with its current odds.
              About a quarter of them settle on a Binance price, and they make up
              about half of all trading. For those, Auspex also follows the
              price itself and shows how far it is from the level that decides
              the market.
            </p>
            <p>
              Example: “Will Bitcoin reach $60,000 in December?” resolves YES as
              soon as Binance BTC/USDT trades at $60,000 before the month ends.
              With Bitcoin at $50,000, the Distance column shows ↑ 20%. You can
              compare that with the odds and decide whether they make sense.
            </p>
          </Section>

          <Section id="delta" title="Distance">
            <p>
              How far the price still has to move for YES, as a share of the
              current price.
            </p>
            <ul className="space-y-1">
              <li>
                <Term>↑ 5%</Term>: it has to rise 5%. <Term>↓ 5%</Term>: it has
                to fall 5%.
              </li>
              <li>
                <Term>above by 3%</Term>, <Term>below by 3%</Term> or{" "}
                <Term>in range</Term>: the price is on the YES side now, but only
                the price at the end counts, so this can still change.
              </li>
              <li>
                <Term>✓ triggered</Term>: the level was reached in a market where
                any touch counts. YES is decided, and Polymarket still has to pay
                it out.
              </li>
            </ul>
            <p>
              Two kinds of price market look alike. “Reach”, “hit” and “dip to”
              markets are decided by the first trade at the level. “Above” and
              “between” markets are decided by one price at a fixed moment,
              usually noon in New York. The market’s page says which kind it is.
            </p>
          </Section>

          <Section id="rc" title="Flip score">
            <p>
              0 to 100: how easily the outcome can still change. It says nothing
              about which side will win. It combines:
            </p>
            <ul className="space-y-1">
              <li>
                <Term>Distance (55%)</Term>: the closer the price is to the line,
                on either side, the higher the score.
              </li>
              <li>
                <Term>Time left (30%)</Term>: highest on the last day, lowest
                when the end is more than three months away.
              </li>
              <li>
                <Term>Volume (15%)</Term>: higher for markets with more trading.
              </li>
            </ul>
            <p>
              Only price markets have a score. Once a market is decided, the
              score is gone.
            </p>
          </Section>

          <Section id="families" title="Market types">
            <p>The chips above the table filter by type.</p>
            <dl className="space-y-3 text-sm">
              <Family
                label="Price"
                desc="A coin reaches a level, or is above, below or between levels at a set time. Auspex follows the Binance price these settle on."
              />
              <Family
                label="Up/Down"
                desc="Short markets on whether a coin is higher at the end of a window of minutes or hours. They settle on Chainlink’s average price, which Auspex doesn’t follow."
              />
              <Family
                label="Launch"
                desc="Whether a project launches a token, and what the token is worth a day later. There is no number to follow before the launch."
              />
              <Family
                label="Holdings"
                desc="Whether a known holder buys or sells, for example “MicroStrategy sells any Bitcoin”. Settled on what is seen on-chain or announced."
              />
              <Family
                label="Sale"
                desc="Whether a public token sale raises a certain amount."
              />
              <Family
                label="Subjective"
                desc="Decided on what credible news reports say."
              />
              <Family
                label="Other"
                desc="Everything whose rules Auspex can’t read automatically. The exact rules are on Polymarket."
              />
            </dl>
          </Section>

          <Section id="sources" title="Where the data comes from">
            <ul className="space-y-1">
              <li>
                <Term>Odds and order books</Term>: straight from Polymarket. The
                odds in the table refresh every minute, those of the busiest
                markets at once.
              </li>
              <li>
                <Term>Coin prices</Term>: Binance, refreshed every minute.
              </li>
              <li>
                <Term>The list of markets</Term>: read from Polymarket several
                times a day. A new market usually appears within a few hours,
                sometimes only the next day.
              </li>
              <li>
                <Term>Levels and rules</Term>: read automatically from each
                market’s own rules text. Mistakes are possible, so check the
                rules on Polymarket before a large trade.
              </li>
            </ul>
            <p>
              The same data is available as JSON, free and without a key:{" "}
              <a href="/api" className="text-accent hover:underline">
                API
              </a>
              .
            </p>
          </Section>

          <Section id="trading" title="Trading and fees">
            <p>
              You need a wallet such as MetaMask, Coinbase Wallet or Rainbow, and
              the Polymarket account that belongs to it. Auspex finds the account
              when you connect. Polymarket accounts that sign in with email or
              Google can’t trade here.
            </p>
            <p>
              A market order fills at the prices in the order book right away.
              Prices can move while you sign, so the form also shows the highest
              price you may pay, or the lowest you may get. Whatever can’t be
              filled within that limit is dropped. A limit order waits until
              someone accepts your price.
            </p>
            <p>
              Auspex charges nothing. Polymarket charges a fee on orders that
              fill right away: shares × rate × price × (1 − price). The rate is
              1% for most crypto markets and 5% for some. 100 shares at 50 cents
              cost $50 plus a fee of $0.25 at the 1% rate. Orders that wait in the
              book pay nothing.
            </p>
            <p>
              Your wallet signs every order and your money stays in your
              Polymarket account. That account works the same on polymarket.com.
            </p>
          </Section>

          <Section id="disclaimer" title="Risk">
            <p className="text-muted">
              Prediction markets involve real money and you can lose all of it.
              Only place orders you understand and can afford to lose. Nothing on
              this site is investment advice.
            </p>
          </Section>
        </div>
      </main>
      <Footer />
    </>
  );
}

function Term({ children }: { children: React.ReactNode }) {
  return <strong className="font-medium text-foreground">{children}</strong>;
}

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="mt-10 scroll-mt-20">
      <h2 className="text-lg font-semibold tracking-tight">
        <a href={`#${id}`} className="hover:text-accent">
          {title}
        </a>
      </h2>
      <div className="mt-2 space-y-3 text-sm leading-relaxed text-foreground/85">
        {children}
      </div>
    </section>
  );
}

function Family({ label, desc }: { label: string; desc: string }) {
  return (
    <div className="grid grid-cols-[88px_1fr] gap-3 rounded-md border border-border/60 bg-surface/30 px-3 py-2 sm:grid-cols-[120px_1fr]">
      <dt className="text-foreground">{label}</dt>
      <dd className="text-muted">{desc}</dd>
    </div>
  );
}
