"use client";

/**
 * Singleton WebSocket client for Polymarket's public market-data stream.
 *
 * Architecture
 * ------------
 * One physical WebSocket per browser tab, regardless of how many components
 * call `subscribe`. Subscriptions are ref-counted per asset_id; the underlying
 * connection opens lazily on the first subscribe and closes when refs drop to
 * zero. Changes to the set of assets are batched within a small time window so
 * a single render that triggers N hooks results in one message rather than N.
 *
 * The first message on a connection names every asset (`type: "market"`). Later
 * changes must use `operation: "subscribe" | "unsubscribe"`; repeating the
 * first message is answered with "INVALID OPERATION" and adds nothing.
 *
 * Reconnection is exponential-backoff with a 30s cap. On reconnect we
 * re-subscribe to every asset we still have refs for.
 *
 * Heartbeat: send "PING" every 10s, server replies "PONG". A missed heartbeat
 * window will surface as an `onclose` from the browser and trigger reconnect
 * organically.
 */

const WS_URL = "wss://ws-subscriptions-clob.polymarket.com/ws/market";
const HEARTBEAT_MS = 10_000;
const BATCH_SUBSCRIBE_MS = 50;
const RECONNECT_DELAYS_MS = [500, 1000, 2000, 4000, 8000, 16000, 30000];

export type WsStatus = "idle" | "connecting" | "open" | "reconnecting" | "closed";

type AnyEvent = Record<string, unknown>;

/** One changed price level. `size` is the new total at that price, 0 when the
 *  level is gone. `best_bid`/`best_ask` are the book's best prices afterwards. */
export type PriceChange = {
  asset_id: string;
  price: string;
  size: string;
  side: "BUY" | "SELL";
  best_bid?: string;
  best_ask?: string;
};

/**
 * Which asset(s) a message concerns, with the event each asset's handlers get.
 * A `price_change` message covers both outcomes of a market and has no
 * `asset_id` of its own: the IDs are inside `price_changes`. Every other event
 * is about one asset and is passed on unchanged.
 */
export function eventsByAsset(e: AnyEvent): Array<[string, AnyEvent]> {
  if (e.event_type === "price_change") {
    const byAsset = new Map<string, PriceChange[]>();
    const all = Array.isArray(e.price_changes)
      ? (e.price_changes as PriceChange[])
      : [];
    for (const change of all) {
      if (typeof change?.asset_id !== "string") continue;
      const list = byAsset.get(change.asset_id);
      if (list) list.push(change);
      else byAsset.set(change.asset_id, [change]);
    }
    return [...byAsset].map(([asset_id, changes]) => [
      asset_id,
      { event_type: e.event_type, timestamp: e.timestamp, asset_id, changes },
    ]);
  }
  return typeof e.asset_id === "string" ? [[e.asset_id, e]] : [];
}

export type HandlerSet = {
  onBook?: (e: AnyEvent) => void;
  /** `e.changes` holds this asset's PriceChange entries. */
  onPriceChange?: (e: AnyEvent) => void;
  onLastTrade?: (e: AnyEvent) => void;
  onTickSizeChange?: (e: AnyEvent) => void;
};

class PolymarketMarketWS {
  private ws: WebSocket | null = null;
  private status: WsStatus = "idle";
  private refs = new Map<string, number>();
  private subscribers = new Map<string, Set<HandlerSet>>();
  /** Assets the open connection currently sends events for. */
  private subscribed = new Set<string>();
  private batchTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private statusHandlers = new Set<(s: WsStatus) => void>();

  subscribe(assetIds: string[], handlers: HandlerSet): () => void {
    const cleanIds = assetIds.filter((id) => typeof id === "string" && id.length > 0);
    for (const id of cleanIds) {
      const prev = this.refs.get(id) ?? 0;
      this.refs.set(id, prev + 1);
      let set = this.subscribers.get(id);
      if (!set) {
        set = new Set();
        this.subscribers.set(id, set);
      }
      set.add(handlers);
    }

    if (cleanIds.length > 0) this.scheduleBatchFlush();

    return () => {
      for (const id of cleanIds) {
        const set = this.subscribers.get(id);
        if (set) set.delete(handlers);
        const prev = this.refs.get(id) ?? 0;
        if (prev <= 1) {
          this.refs.delete(id);
          this.subscribers.delete(id);
        } else {
          this.refs.set(id, prev - 1);
        }
      }
      if (this.refs.size === 0) this.close();
      else this.scheduleBatchFlush();
    };
  }

  onStatus(fn: (s: WsStatus) => void): () => void {
    this.statusHandlers.add(fn);
    fn(this.status);
    return () => {
      this.statusHandlers.delete(fn);
    };
  }

  private setStatus(s: WsStatus) {
    if (this.status === s) return;
    this.status = s;
    this.statusHandlers.forEach((h) => {
      try {
        h(s);
      } catch {
        // ignore handler errors
      }
    });
  }

  private scheduleBatchFlush() {
    if (this.batchTimer != null) return;
    this.batchTimer = setTimeout(() => {
      this.batchTimer = null;
      if (this.refs.size === 0) return;
      if (this.status === "open") {
        this.syncSubscriptions();
      } else if (this.status === "idle" || this.status === "closed") {
        // Connect will read this.refs and subscribe to everything.
        this.connect();
      }
      // If "connecting" or "reconnecting", the open handler will pick up
      // everything in this.refs anyway.
    }, BATCH_SUBSCRIBE_MS);
  }

  private connect() {
    if (typeof window === "undefined") return;
    if (this.status === "connecting" || this.status === "open") return;

    this.setStatus("connecting");

    let socket: WebSocket;
    try {
      socket = new WebSocket(WS_URL);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = socket;

    // Every handler gates on `this.ws === socket`. When close() (or a
    // reconnect) supersedes this socket, it nulls/replaces this.ws; the old
    // socket's async onclose then no-ops instead of stomping the new socket's
    // status to "reconnecting" and scheduling a redundant reconnect. Without
    // this guard, a rapid mount→unmount→mount (route flip) produces spurious
    // "reconnecting" status pulses and wasted timers.
    socket.onopen = () => {
      if (this.ws !== socket) return;
      this.setStatus("open");
      this.reconnectAttempt = 0;
      this.subscribed = new Set(this.refs.keys());
      this.send({ type: "market", assets_ids: [...this.subscribed] });
      this.startHeartbeat();
    };
    socket.onmessage = (ev) => {
      if (this.ws !== socket) return;
      this.handleMessage(ev.data);
    };
    socket.onclose = () => {
      if (this.ws !== socket) return; // superseded socket — ignore
      this.stopHeartbeat();
      this.ws = null;
      if (this.refs.size > 0) {
        this.setStatus("reconnecting");
        this.scheduleReconnect();
      } else {
        this.setStatus("closed");
      }
    };
    socket.onerror = () => {
      // onclose will fire next; let it handle reconnect.
    };
  }

  /** Bring an open connection in line with the assets we have refs for. */
  private syncSubscriptions() {
    const added = [...this.refs.keys()].filter((id) => !this.subscribed.has(id));
    const dropped = [...this.subscribed].filter((id) => !this.refs.has(id));
    if (added.length > 0) {
      this.send({ operation: "subscribe", assets_ids: added });
      for (const id of added) this.subscribed.add(id);
    }
    if (dropped.length > 0) {
      this.send({ operation: "unsubscribe", assets_ids: dropped });
      for (const id of dropped) this.subscribed.delete(id);
    }
  }

  private send(message: Record<string, unknown>) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(message));
    } catch {
      // socket may have closed mid-send; close handler will reconnect
    }
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send("PING");
        } catch {
          // ignore
        }
      }
    }, HEARTBEAT_MS);
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer != null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer != null) return;
    const delay =
      RECONNECT_DELAYS_MS[Math.min(this.reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
    this.reconnectAttempt++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private handleMessage(data: unknown) {
    if (typeof data !== "string") return;
    if (data === "PONG" || data === "pong") return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      return;
    }
    const events: AnyEvent[] = Array.isArray(parsed)
      ? (parsed as AnyEvent[])
      : parsed && typeof parsed === "object"
        ? [parsed as AnyEvent]
        : [];
    for (const e of events) {
      for (const [assetId, event] of eventsByAsset(e)) {
        this.dispatch(assetId, event);
      }
    }
  }

  private dispatch(assetId: string, e: AnyEvent) {
    const subs = this.subscribers.get(assetId);
    if (!subs) return;
    const t = typeof e.event_type === "string" ? e.event_type : "";
    for (const h of subs) {
      try {
        switch (t) {
          case "book":
            h.onBook?.(e);
            break;
          case "price_change":
            h.onPriceChange?.(e);
            break;
          case "last_trade_price":
            h.onLastTrade?.(e);
            break;
          case "tick_size_change":
            h.onTickSizeChange?.(e);
            break;
        }
      } catch {
        // user handler error; swallow so other subscribers still fire
      }
    }
  }

  private close() {
    this.stopHeartbeat();
    if (this.reconnectTimer != null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.batchTimer != null) {
      clearTimeout(this.batchTimer);
      this.batchTimer = null;
    }
    this.subscribed.clear();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.setStatus("idle");
  }
}

export const polymarketMarketWs = new PolymarketMarketWS();
