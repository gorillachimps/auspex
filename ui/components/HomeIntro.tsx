/** Headline of the home page. Also part of the server-rendered first view. */
export function HomeIntro() {
  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">
        Crypto bets, sorted by signal.
      </h1>
      <p className="mt-1 max-w-2xl text-sm text-muted">
        Every open crypto market on Polymarket. For the ones that settle on a
        Binance price, we follow that price and show how far it is from the
        level that decides them. Click a column to sort: closest to the line,
        closing soonest, most traded.
      </p>
    </>
  );
}
