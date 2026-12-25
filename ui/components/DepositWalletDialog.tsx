"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Loader2, RefreshCw, UserPlus } from "lucide-react";
import type { Address } from "viem";
import { cn } from "@/lib/cn";
import { fmtUSD } from "@/lib/format";
import {
  findAccounts,
  type AccountLookup,
  type PolymarketAccount,
} from "@/lib/polymarketAccounts";
import { writeFunderAddress } from "@/lib/polymarket";
import { shortAddress } from "@/lib/resolveWallet";
import { Dialog } from "./ui/Dialog";

/** How often to look for an account the user is creating on Polymarket. */
const POLL_MS = 5_000;
/** Accounts with less than this can't place an order. */
const MIN_ORDER_USD = 1;

type Props = {
  eoa: Address;
  current: Address | null;
  onClose: () => void;
  /** The user picked an account that needs money first. */
  onAddFunds: () => void;
};

/**
 * Links the connected wallet to a Polymarket account it owns. The accounts are
 * found from the wallet's address, so there is nothing to paste, and only an
 * account this wallet controls can be linked. For someone without one it sends
 * them to Polymarket and picks up the new account as soon as it exists.
 *
 * Auspex must not create the account itself: Polymarket's site wouldn't
 * recognise it, and money sent there would be stuck.
 */
export function DepositWalletDialog({
  eoa,
  current,
  onClose,
  onAddFunds,
}: Props) {
  /** Null while looking. */
  const [lookup, setLookup] = useState<AccountLookup | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);
  const [picked, setPicked] = useState<Address | null>(current);

  useEffect(() => {
    let cancelled = false;
    setLookup(null);
    findAccounts(eoa)
      .catch((): AccountLookup => ({ status: "unavailable" }))
      .then((result) => {
        if (!cancelled) setLookup(result);
      });
    return () => {
      cancelled = true;
    };
  }, [eoa, attempt]);

  // While the user creates an account in another tab, look every few seconds
  // and at the moment they come back.
  const waiting = creating && lookup != null && lookup.status !== "found";
  useEffect(() => {
    if (!waiting) return;
    let cancelled = false;
    let running = false;
    async function look() {
      if (running) return;
      running = true;
      const result = await findAccounts(eoa).catch(() => null);
      running = false;
      if (!cancelled && result?.status === "found") setLookup(result);
    }
    const timer = setInterval(look, POLL_MS);
    window.addEventListener("focus", look);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener("focus", look);
    };
  }, [waiting, eoa]);

  const accounts = lookup?.status === "found" ? lookup.accounts : [];
  const choice =
    accounts.find((a) => a.address.toLowerCase() === picked?.toLowerCase()) ??
    accounts[0];
  const needsFunds =
    choice?.cashUsd != null && choice.cashUsd < MIN_ORDER_USD;

  function link(account: PolymarketAccount) {
    writeFunderAddress(eoa, account.address);
    onClose();
  }

  return (
    <Dialog
      title={
        accounts.length > 1
          ? "Choose your Polymarket account"
          : "Your Polymarket account"
      }
      intro="Auspex places your orders on Polymarket. Your money stays in your own Polymarket account."
      onClose={onClose}
    >
      {lookup == null ? (
        <p className="mt-4 flex items-center gap-2 rounded-md border border-border bg-background/40 px-3 py-3 text-[12px] text-muted">
          <Loader2
            className="h-4 w-4 animate-spin text-accent"
            aria-hidden="true"
          />
          Looking for your Polymarket account…
        </p>
      ) : null}

      {accounts.length > 0 && choice ? (
        <>
          <div
            className="mt-4 flex flex-col gap-2"
            role={accounts.length > 1 ? "radiogroup" : undefined}
            aria-label={accounts.length > 1 ? "Polymarket accounts" : undefined}
          >
            {accounts.map((a) => (
              <AccountRow
                key={a.address}
                account={a}
                selected={a === choice}
                onPick={
                  accounts.length > 1 ? () => setPicked(a.address) : undefined
                }
              />
            ))}
          </div>
          {accounts.length === 1 &&
          lookup?.status === "found" &&
          !lookup.certain ? (
            <p className="mt-2 text-[12px] leading-relaxed text-amber-200">
              This wallet may have another Polymarket account. Check that this
              is the address your Polymarket profile shows.
            </p>
          ) : null}
          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            {needsFunds ? (
              <button
                type="button"
                onClick={() => {
                  writeFunderAddress(eoa, choice.address);
                  onAddFunds();
                }}
                className="rounded-md border border-border-strong bg-surface px-3 py-1.5 text-[13px] font-medium text-foreground hover:bg-surface-2"
              >
                Add funds
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => link(choice)}
              className="rounded-md border border-accent/40 bg-accent/15 px-3 py-1.5 text-[13px] font-semibold text-accent hover:bg-accent/25"
            >
              {current ? "Use this account" : "Start trading"}
            </button>
          </div>
        </>
      ) : null}

      {lookup?.status === "none" ? (
        <div className="mt-4 rounded-md border border-border bg-background/40 p-3 text-[12px] leading-relaxed text-muted">
          <p className="text-[13px] font-medium text-foreground">
            This wallet has no Polymarket account yet
          </p>
          <p className="mt-1">
            Creating one is free and takes about a minute. Sign in there with
            this same wallet ({shortAddress(eoa)}), then come back to this tab.
          </p>
          <button
            type="button"
            onClick={() => {
              setCreating(true);
              window.open(
                "https://polymarket.com",
                "_blank",
                "noopener,noreferrer",
              );
            }}
            className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-accent/40 bg-accent/15 px-3 py-2 text-[13px] font-semibold text-accent hover:bg-accent/25"
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            Create my free account
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </button>
          {creating ? (
            <p
              className="mt-2.5 flex items-center gap-2 text-[11px] text-accent"
              role="status"
            >
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              Waiting for your new account. It will appear here.
            </p>
          ) : null}
          <p className="mt-3 border-t border-border pt-3 text-[11px] text-muted-2">
            Already have an account? Connect the wallet you use on Polymarket.
            Accounts opened there with an email or Google login can&apos;t be
            linked here yet.
          </p>
        </div>
      ) : null}

      {lookup?.status === "unavailable" ? (
        <div
          className="mt-4 flex items-start justify-between gap-3 rounded-md border border-amber-400/30 bg-amber-500/5 px-3 py-3 text-[12px] text-amber-200"
          role="alert"
        >
          <span>
            Your account couldn&apos;t be checked right now. Nothing was
            changed.
          </span>
          <button
            type="button"
            onClick={() => setAttempt((n) => n + 1)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-amber-300/50 bg-amber-400/20 px-3 py-1.5 font-semibold text-amber-100 hover:bg-amber-400/30"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            Try again
          </button>
        </div>
      ) : null}
    </Dialog>
  );
}

function AccountRow({
  account,
  selected,
  onPick,
}: {
  account: PolymarketAccount;
  selected: boolean;
  /** Left out when there is nothing to choose between. */
  onPick?: () => void;
}) {
  const { cashUsd, positionsUsd } = account;
  const body = (
    <>
      <span className="font-mono text-[12px] text-foreground">
        {shortAddress(account.address)}
      </span>
      <span className="ml-auto text-right text-[12px]">
        {cashUsd == null ? (
          <span className="text-muted-2">Balance unknown</span>
        ) : (
          <>
            <span className="tabular text-foreground">{fmtUSD(cashUsd)}</span>{" "}
            <span className="text-muted-2">to trade with</span>
            {positionsUsd != null && positionsUsd >= 0.01 ? (
              <span className="block text-[11px] text-muted-2">
                {fmtUSD(positionsUsd)} in positions
              </span>
            ) : null}
          </>
        )}
      </span>
    </>
  );
  const box = "flex w-full items-center gap-3 rounded-md border px-3 py-3";
  if (!onPick) {
    return (
      <div className={cn(box, "border-accent/40 bg-accent/10")}>{body}</div>
    );
  }
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onPick}
      className={cn(
        box,
        "text-left",
        selected
          ? "border-accent/60 bg-accent/10"
          : "border-border-strong hover:bg-surface-2",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "h-3 w-3 shrink-0 rounded-full border",
          selected ? "border-accent bg-accent" : "border-muted-2",
        )}
      />
      {body}
    </button>
  );
}
