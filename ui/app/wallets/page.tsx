"use client";

import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { WalletSearch } from "@/components/WalletSearch";
import { WalletCard } from "@/components/WalletCard";
import { FollowedActivityFeed } from "@/components/FollowedActivityFeed";
import { useFollowedWallets } from "@/lib/useFollowedWallets";

export default function WalletsPage() {
  const { list } = useFollowedWallets();

  // Sort followed list most-recently-followed first.
  const sorted = [...list].sort(
    (a, b) => Date.parse(b.followedAt) - Date.parse(a.followedAt),
  );

  return (
    <>
      <TopNav active="wallets" />
      <main id="main" className="flex-1">
        <div className="mx-auto max-w-[1480px] px-4 py-6">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Wallets</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted">
              Look up any Polymarket trader. Paste their account address or
              ENS name to see their open positions, recent trades and realized
              profit. Follow a wallet to keep it on this page.
            </p>
          </div>

          <div className="mt-6 max-w-xl">
            <WalletSearch />
          </div>

          {sorted.length === 0 ? (
            <section className="mt-8 rounded-md border border-border bg-surface/40 p-6 text-[13px] text-muted">
              <p className="text-foreground/90 text-center">
                No followed wallets yet.
              </p>
              <p className="mt-1.5 text-center text-muted-2">
                Follow a trader to see here what they buy and sell.
              </p>
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <div className="rounded-md border border-border/60 bg-background/40 p-3 text-[12px]">
                  <div className="font-medium text-foreground">
                    Where to find wallet addresses
                  </div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-2">
                    <li>
                      The{" "}
                      <a href="/leaderboard" className="text-accent hover:underline">
                        leaderboard
                      </a>
                      , with the traders who made or traded the most.
                    </li>
                    <li>
                      A trader&apos;s profile page on Polymarket. The address is
                      in the link: polymarket.com/profile/0x…
                    </li>
                  </ul>
                </div>
                <div className="rounded-md border border-border/60 bg-background/40 p-3 text-[12px]">
                  <div className="font-medium text-foreground">
                    What you&apos;ll see
                  </div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-2">
                    <li>Their open positions at current prices.</li>
                    <li>
                      What they made or lost on their sales, and how many of
                      those made money.
                    </li>
                    <li>
                      On this page: the latest trades of everyone you follow.
                    </li>
                  </ul>
                </div>
              </div>
              <p className="mt-5 text-center text-[11px] text-muted-2">
                The wallets you follow are saved in this browser only.
              </p>
            </section>
          ) : (
            <>
              <div className="mt-8">
                <FollowedActivityFeed followed={sorted} />
              </div>
              <section className="mt-8">
                <h2 className="mb-3 text-[10px] font-semibold uppercase tracking-wider text-muted-2">
                  Followed · {sorted.length}
                </h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {sorted.map((w) => (
                    <WalletCard key={w.address} wallet={w} />
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
