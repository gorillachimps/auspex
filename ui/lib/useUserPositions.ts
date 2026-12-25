"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchPositions, type Position } from "./dataApi";

const REFRESH_MS = 30_000;

export type { Position };

export type PositionsState = {
  positions: Position[] | null;
  loading: boolean;
  error: string | null;
  fetchedAt: number | null;
  refresh: () => void;
};

const NOOP = () => {};
const EMPTY: PositionsState = {
  positions: null,
  loading: false,
  error: null,
  fetchedAt: null,
  refresh: NOOP,
};

/**
 * Module-level shared store keyed by funder address.
 *
 * Before this, every consumer (TotalBalance, useTabTitleBadge,
 * useSettlementNotifications, each PositionCard via useUserMarketPositions,
 * and PortfolioView's own inline copy) ran an independent 30s positions poll
 * for the SAME wallet — 4-5 concurrent identical requests, and a
 * thundering herd of refetches on every `auspex:order-placed`. Now there is
 * exactly one poll per funder, fanned out to all subscribers. Mirrors the
 * cache pattern in useMarketLookup.
 */
type StoreEntry = {
  funder: `0x${string}`;
  listeners: Set<() => void>;
  timer: ReturnType<typeof setTimeout> | null;
  inFlight: boolean;
  /** Set when a reload is requested (e.g. auspex:order-placed) while a poll is
   *  already in flight. The in-flight poll captured pre-trade state, so we must
   *  refetch as soon as it settles instead of dropping the request and showing
   *  stale positions for up to REFRESH_MS. */
  pendingReload: boolean;
  /** Stable snapshot object — identity changes only when data changes, so
   *  consuming components only re-render on real updates. */
  snapshot: PositionsState;
};

const store = new Map<string, StoreEntry>();

function keyFor(funder: string): string {
  return funder.toLowerCase();
}

function emit(entry: StoreEntry, patch: Partial<PositionsState>) {
  entry.snapshot = { ...entry.snapshot, ...patch };
  for (const listener of entry.listeners) listener();
}

async function load(funder: `0x${string}`) {
  const entry = store.get(keyFor(funder));
  if (!entry) return;
  if (entry.inFlight) {
    // A reload was requested mid-poll — remember it and refetch once the
    // current poll settles, instead of silently dropping it.
    entry.pendingReload = true;
    return;
  }
  entry.inFlight = true;
  entry.pendingReload = false;
  emit(entry, { loading: true, error: null });
  try {
    const positions = await fetchPositions(funder);
    emit(entry, {
      positions,
      loading: false,
      error: null,
      fetchedAt: Date.now(),
    });
  } catch (e) {
    // Keep the prior positions on error so the UI doesn't blank out.
    emit(entry, { loading: false, error: (e as Error).message });
  } finally {
    entry.inFlight = false;
    if (entry.listeners.size > 0) {
      if (entry.timer) clearTimeout(entry.timer);
      if (entry.pendingReload) {
        // A fill (or other refresh) arrived during the poll — refetch now.
        entry.pendingReload = false;
        load(funder);
      } else {
        entry.timer = setTimeout(() => load(funder), REFRESH_MS);
      }
    }
  }
}

// One global order-placed listener (not one per consumer). On a fresh fill,
// reload every actively-subscribed funder immediately rather than waiting up
// to 30s for the next tick.
let orderListenerBound = false;
function ensureOrderListener() {
  if (orderListenerBound || typeof window === "undefined") return;
  orderListenerBound = true;
  window.addEventListener("auspex:order-placed", () => {
    for (const entry of store.values()) {
      if (entry.listeners.size > 0) {
        if (entry.timer) clearTimeout(entry.timer);
        load(entry.funder);
      }
    }
  });
}

function subscribe(funder: `0x${string}`, listener: () => void): () => void {
  ensureOrderListener();
  const k = keyFor(funder);
  let entry = store.get(k);
  if (!entry) {
    entry = {
      funder,
      listeners: new Set(),
      timer: null,
      inFlight: false,
      pendingReload: false,
      snapshot: { ...EMPTY, refresh: () => load(funder) },
    };
    store.set(k, entry);
  }
  const wasIdle = entry.listeners.size === 0;
  entry.listeners.add(listener);
  // First subscriber (re)starts the poll loop. If a cached snapshot already
  // exists from a previous mount, the subscriber sees it instantly and the
  // fresh load refreshes it.
  if (wasIdle) load(funder);
  return () => {
    const e = store.get(k);
    if (!e) return;
    e.listeners.delete(listener);
    if (e.listeners.size === 0 && e.timer) {
      clearTimeout(e.timer);
      e.timer = null;
    }
  };
}

/**
 * Subscribe to the shared positions store for a funder. Returns `positions:
 * null` until the first fetch completes (distinguishes "loading" from
 * "loaded, empty"). All callers for the same funder share one poll.
 */
export function useUserPositions(
  funder: `0x${string}` | null | undefined,
): PositionsState {
  const [snap, setSnap] = useState<PositionsState>(() => {
    if (!funder) return EMPTY;
    return store.get(keyFor(funder))?.snapshot ?? EMPTY;
  });

  useEffect(() => {
    if (!funder) {
      setSnap(EMPTY);
      return;
    }
    const k = keyFor(funder);
    const update = () => {
      const e = store.get(k);
      if (e) setSnap(e.snapshot);
    };
    const unsub = subscribe(funder, update);
    update(); // sync the freshest snapshot on (re)mount
    return unsub;
  }, [funder]);

  return snap;
}

/** The positions in one market, given its [YES, NO] token IDs. Used by the
 *  market page's PositionCard. Shares the same underlying poll as every other
 *  consumer of useUserPositions for this funder. */
export function useUserMarketPositions(
  funder: `0x${string}` | null | undefined,
  tokenIds: [string | null | undefined, string | null | undefined],
): {
  yes: Position | null;
  no: Position | null;
  /** False until the first answer: "none" isn't known before that. */
  loaded: boolean;
  error: string | null;
} {
  const state = useUserPositions(funder);
  const key = tokenIds.join(",");

  return useMemo(() => {
    const [yesId, noId] = tokenIds;
    const find = (id: string | null | undefined) =>
      (id && state.positions?.find((p) => p.asset === id)) || null;
    return {
      yes: find(yesId),
      no: find(noId),
      loaded: state.positions != null,
      error: state.error,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.positions, state.error, key]);
}
