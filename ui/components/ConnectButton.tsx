"use client";

import {
  Wallet,
  ChevronDown,
  LogOut,
  Settings,
  AlertTriangle,
  ArrowDownToLine,
  Loader2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { usePrivy, useWallets } from "@privy-io/react-auth";
import { isPrivyConfigured } from "@/lib/env-client";
import { useClobSession } from "@/lib/useClobSession";
import { AddFundsDialog } from "./AddFundsDialog";
import { DepositWalletDialog } from "./DepositWalletDialog";
import {
  OPEN_DEPOSIT_DIALOG_EVENT,
  OPEN_FUNDS_DIALOG_EVENT,
} from "@/lib/depositDialog";
import { cn } from "@/lib/cn";

function shortAddress(a?: string) {
  if (!a) return "";
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

export function ConnectButton() {
  if (!isPrivyConfigured) return <ConnectButtonDisabled />;
  return <ConnectButtonInner />;
}

function ConnectButtonDisabled() {
  return (
    <span
      className="rounded-md border border-border-strong bg-surface px-3 py-1.5 text-[13px] font-medium text-muted-2 opacity-60"
      title="Wallet connect isn't enabled on this deploy"
    >
      Sign in
    </span>
  );
}

function ConnectButtonInner() {
  const { ready, authenticated, login, logout, user } = usePrivy();
  const { wallets } = useWallets();
  const session = useClobSession();
  const eoa = wallets[0]?.address as `0x${string}` | undefined;

  const funder = session.funderAddress;

  const [menuOpen, setMenuOpen] = useState(false);
  const [dialog, setDialog] = useState<"account" | "funds" | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    if (!menuOpen) return;
    function onClick(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setMenuOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // The rest of the app opens these dialogs through lib/depositDialog. Without a
  // wallet, connecting one comes first; without a Polymarket account, linking
  // one comes before adding funds.
  useEffect(() => {
    function open(which: "account" | "funds") {
      if (!authenticated) {
        login();
        return;
      }
      setMenuOpen(false);
      setDialog(which === "funds" && !funder ? "account" : which);
    }
    const onAccount = () => open("account");
    const onFunds = () => open("funds");
    window.addEventListener(OPEN_DEPOSIT_DIALOG_EVENT, onAccount);
    window.addEventListener(OPEN_FUNDS_DIALOG_EVENT, onFunds);
    return () => {
      window.removeEventListener(OPEN_DEPOSIT_DIALOG_EVENT, onAccount);
      window.removeEventListener(OPEN_FUNDS_DIALOG_EVENT, onFunds);
    };
  }, [authenticated, login, funder]);

  if (!ready) {
    return (
      <span
        className="inline-flex items-center gap-2 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-[13px] text-muted"
        aria-label="Auth loading"
      >
        <span className="h-2 w-2 animate-pulse rounded-full bg-muted-2" />
        …
      </span>
    );
  }

  if (!authenticated) {
    return (
      <button
        type="button"
        onClick={() => login()}
        className="inline-flex items-center gap-1.5 rounded-md border border-accent/40 bg-accent/15 px-3 py-1.5 text-[13px] font-medium text-accent hover:bg-accent/25"
      >
        <Wallet className="h-3.5 w-3.5" />
        Connect wallet
      </button>
    );
  }

  const needsFunder = !funder;
  const isLinking = session.status === "linking";
  const isDeriving = session.status === "deriving";
  const sessionErrored = session.status === "error";

  let leftBadge: React.ReactNode;
  let borderClass: string;
  let textClass: string;
  if (isLinking) {
    leftBadge = (
      <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" aria-hidden="true" />
    );
    borderClass = "border-accent/40";
    textClass = "text-accent";
  } else if (isDeriving) {
    leftBadge = (
      <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" aria-hidden="true" />
    );
    borderClass = "border-accent/40";
    textClass = "text-accent";
  } else if (sessionErrored) {
    leftBadge = (
      <AlertTriangle className="h-3.5 w-3.5 text-rose-300" aria-hidden="true" />
    );
    borderClass = "border-rose-400/40";
    textClass = "text-rose-200";
  } else if (needsFunder) {
    leftBadge = (
      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
    );
    borderClass = "border-amber-400/40";
    textClass = "text-amber-200";
  } else {
    leftBadge = (
      <span
        aria-hidden="true"
        className="h-2 w-2 rounded-full bg-emerald-400"
      />
    );
    borderClass = "border-border-strong";
    textClass = "text-foreground";
  }

  return (
    <>
      <div ref={wrapRef} className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-busy={isDeriving || isLinking}
          title={
            isLinking
              ? "Finding your Polymarket account on-chain…"
              : isDeriving
                ? "Authenticating with Polymarket… please sign the prompt in your wallet"
                : sessionErrored
                  ? `Auth error: ${session.error ?? "unknown"}`
                  : undefined
          }
          className={cn(
            "inline-flex items-center gap-2 rounded-md border bg-surface px-2.5 py-1.5 text-[13px] font-medium hover:bg-surface-2",
            borderClass,
            textClass,
          )}
        >
          {leftBadge}
          <span className="font-mono text-[12px]">
            {isLinking
              ? "Linking…"
              : isDeriving
                ? "Authorizing…"
                : shortAddress(eoa)}
          </span>
          <ChevronDown className="h-3 w-3 text-muted-2" aria-hidden="true" />
        </button>

        {menuOpen ? (
          <div
            role="menu"
            className="absolute right-0 top-full z-40 mt-1 w-72 overflow-hidden rounded-md border border-border-strong bg-surface text-[13px] shadow-2xl"
          >
            <div className="border-b border-border px-3 py-2">
              <div className="text-[10px] uppercase tracking-wider text-muted-2">
                Wallet
              </div>
              <div
                className="break-all font-mono text-[11px] leading-relaxed text-foreground"
                title={eoa}
              >
                {eoa}
              </div>
            </div>
            <div className="border-b border-border px-3 py-2">
              <div className="text-[10px] uppercase tracking-wider text-muted-2">
                Polymarket account
              </div>
              {funder ? (
                <div
                  className="break-all font-mono text-[11px] leading-relaxed text-foreground"
                  title={funder}
                >
                  {funder}
                </div>
              ) : (
                <div className="text-[12px] text-amber-300">
                  Not connected — needed to place bets
                </div>
              )}
            </div>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                setDialog("account");
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-surface-2"
            >
              <Settings className="h-3.5 w-3.5 text-muted-2" />
              {funder ? "Change Polymarket account" : "Connect Polymarket account"}
            </button>
            {funder ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  setDialog("funds");
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-surface-2"
              >
                <ArrowDownToLine className="h-3.5 w-3.5 text-muted-2" />
                Add funds
              </button>
            ) : null}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                logout();
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-surface-2"
            >
              <LogOut className="h-3.5 w-3.5 text-muted-2" />
              Disconnect
            </button>
            {user?.email?.address ? (
              <div className="border-t border-border px-3 py-1.5 text-[10px] text-muted-2">
                {user.email.address}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {dialog === "account" && eoa ? (
        <DepositWalletDialog
          eoa={eoa}
          current={funder}
          onClose={() => setDialog(null)}
          onAddFunds={() => setDialog("funds")}
        />
      ) : null}
      {dialog === "funds" ? (
        <AddFundsDialog onClose={() => setDialog(null)} />
      ) : null}
    </>
  );
}
