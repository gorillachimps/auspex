"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { stageOf, type Position } from "./dataApi";
import { fmtUSD } from "./format";
import { parseBookInfo, readBookToSign } from "./marketInfo";
import { estimateMarketFill, sellsFarBelow, sortLevels } from "./orderBook";
import {
  describeReply,
  explainOrderError,
  floorCents,
  wasDeclined,
} from "./orderRules";
import { OrderUnconfirmed, placeMarketOrder, Side } from "./polymarket";
import { canClaim, claimableUsd, claimPositions } from "./redeem";
import { notifyBalanceChanged, notifyOrderSent } from "./useBalanceAllowance";
import { useCanRelay } from "./useCanRelay";
import { useClobSession } from "./useClobSession";

/** What buyers pay for a position right now. */
export type Offer = {
  position: Position;
  /** Shares they take, and the dollars for them before any fee. */
  shares: number;
  usd: number;
};

export type PositionActions = {
  /** Token IDs of the positions being sold or claimed right now. */
  busy: Set<string>;
  /** False while the user isn't signed in to Polymarket, or a sale of all
   *  positions is running. */
  canSell: boolean;
  sell: (p: Position) => void;
  sellAll: (positions: Position[]) => void;
  /** How far a sale of all positions has come. Null when none is running. */
  sellingAll: { done: number; total: number } | null;
  /** A sale that waits for an answer, because buyers pay much less than the
   *  value the portfolio shows. */
  lowOffer: Offer | null;
  answerLowOffer: (sell: boolean) => void;
  /** Null when this wallet has to claim its winnings on polymarket.com. */
  claim: ((positions: Position[]) => void) | null;
  claiming: boolean;
};

type SaleResult =
  | "sold"
  | "held"
  | "nobuyer"
  | "low"
  | "unconfirmed"
  | "declined"
  | "failed";

function openTab(url: string) {
  window.open(url, "_blank", "noopener,noreferrer");
}

/** Selling positions at the market price and claiming settled ones. */
export function usePositionActions(refresh: () => void): PositionActions {
  const session = useClobSession();
  const { client, walletClient, signerAddress, funderAddress } = session;
  const canRelay = useCanRelay(signerAddress);
  const [busy, setBusy] = useState<Set<string>>(() => new Set());
  const [sellingAll, setSellingAll] =
    useState<PositionActions["sellingAll"]>(null);
  const [lowOffer, setLowOffer] = useState<Offer | null>(null);
  const asking = useRef(false);
  const [claiming, setClaiming] = useState(false);

  // The answer to a question about one account must not sell from another.
  useEffect(() => {
    asking.current = false;
    setLowOffer(null);
  }, [funderAddress]);

  function mark(positions: Position[], on: boolean) {
    setBusy((prev) => {
      const next = new Set(prev);
      for (const p of positions) {
        if (on) next.add(p.asset);
        else next.delete(p.asset);
      }
      return next;
    });
  }

  /**
   * Sells everything held of one position. When buyers pay much less than
   * `expectedUsd`, it sells nothing and passes their offer to `ask`, if given.
   */
  async function sellOne(
    p: Position,
    expectedUsd: number,
    ask?: (offer: Offer) => boolean,
  ): Promise<SaleResult> {
    if (!client || stageOf(p) !== "open" || busy.has(p.asset)) return "failed";
    mark([p], true);
    const amount = floorCents(p.size);
    const what = `${amount.toFixed(2)} ${p.outcome} shares`;
    const about = { description: p.title };
    const id = toast.loading(`Checking what buyers pay for ${what}.`, about);
    try {
      const book = await readBookToSign(p.asset);
      const info = parseBookInfo(book);
      const fill = estimateMarketFill({
        side: "sell",
        amount,
        asks: [],
        bids: sortLevels(book.bids, "bids"),
        mid: null,
      });
      if (fill.worstPrice == null) {
        toast.error(
          "Nobody is buying these shares at the moment, so nothing was sold.",
          { ...about, id, duration: 8000 },
        );
        return "nobuyer";
      }
      if (sellsFarBelow(fill.usdc, expectedUsd)) {
        const offer = { position: p, shares: fill.shares, usd: fill.usdc };
        if (!ask || ask(offer)) toast.dismiss(id);
        else {
          toast.info(
            `Not sold: buyers pay only about ${fmtUSD(offer.usd)} for ${what}. Press Close again if you want to sell at that price.`,
            { ...about, id, duration: 15_000 },
          );
        }
        return "low";
      }
      toast.loading(`Selling ${what}. Confirm it in your wallet.`, {
        ...about,
        id,
      });
      const reply = await placeMarketOrder({
        client,
        tokenID: p.asset,
        version: info.version,
        tick: info.tickSize,
        negRisk: info.negRisk ?? undefined,
        amount,
        side: Side.SELL,
        worstPrice: fill.worstPrice,
      });
      notifyOrderSent();
      const { tone, text } = describeReply(reply, {
        side: "sell",
        mode: "market",
        outcome: p.outcome,
        amount,
      });
      toast[tone](text, { ...about, id, duration: 8000 });
      if (reply.outcome === "nothing") return "nobuyer";
      return reply.outcome === "held" ? "held" : "sold";
    } catch (e) {
      const message = (e as Error).message ?? "";
      if (e instanceof OrderUnconfirmed) {
        notifyOrderSent();
        toast.warning(message, { ...about, id, duration: 30_000 });
        return "unconfirmed";
      }
      toast.error(`Not sold. ${explainOrderError(message)}`, {
        ...about,
        id,
        duration: 9000,
      });
      return wasDeclined(message) ? "declined" : "failed";
    } finally {
      mark([p], false);
    }
  }

  /** Asks about a low offer, unless such a question is open already. Another
   *  one in its place would get the answer meant for the first. */
  function askAbout(offer: Offer): boolean {
    if (asking.current) return false;
    asking.current = true;
    setLowOffer(offer);
    return true;
  }

  function answerLowOffer(sell: boolean) {
    asking.current = false;
    setLowOffer(null);
    // The offer can drop again while the user reads the question. This asks
    // once more if it did.
    if (sell && lowOffer) sellOne(lowOffer.position, lowOffer.usd, askAbout);
  }

  /** One after the other: each needs a signature, and Polymarket limits how
   *  many orders an account can send at once. Declining one stops the rest. */
  async function sellAll(positions: Position[]) {
    // Leaves out the ones that are being closed on their own already.
    const list = positions.filter(
      (p) => stageOf(p) === "open" && !busy.has(p.asset),
    );
    if (!client || sellingAll || list.length === 0) return;
    const results: SaleResult[] = [];
    setSellingAll({ done: 0, total: list.length });
    for (const p of list) {
      results.push(await sellOne(p, p.currentValue));
      if (results.at(-1) === "declined") break;
      setSellingAll({ done: results.length, total: list.length });
    }
    setSellingAll(null);

    const count = (r: SaleResult) => results.filter((x) => x === r).length;
    const low = count("low");
    const parts = [
      `${count("sold")} of ${list.length} positions sold.`,
      count("held") > 0 && `${count("held")} accepted, but not filled yet.`,
      count("nobuyer") > 0 && `${count("nobuyer")} found no buyer.`,
      low > 0 &&
        `${low} kept, because buyers pay much less than the value shown. Close ${low === 1 ? "it on its own" : "them one at a time"} to sell anyway.`,
      count("unconfirmed") > 0 &&
        `${count("unconfirmed")} not confirmed by Polymarket.`,
      count("failed") > 0 && `${count("failed")} failed.`,
      count("declined") > 0 && "Stopped, because you declined one.",
    ].filter(Boolean);
    const show =
      count("sold") === list.length ? toast.success : toast.warning;
    show(parts.join(" "), { duration: 12_000 });
  }

  async function claim(positions: Position[]) {
    const list = positions.filter(canClaim);
    if (list.length === 0 || claiming) return;
    if (!walletClient || !signerAddress || !funderAddress) {
      toast.error("Your wallet isn't ready yet. Try again in a moment.");
      return;
    }
    const id = toast.loading(
      `Claiming ${fmtUSD(claimableUsd(list))}. Confirm it in your wallet.`,
    );
    setClaiming(true);
    mark(list, true);
    try {
      const { hash, paid } = await claimPositions({
        walletClient,
        owner: signerAddress,
        account: funderAddress,
        positions: list,
      });
      if (hash) {
        toast.success(
          `${fmtUSD(claimableUsd(paid))} is in your Polymarket account.`,
          {
            id,
            duration: 8000,
            action: {
              label: "View transaction",
              onClick: () => openTab(`https://polygonscan.com/tx/${hash}`),
            },
          },
        );
      } else {
        toast.info(
          "This has been paid out already. Polymarket's list of positions takes a moment to follow.",
          { id, duration: 8000 },
        );
      }
      notifyBalanceChanged();
      refresh();
      // Polymarket's own data follows the chain with a short delay.
      setTimeout(refresh, 12_000);
    } catch (e) {
      toast.error(
        `Not claimed. ${explainOrderError((e as Error).message ?? "")}`,
        {
          id,
          duration: 9000,
          action: {
            label: "Open Polymarket",
            onClick: () => openTab("https://polymarket.com/portfolio"),
          },
        },
      );
    } finally {
      setClaiming(false);
      mark(list, false);
    }
  }

  return {
    busy,
    canSell: client != null && sellingAll == null,
    sell: (p) => sellOne(p, p.currentValue, askAbout),
    sellAll,
    sellingAll,
    lowOffer,
    answerLowOffer,
    claim: canRelay ? claim : null,
    claiming,
  };
}
