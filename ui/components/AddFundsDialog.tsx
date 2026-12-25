"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, ExternalLink, Loader2 } from "lucide-react";
import { erc20Abi, formatUnits, parseUnits, type Address } from "viem";
import { polygon } from "viem/chains";
import { useReadContract, useSwitchChain, useWriteContract } from "wagmi";
import { cn } from "@/lib/cn";
import { PUSD } from "@/lib/contracts";
import {
  depositKey,
  fetchDepositAddresses,
  fetchDeposits,
  fetchNetworks,
  type Deposit,
  type DepositAddresses,
  type DepositNetwork,
} from "@/lib/deposit";
import { BUILDER_CODE, refreshBalanceAllowance } from "@/lib/polymarket";
import { shortAddress } from "@/lib/resolveWallet";
import { track } from "@/lib/track";
import {
  fmtCollateral,
  notifyBalanceChanged,
  useBalanceAllowance,
} from "@/lib/useBalanceAllowance";
import { useClobSession } from "@/lib/useClobSession";
import { OnrampButton } from "./OnrampButton";
import { Dialog } from "./ui/Dialog";

/** Polymarket asks for no more than one status request every ten seconds. */
const STATUS_POLL_MS = 10_000;
const USDC_DECIMALS = 6;
/** Polymarket suggests other routes for larger transfers between networks. */
const LARGE_DEPOSIT_USD = 50_000;

/**
 * Adds money to the linked Polymarket account through Polymarket's deposit
 * addresses. The user sends to the address from any wallet or exchange, or
 * sends USDC straight from the connected wallet. Either way it arrives as
 * pUSD, which orders are paid with.
 */
export function AddFundsDialog({ onClose }: { onClose: () => void }) {
  const session = useClobSession();
  const account = session.funderAddress;
  // Money sent to an account that doesn't exist on Polygon would be stuck.
  const confirmed = session.funderDeployed === true;

  const [networks, setNetworks] = useState<DepositNetwork[] | null>(null);
  const [addresses, setAddresses] = useState<DepositAddresses | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [chainId, setChainId] = useState<string | null>(null);

  useEffect(() => {
    if (!account || !confirmed) return;
    let cancelled = false;
    setAddresses(null);
    setFailed(false);
    Promise.all([fetchNetworks(), fetchDepositAddresses(account, BUILDER_CODE)])
      .then(([list, given]) => {
        if (cancelled) return;
        setNetworks(list);
        setAddresses(given);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [account, confirmed, attempt]);

  const usable = useMemo(
    () => (networks ?? []).filter((n) => addresses?.[n.kind]),
    [networks, addresses],
  );
  const network = usable.find((n) => n.chainId === chainId) ?? usable[0];
  const address = network ? addresses?.[network.kind] : undefined;
  const deposit = useDepositStatus(address, session.client);
  const balance = useBalanceAllowance(session.client);

  return (
    <Dialog
      title="Add funds"
      intro={
        account
          ? `Send money from any network below. It arrives in your Polymarket account ${shortAddress(account)} as pUSD, the dollar token orders are paid with.`
          : undefined
      }
      initialFocus="select, button"
      onClose={onClose}
    >
      {!account || !confirmed ? (
        <Note>
          {!account
            ? "Link your Polymarket account first."
            : session.funderDeployed === false
              ? "This account doesn't exist on Polygon yet. Finish creating it on Polymarket, then come back."
              : "Checking your account…"}
        </Note>
      ) : failed ? (
        <Note>
          Polymarket&apos;s deposit service didn&apos;t answer.{" "}
          <button
            type="button"
            onClick={() => setAttempt((n) => n + 1)}
            className="font-semibold text-accent hover:underline"
          >
            Try again
          </button>
        </Note>
      ) : !addresses || !network || !address ? (
        <Note busy>Getting your deposit address…</Note>
      ) : (
        <>
          <label className="mt-4 flex flex-col gap-1">
            <span className="text-[11px] text-muted">Send from</span>
            <select
              value={network.chainId}
              onChange={(e) => setChainId(e.target.value)}
              className="w-full rounded-md border border-border-strong bg-background px-3 py-2 text-[13px] text-foreground focus:outline-none focus:ring-2 focus:ring-accent/40"
            >
              {usable.map((n) => (
                <option key={n.chainId} value={n.chainId}>
                  {n.name}
                </option>
              ))}
            </select>
          </label>

          <DepositAddress address={address} network={network} />

          {network.usdc && session.signerAddress ? (
            <SendUsdc
              key={network.chainId}
              network={network}
              usdc={network.usdc}
              from={session.signerAddress}
              to={address as Address}
            />
          ) : null}

          {network.kind === "evm" ? (
            <OnrampButton toAddress={address as Address} className="mt-3" />
          ) : null}

          <div className="mt-4 border-t border-border pt-3 text-[12px]">
            <DepositProgress deposit={deposit} />
            {balance.balance != null ? (
              <p className="mt-1 text-muted">
                Ready to trade with:{" "}
                <span className="tabular text-foreground">
                  {fmtCollateral(balance.balance)}
                </span>
              </p>
            ) : null}
          </div>

          <p className="mt-3 text-[11px] text-muted-2">
            Your network or token isn&apos;t listed, or you&apos;re moving more
            than ${LARGE_DEPOSIT_USD.toLocaleString("en-US")}?{" "}
            <a
              href={`https://jumper.exchange/?${new URLSearchParams({
                toChain: String(polygon.id),
                toToken: PUSD,
                toAddress: account,
              })}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted hover:text-foreground hover:underline"
            >
              Use Jumper
            </a>
            . Your account is filled in as the destination.
          </p>
        </>
      )}
    </Dialog>
  );
}

function Note({
  busy,
  children,
}: {
  busy?: boolean;
  children: React.ReactNode;
}) {
  return (
    <p
      role="status"
      className="mt-4 flex items-center gap-2 rounded-md border border-border bg-background/40 px-3 py-3 text-[12px] text-muted"
    >
      {busy ? (
        <Loader2
          className="h-4 w-4 shrink-0 animate-spin text-accent"
          aria-hidden="true"
        />
      ) : null}
      <span>{children}</span>
    </p>
  );
}

function DepositAddress({
  address,
  network,
}: {
  address: string;
  network: DepositNetwork;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);

  const shown = network.tokens.slice(0, 5);
  const more = network.tokens.length - shown.length;
  return (
    <div className="mt-3">
      <div className="text-[11px] text-muted">
        Your {network.name} deposit address
      </div>
      <div className="mt-1 flex items-start gap-2 rounded-md border border-border-strong bg-background px-3 py-2">
        <code className="min-w-0 flex-1 break-all font-mono text-[12px] leading-relaxed text-foreground">
          {address}
        </code>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText(address).then(
              () => {
                setCopied(true);
                track("deposit_address_copied", { network: network.name });
              },
              () => {}, // the address can still be selected by hand
            );
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded px-2 py-0.5 text-[12px] font-semibold text-accent hover:bg-accent/15"
        >
          {copied ? (
            <Check className="h-3 w-3" aria-hidden="true" />
          ) : (
            <Copy className="h-3 w-3" aria-hidden="true" />
          )}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="mt-1.5 text-[12px] text-muted">
        Send at least ${network.minUsd} in{" "}
        <span title={network.tokens.join(", ")} className="text-foreground">
          {shown.join(", ")}
          {more > 0 ? ` or ${more} other tokens` : ""}
        </span>{" "}
        on {network.name}. Anything else sent here may be lost.
      </p>
    </div>
  );
}

/** Sends USDC from the connected wallet to the deposit address. */
function SendUsdc({
  network,
  usdc,
  from,
  to,
}: {
  network: DepositNetwork;
  usdc: Address;
  from: Address;
  to: Address;
}) {
  const chainId = Number(network.chainId);
  const [amountText, setAmountText] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { data: held, refetch } = useReadContract({
    abi: erc20Abi,
    address: usdc,
    functionName: "balanceOf",
    args: [from],
    chainId,
  });

  const amount = useMemo(() => {
    const text = amountText.trim();
    if (!/^\d*\.?\d{0,6}$/.test(text) || !/\d/.test(text)) return null;
    return parseUnits(text, USDC_DECIMALS);
  }, [amountText]);
  const problem =
    amountText.trim() === ""
      ? null
      : amount == null
        ? "Enter an amount in dollars, such as 25."
        : amount < parseUnits(String(network.minUsd), USDC_DECIMALS)
          ? `Send at least $${network.minUsd}. Smaller amounts aren't credited.`
          : held != null && amount > held
            ? `This wallet holds ${fmtCollateral(held)} USDC on ${network.name}.`
            : null;

  async function send() {
    if (amount == null || problem) return;
    setSending(true);
    setSent(false);
    setError(null);
    try {
      await switchChainAsync({ chainId });
      await writeContractAsync({
        abi: erc20Abi,
        address: usdc,
        functionName: "transfer",
        args: [to, amount],
        chainId,
      });
      setSent(true);
      setAmountText("");
      track("deposit_sent", { network: network.name });
      refetch();
    } catch (e) {
      const reason = (e as { shortMessage?: string }).shortMessage;
      setError(
        /reject|denied/i.test(`${reason} ${(e as Error).message}`)
          ? "You declined the transfer in your wallet. Nothing was sent."
          : (reason ?? "The transfer couldn't be sent."),
      );
    } finally {
      // Orders are signed on Polygon.
      await switchChainAsync({ chainId: polygon.id }).catch(() => {});
      setSending(false);
    }
  }

  return (
    <div className="mt-4 border-t border-border pt-3">
      <label
        htmlFor="usdc-amount"
        className="flex items-center justify-between text-[11px] text-muted"
      >
        <span>Or send USDC from your connected wallet</span>
        {held != null ? (
          <button
            type="button"
            onClick={() => setAmountText(formatUnits(held, USDC_DECIMALS))}
            disabled={held === 0n}
            className="rounded px-1.5 text-[11px] text-accent hover:bg-accent/15 disabled:text-muted-2 disabled:hover:bg-transparent"
          >
            {held === 0n ? "Holds none" : `Max ${fmtCollateral(held)}`}
          </button>
        ) : null}
      </label>
      <div className="mt-1 flex gap-2">
        <span className="relative flex-1">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-muted-2">
            $
          </span>
          <input
            id="usdc-amount"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            inputMode="decimal"
            autoComplete="off"
            placeholder="25.00"
            className="w-full rounded-md border border-border-strong bg-background py-2 pl-6 pr-3 font-mono text-[13px] text-foreground placeholder:text-muted-2 focus:outline-none focus:ring-2 focus:ring-accent/40"
          />
        </span>
        <button
          type="button"
          onClick={send}
          disabled={sending || amount == null || problem != null}
          className="inline-flex items-center gap-1.5 rounded-md border border-accent/40 bg-accent/15 px-4 text-[13px] font-semibold text-accent hover:bg-accent/25 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {sending ? (
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          ) : null}
          {sending ? "Confirm in wallet…" : "Send"}
        </button>
      </div>
      {problem || error ? (
        <p className="mt-1.5 text-[11px] text-rose-300" role="alert">
          {problem ?? error}
        </p>
      ) : sent ? (
        <p className="mt-1.5 text-[11px] text-emerald-300" role="status">
          Sent. It usually takes a few minutes to arrive.
        </p>
      ) : null}
    </div>
  );
}

function DepositProgress({ deposit }: { deposit: Deposit | null }) {
  if (deposit?.status === "completed") {
    return (
      <p className="flex items-center gap-2 text-emerald-300" role="status">
        <Check className="h-3.5 w-3.5" aria-hidden="true" />
        Your money has arrived.
        {deposit.txHash ? (
          <a
            href={`https://polygonscan.com/tx/${deposit.txHash}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-foreground"
          >
            Transaction
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        ) : null}
      </p>
    );
  }
  if (deposit?.status === "failed") {
    return (
      <p className="text-rose-300" role="alert">
        Polymarket couldn&apos;t process this transfer.{" "}
        <a
          href="https://intercom.help/funxyz/en/articles/10732578-contact-us"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold underline"
        >
          Contact its payment partner
        </a>{" "}
        to get it resolved.
      </p>
    );
  }
  return (
    <p
      className={cn(
        "flex items-center gap-2",
        deposit ? "text-accent" : "text-muted",
      )}
      role="status"
    >
      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      {deposit
        ? "Your transfer was seen and is being converted to pUSD."
        : "Waiting for your transfer. It takes a few minutes, and you can close this window."}
    </p>
  );
}

/** The transfer in progress at a deposit address, or the one that finished
 *  since the window was opened. */
function useDepositStatus(
  address: string | undefined,
  client: ReturnType<typeof useClobSession>["client"],
): Deposit | null {
  const [deposit, setDeposit] = useState<Deposit | null>(null);
  const clientRef = useRef(client);
  useEffect(() => {
    clientRef.current = client;
  }, [client]);

  useEffect(() => {
    setDeposit(null);
    if (!address) return;
    const target = address;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    /** Transfers that were already finished when the window was opened. */
    let old: Set<string> | null = null;
    let credited = "";

    async function poll() {
      try {
        const list = await fetchDeposits(target);
        if (cancelled) return;
        old ??= new Set(
          list.filter((d) => d.status !== "waiting").map(depositKey),
        );
        const current = list.find((d) => !old!.has(depositKey(d))) ?? null;
        setDeposit(current);
        if (current?.status === "completed" && credited !== depositKey(current)) {
          credited = depositKey(current);
          track("deposit_completed");
          // Polymarket keeps its own copy of balances. Have it look again.
          if (clientRef.current) {
            await refreshBalanceAllowance(clientRef.current).catch(() => {});
          }
          notifyBalanceChanged();
        }
      } catch {
        // Try again at the next poll.
      }
      if (!cancelled) timer = setTimeout(poll, STATUS_POLL_MS);
    }
    poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [address]);

  return deposit;
}
