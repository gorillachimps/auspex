import {
  fmtCoinPrice,
  fmtDay,
  fmtDeadlineDate,
  fmtEtMoment,
  fmtUSD,
} from "./format";
import type { TableRow } from "./types";

/** What decides a market, in a sentence or two. Follows Polymarket's own rules;
 *  markets whose rules the pipeline doesn't read get a pointer to them. */
export function summarizeRules(r: TableRow): string {
  const by = fmtDeadlineDate(r.endDate);
  const byDeadline = by ? ` by ${by}` : "";
  switch (r.family) {
    case "binance_price":
      if (!r.observation) break;
      return priceRule(r, byDeadline);
    case "up_down":
      return "Resolves Up if the 60-second average price from Chainlink at the end of the window is at or above the one at the start, otherwise Down.";
    case "fdv_after_launch": {
      if (r.thresholdValue == null) break;
      const token = r.project ? `${r.project}'s token` : "the token";
      const last = r.launchBy ? fmtDay(r.launchBy) : by;
      return (
        `Resolves YES if the fully diluted value of ${token} is ` +
        `${r.thresholdOp === "<=" ? "below" : "above"} ${fmtUSD(r.thresholdValue)} ` +
        "at 4:00 PM ET on the day after launch. No other moment counts." +
        (last ? ` Resolves NO if there is no launch by ${last}.` : "")
      );
    }
    case "token_launch":
      if (r.action === "launch" && r.project) {
        return `Resolves YES if ${r.project} launches a token that anyone can trade${byDeadline}. An announcement alone doesn't count.`;
      }
      if (r.action === "airdrop" && r.project) {
        return `Resolves YES if ${r.project} performs an airdrop of its token${byDeadline}.`;
      }
      break;
    case "public_sale":
      if (r.thresholdValue == null) break;
      return `Resolves YES if the public sale${r.project ? ` of ${r.project}` : ""} reaches ${fmtUSD(r.thresholdValue)}${byDeadline}.`;
    case "holdings_event":
      if (r.entity && r.action && r.asset) {
        return `Resolves YES if ${r.entity} is seen to ${r.action} any ${r.asset} on-chain${byDeadline}.`;
      }
      break;
    case "subjective":
      return `Decided on what credible news reports say${by ? `, with a deadline of ${by}` : ""}. There is no price or on-chain number to follow.`;
  }
  return `The exact rules are on Polymarket${by ? `. Deadline: ${by}` : ""}.`;
}

function priceRule(r: TableRow, byDeadline: string): string {
  const pair = r.pair ?? r.symbol ?? "the pair";
  const market = `Binance ${r.source === "binance_futures" ? "futures " : ""}${pair}`;
  const level = fmtCoinPrice(r.thresholdValue);
  if (r.observation === "close") {
    const range =
      r.thresholdOp === "between"
        ? `is at least ${level} and below ${fmtCoinPrice(r.thresholdUpper)}`
        : `is ${r.thresholdOp === "<=" ? "below" : "above"} ${level}`;
    const at = fmtEtMoment(r.endDate) ?? "the end of the market";
    return `Resolves YES if ${market} ${range} at ${at}. The price before that moment doesn't count.`;
  }
  return `Resolves YES as soon as ${market} trades at ${level} or ${r.thresholdOp === "<=" ? "lower" : "higher"}${byDeadline}.`;
}
