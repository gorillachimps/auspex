"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePrivy, useWallets } from "@privy-io/react-auth";
import { createWalletClient, custom, type WalletClient } from "viem";
import { polygon } from "viem/chains";
import type { ClobClient } from "@polymarket/clob-client-v2";
import { toast } from "sonner";
import {
  buildClobClient,
  ensureCreds,
  readFunderAddress,
  writeFunderAddress,
  FUNDER_CHANGED_EVENT,
} from "./polymarket";
import { isPrivyConfigured } from "./env-client";
import { polygonReadClient } from "./polygonClient";
import { findAccounts } from "./polymarketAccounts";
import { classifyProxy } from "./polymarketDerive";

export type ClobSessionStatus =
  | "disabled" // Privy not configured
  | "loading" // Privy initialising, or the wallet being prepared
  | "unconnected" // No wallet connected
  | "linking" // Wallet connected, auto-detecting Polymarket account
  | "no-funder" // Connected, auto-detect failed or returned no proxy
  | "linked" // Wallet + funder known, CLOB credentials NOT yet derived
  | "deriving" // Authenticating with Polymarket (signing L1 message)
  | "ready" // Fully authenticated; client available
  | "error";

export type ClobSession = {
  status: ClobSessionStatus;
  signerAddress: `0x${string}` | null;
  funderAddress: `0x${string}` | null;
  /** On-chain deployment state of funderAddress. true = bytecode confirmed;
   *  false = derivable but NOT deployed; null = not known yet. Everything that
   *  adds funds MUST require `=== true`: a cached funder is only
   *  CREATE2-checked, and money sent to an undeployed account is stranded. */
  funderDeployed: boolean | null;
  client: ClobClient | null;
  /** Signs with the connected wallet, on Polygon. */
  walletClient: WalletClient | null;
  error: string | null;
  /** Derive CLOB credentials on demand. Call this just-in-time from
   *  components that actually need to sign / read authenticated endpoints
   *  (order placement, allowance update, /portfolio balance). Returns the
   *  client once creds are derived. Idempotent — subsequent calls return the
   *  cached client without prompting again. */
  ensureClient: () => Promise<ClobClient>;
};

const DISABLED: ClobSession = {
  status: "disabled",
  signerAddress: null,
  funderAddress: null,
  funderDeployed: null,
  client: null,
  walletClient: null,
  error: null,
  ensureClient: () =>
    Promise.reject(new Error("Privy not configured — trading disabled")),
};

const ClobSessionContext = createContext<ClobSession>(DISABLED);

/** How long to wait before asking Polygon again after a failed check. */
const DEPLOYMENT_RETRY_MS = 10_000;

/**
 * Read the cached funder, but ONLY trust it if it is still CREATE2-derivable
 * from the connected EOA. localStorage is attacker-influenceable (shared
 * machine / XSS) and the funder decides where deposits go, so a poisoned,
 * non-derivable entry must be dropped here, before it can ever be funded. Legit
 * funders always pass: findAccounts only returns addresses that classifyProxy
 * matches.
 */
function readTrustedFunder(eoa: `0x${string}`): `0x${string}` | null {
  const cached = readFunderAddress(eoa);
  if (!cached) return null;
  if (classifyProxy(eoa, cached) == null) return null;
  return cached;
}

/** Build the session state — called exactly once by ClobSessionProvider. */
function useClobSessionState(): ClobSession {
  const privy = usePrivy();
  const { wallets } = useWallets();
  const ready = privy.ready;
  const authenticated = privy.authenticated;

  const eoa = wallets[0]?.address as `0x${string}` | undefined;
  const wallet = wallets[0];

  const [walletClient, setWalletClient] = useState<WalletClient | null>(null);
  /** Why the wallet couldn't be prepared, and how often that was tried again. */
  const [walletError, setWalletError] = useState<string | null>(null);
  const [walletRetries, setWalletRetries] = useState(0);
  const [funder, setFunder] = useState<`0x${string}` | null>(null);
  const [client, setClient] = useState<ClobClient | null>(null);
  const [status, setStatus] = useState<ClobSessionStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  /** The wallet whose Polymarket account is being looked up right now. Its
   *  status is "linking" until an account is saved or the lookup gives up. */
  const [linkingForEoa, setLinkingForEoa] = useState<string | null>(null);
  /** Wallets already looked up since the page loaded. */
  const autoLinkAttempted = useRef<Set<string>>(new Set());

  // Resolve the funder address whenever the connected EOA changes.
  useEffect(() => {
    if (!eoa) {
      setFunder(null);
      return;
    }
    setFunder(readTrustedFunder(eoa));
  }, [eoa]);

  // Confirm the funder is actually deployed on-chain. A cached funder is only
  // CREATE2-derivation-checked (readTrustedFunder), NOT deployment-checked, so
  // this is the guard that everything that adds funds relies on. While the
  // check fails, funderDeployed stays null (adding funds stays blocked) and it
  // is tried again; the funder itself is kept, so trading still works.
  const [funderDeployed, setFunderDeployed] = useState<boolean | null>(null);
  useEffect(() => {
    if (!funder) {
      setFunderDeployed(null);
      return;
    }
    const address = funder;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    setFunderDeployed(null);
    async function check() {
      try {
        const code = await polygonReadClient.getCode({ address });
        if (!cancelled) setFunderDeployed(!!code && code !== "0x");
      } catch {
        if (!cancelled) retry = setTimeout(check, DEPLOYMENT_RETRY_MS);
      }
    }
    check();
    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
    };
  }, [funder]);

  // Auto-link: when a wallet connects and no account is saved for it, find the
  // Polymarket accounts it owns and save the one that holds the most, without a
  // dialog. The dialog takes over when there is no account yet, when the lookup
  // fails, or when it can't tell which of several accounts is in use.
  const connected = useRef<string | null>(null);
  useEffect(() => {
    connected.current = authenticated ? (eoa ?? null) : null;
  }, [authenticated, eoa]);
  useEffect(() => {
    if (!authenticated || !eoa) return;
    if (autoLinkAttempted.current.has(eoa)) return; // already tried this session
    if (readTrustedFunder(eoa)) return; // one is saved already
    autoLinkAttempted.current.add(eoa);
    setLinkingForEoa(eoa);

    (async () => {
      try {
        const lookup = await findAccounts(eoa);
        if (lookup.status !== "found" || !lookup.certain) return;
        // The user may have picked one in the dialog in the meantime.
        if (readTrustedFunder(eoa)) return;
        const { address } = lookup.accounts[0];
        writeFunderAddress(eoa, address);
        if (connected.current !== eoa) return;
        toast.success(
          `Linked your Polymarket account ${address.slice(0, 6)}…${address.slice(-4)}`,
          lookup.accounts.length > 1
            ? {
                description:
                  "This wallet has more than one. You can switch in the wallet menu.",
                duration: 8000,
              }
            : undefined,
        );
      } catch {
        // The dialog offers another try.
      } finally {
        setLinkingForEoa((curr) => (curr === eoa ? null : curr));
      }
    })();
  }, [authenticated, eoa]);

  // Pick up funder writes from any component or other tab without waiting for
  // a page reload. Both same-tab (CustomEvent) and cross-tab (StorageEvent).
  useEffect(() => {
    if (!eoa) return;
    function reread() {
      setFunder(readTrustedFunder(eoa!));
    }
    function onStorage(e: StorageEvent) {
      // Storage key prefix is frozen at the pre-rebrand value so existing
      // users' saved deposit wallets keep working. See lib/polymarket.ts.
      if (e.key && e.key.startsWith("polycrypto.funder.v1.")) reread();
    }
    window.addEventListener(FUNDER_CHANGED_EVENT, reread);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(FUNDER_CHANGED_EVENT, reread);
      window.removeEventListener("storage", onStorage);
    };
  }, [eoa]);

  // Build a viem WalletClient from the wallet's EIP-1193 provider. Polymarket's
  // signatures name Polygon, and wallets refuse to sign them while they are on
  // another network, so ask for Polygon now and check again before each one.
  //
  // Privy hands out a new `wallet` object whenever the wallet changes network.
  // That must not start this over: while the user sends a deposit from another
  // network, it would pull the wallet back to Polygon and drop the session.
  const walletRef = useRef(wallet);
  useEffect(() => {
    walletRef.current = wallet;
  }, [wallet]);
  const walletKey = wallet
    ? [
        wallet.address,
        wallet.walletClientType,
        wallet.connectorType,
        wallet.connectedAt,
      ].join(":")
    : null;
  useEffect(() => {
    let cancelled = false;
    setWalletClient(null);
    setWalletError(null);
    const current = walletRef.current;
    if (!walletKey || !current || !eoa) return;
    (async () => {
      try {
        try {
          await current.switchChain(polygon.id);
        } catch (switchErr) {
          // eslint-disable-next-line no-console
          console.warn("[auspex] wallet.switchChain failed:", switchErr);
        }
        if (cancelled) return;
        const provider = await current.getEthereumProvider();
        if (cancelled) return;
        const wc = createWalletClient({
          account: eoa,
          chain: polygon,
          transport: custom({
            async request(args: { method: string; params?: unknown[] }) {
              if (args.method.startsWith("eth_signTypedData")) {
                try {
                  // Does nothing when the wallet is on Polygon already.
                  await current.switchChain(polygon.id);
                } catch (e) {
                  // Declined. Any other failure means the wallet can't switch
                  // by itself; it may still sign.
                  if ((e as { code?: number }).code === 4001) throw e;
                }
              }
              return provider.request(args);
            },
          }),
        });
        if (!cancelled) setWalletClient(wc);
      } catch (e) {
        if (!cancelled) {
          setWalletError((e as Error).message || "The wallet didn't answer.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [walletKey, eoa, walletRetries]);

  // Compute status declaratively from the upstream state. No longer triggers
  // CLOB credential derivation on its own — that's lazy, behind `ensureClient`.
  useEffect(() => {
    if (!ready) {
      setStatus("loading");
      return;
    }
    if (!authenticated || !eoa) {
      setStatus("unconnected");
      setClient(null);
      return;
    }
    if (!walletClient) {
      setStatus(walletError ? "error" : "loading");
      setError(walletError);
      setClient(null);
      return;
    }
    if (!funder) {
      // Distinguish "auto-detect in flight" from "auto-detect failed — show
      // the manual dialog." The connect button reads `linking` to show a
      // friendly "Linking your account…" pill instead of the ⚠️ no-funder
      // warning during the brief window where we're still looking.
      setStatus(linkingForEoa === eoa ? "linking" : "no-funder");
      setClient(null);
      return;
    }
    // Wallet + funder ready. If we've already derived a client (e.g. from a
    // previous explicit ensureClient call within this session), surface that
    // via "ready". Otherwise sit at "linked" and wait for a consumer to
    // explicitly request derivation. This is the change that eliminates the
    // second wallet-signature prompt right after Privy connect.
    setError(null);
    setStatus((prev) => {
      if (client) return "ready";
      // Preserve "deriving" if a derivation is currently in flight (the
      // ensureClient method sets it; we don't clobber it back to "linked").
      if (prev === "deriving") return prev;
      return "linked";
    });
  }, [
    ready,
    authenticated,
    eoa,
    walletClient,
    walletError,
    funder,
    linkingForEoa,
    client,
  ]);

  // Promise-based ensureClient. Returns the cached client when one is already
  // available, otherwise runs the derivation + build sequence and caches the
  // result. Idempotent across concurrent calls thanks to deriveInFlight.
  const deriveInFlight = useRef<Promise<ClobClient> | null>(null);
  // Generation token: bumped whenever the wallet/funder changes (the reset
  // effect below). A derivation captures the generation it started under and
  // refuses to commit its result if it's been superseded — otherwise an
  // in-flight derive that started under funder A could resolve AFTER the user
  // switched to funder B and call setClient(clientBoundToA) + ready, signing
  // subsequent orders against the wrong account.
  const deriveGen = useRef(0);
  const ensureClient = useMemo(
    () => async (): Promise<ClobClient> => {
      if (client) return client;
      if (deriveInFlight.current) return deriveInFlight.current;
      if (walletError) {
        setWalletRetries((n) => n + 1);
        throw new Error(walletError);
      }
      if (!walletClient || !eoa || !funder) {
        throw new Error(
          "Cannot authenticate — connect a wallet and link your Polymarket account first.",
        );
      }
      setStatus("deriving");
      setError(null);
      const gen = deriveGen.current;
      const capturedWallet = walletClient;
      const capturedFunder = funder;
      // Classify the funder against the EOA (pure CREATE2, no network) so we
      // authenticate and sign with the correct CLOB signature type —
      // Safe(2) / Magic-proxy(1) / Deposit-Wallet(3). Falls back to deposit
      // (POLY_1271) if the funder isn't derivable from this EOA.
      const capturedProxyType = classifyProxy(eoa, capturedFunder) ?? "deposit";
      const stale = () => deriveGen.current !== gen;
      const promise = (async () => {
        try {
          const creds = await ensureCreds(
            capturedWallet,
            eoa,
            capturedFunder,
            capturedProxyType,
          );
          // Bail if the wallet/funder changed while we were signing — do not
          // build or surface a client bound to a now-stale funder.
          if (stale()) {
            throw new Error(
              "Account changed during authentication — please retry.",
            );
          }
          const c = buildClobClient({
            walletClient: capturedWallet,
            funderAddress: capturedFunder,
            creds,
            proxyType: capturedProxyType,
          });
          if (stale()) {
            throw new Error(
              "Account changed during authentication — please retry.",
            );
          }
          setClient(c);
          setStatus("ready");
          return c;
        } catch (e) {
          // Only clobber session state if this derivation is still current; a
          // superseded one must not stomp the new session's status/error.
          if (!stale()) {
            const msg = (e as Error).message ?? "auth failed";
            setError(msg);
            setStatus("error");
            setClient(null);
          }
          throw e;
        } finally {
          // Don't clear a newer in-flight derive that a fresh ensureClient
          // may have installed after this one was superseded.
          if (!stale()) deriveInFlight.current = null;
        }
      })();
      deriveInFlight.current = promise;
      return promise;
    },
    [walletClient, walletError, eoa, funder, client],
  );

  // Reset the cached client whenever the connecting wallet or the funder
  // changes. This forces a fresh derive on the next ensureClient call — matters
  // when the user switches wallets mid-session. Bumping deriveGen invalidates
  // any derivation still in flight, so the status must not wait for it either.
  useEffect(() => {
    setClient(null);
    deriveInFlight.current = null;
    deriveGen.current += 1;
    setStatus((prev) => (prev === "deriving" ? "linked" : prev));
  }, [walletClient, funder]);

  return useMemo(
    () => ({
      status,
      signerAddress: eoa ?? null,
      funderAddress: funder,
      funderDeployed,
      client,
      walletClient,
      error,
      ensureClient,
    }),
    [
      status,
      eoa,
      funder,
      funderDeployed,
      client,
      walletClient,
      error,
      ensureClient,
    ],
  );
}

/** Inner provider — only mounted when Privy is configured so the Privy hooks
 *  have a real context to read from. */
function PrivyClobProvider({ children }: { children: ReactNode }) {
  const session = useClobSessionState();
  return (
    <ClobSessionContext.Provider value={session}>
      {children}
    </ClobSessionContext.Provider>
  );
}

/** Top-level provider. Picks between the real and disabled paths once, at the
 *  module boundary, so React's rules-of-hooks consistent-ordering rule holds. */
export const ClobSessionProvider: ({
  children,
}: {
  children: ReactNode;
}) => React.ReactElement = isPrivyConfigured
  ? PrivyClobProvider
  : ({ children }: { children: ReactNode }) => (
      <ClobSessionContext.Provider value={DISABLED}>
        {children}
      </ClobSessionContext.Provider>
    );

/** Hook every Phase 2 component consumes. Reads from the single provider
 *  instance — so wallet.switchChain prompts and credential derivation fire
 *  exactly once per page mount instead of once per consumer. */
export function useClobSession(): ClobSession {
  return useContext(ClobSessionContext);
}
