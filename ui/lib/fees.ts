// Polymarket's taker fee. Auspex adds nothing on top: its builder code is set to
// 0% for makers and takers.
//
//   fee = shares × rate × price × (1 − price)
//
// Only the side that takes liquidity pays it. On a buy it is charged on top of
// the amount spent on shares; on a sell it comes out of the proceeds.
// https://docs.polymarket.com/trading/fees

/** Rate of nearly all crypto markets. Used when a row carries no rate. */
export const DEFAULT_TAKER_FEE_RATE = 0.01;

export function takerFeeUsd(
  shares: number,
  price: number,
  rate: number,
): number {
  if (!(shares > 0) || !(price > 0) || !(price < 1) || !(rate > 0)) return 0;
  return shares * rate * price * (1 - price);
}

/**
 * The largest market buy (whole cents) that a balance can pay for, fee
 * included. The fee per dollar spent is rate × (1 − price), highest at the best
 * ask, so using that price for the whole order never leaves too little.
 */
export function maxBuyUsd(
  balanceUsd: number,
  bestAsk: number | null,
  rate: number,
): number {
  if (!(balanceUsd > 0)) return 0;
  const price = bestAsk != null && bestAsk > 0 && bestAsk < 1 ? bestAsk : 0;
  const spend = balanceUsd / (1 + Math.max(rate, 0) * (1 - price));
  return Math.floor(spend * 100 + 1e-9) / 100;
}
