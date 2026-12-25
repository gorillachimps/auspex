"""
Phase 0c — live state enrichment.

Reads data/parsed-markets.json. For each market, queries the resolution
source (where feasible) and computes the live divergence between Polymarket's
implied probability and the live state of the criterion.

v1 fetchers:
  binance_price  — Binance public ticker; distance to the level or range
  others         — no live value; the UI links to Polymarket's rules

Output: data/enriched-markets.json
"""

import json
import math
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import requests

IN = Path(__file__).parent / "data" / "parsed-markets.json"
OUT = Path(__file__).parent / "data" / "enriched-markets.json"
# Sidecar meta: when this pipeline run actually generated the snapshot.
# Authoritative source for the "Snapshot N min ago" indicator the UI shows.
# Previously the UI inferred this from the file's mtime, but mtime is
# unreliable after deploy systems (Vercel, Docker layers) normalise file
# attrs through the build pipeline.
OUT_META = Path(__file__).parent / "data" / "snapshot-meta.json"

# Binance price hosts, tried in order. data-api.binance.vision is Binance's
# public market-data mirror: it serves the same /api/v3/ticker/price payload but
# — unlike api.binance.com — is NOT geo-blocked (HTTP 451) from US GitHub Actions
# runners (Azure US IPs), so we try it first.
BINANCE_HOSTS = [
    "https://data-api.binance.vision/api/v3/ticker/price",
    "https://api.binance.com/api/v3/ticker/price",
]
# Coins that Binance delisted keep their last price in the ticker forever, so a
# price counts only if the pair has traded within this time.
STALE_PRICE_MS = 24 * 3600 * 1000
# CryptoCompare was the fallback, but as of 2026-06-09 its keyless endpoint
# returns 401 (now requires an API key). Kept as a best-effort tier in case it
# is restored or a key is added; the pipeline no longer depends on it.
CRYPTOCOMPARE = "https://min-api.cryptocompare.com/data/pricemulti"


def fetch_binance_prices(symbols: list[str]) -> dict[str, float]:
    """Single batch call (Binance returns every symbol when unfiltered); keep the
    ones we care about. Tries the public data mirror first, then the main host.
    Raises only if every host is unreachable."""
    wanted = set(symbols)
    last_exc: Exception | None = None
    for host in BINANCE_HOSTS:
        try:
            r = requests.get(host, timeout=15)
            r.raise_for_status()
            data = r.json()  # list of {symbol, price}
            out = {
                row["symbol"]: float(row["price"])
                for row in data
                if row["symbol"] in wanted
            }
            if out:
                return drop_stale_prices(host, out)
        except requests.RequestException as e:
            last_exc = e
            continue
    if last_exc is not None:
        raise last_exc
    return {}


def drop_stale_prices(ticker_url: str, prices: dict[str, float]) -> dict[str, float]:
    """Remove pairs that no longer trade, e.g. XMR/USDT: delisted in 2024 and
    still quoted at $118.70. Keeps everything if the check itself fails."""
    url = ticker_url.replace("/ticker/price", "/ticker/24hr")
    try:
        r = requests.get(
            url,
            params={
                "type": "MINI",
                "symbols": json.dumps(sorted(prices), separators=(",", ":")),
            },
            timeout=15,
        )
        r.raise_for_status()
        oldest = time.time() * 1000 - STALE_PRICE_MS
        stale = {t["symbol"] for t in r.json() if t["closeTime"] < oldest}
    except (requests.RequestException, ValueError, KeyError, TypeError) as e:
        print(f"  couldn't check for delisted pairs ({e}); keeping all prices.")
        return prices
    if stale:
        print(f"  ignoring pairs that no longer trade: {', '.join(sorted(stale))}")
    return {k: v for k, v in prices.items() if k not in stale}


def fetch_cryptocompare_prices(symbols: list[str]) -> dict[str, float]:
    """Fallback price source. Polymarket's binance_price markets quote in USDT;
    CryptoCompare's `pricemulti` endpoint accepts base symbols (e.g. BTC) and
    a comma-joined list of quote symbols. We strip the USDT/USDC suffix from
    the inputs and rebuild the BTCUSDT-style keys on the way out.

    Major coins agree with Binance to within a few bps. For thin-volume
    altcoins this can drift more, but the alternative is no price at all
    when GitHub Actions can't reach Binance."""
    bases: set[str] = set()
    for s in symbols:
        if s.endswith("USDT"):
            bases.add(s[: -len("USDT")])
        elif s.endswith("USDC"):
            bases.add(s[: -len("USDC")])
    if not bases:
        return {}
    # CryptoCompare caps each request at ~80 fsyms; we're well under.
    r = requests.get(
        CRYPTOCOMPARE,
        params={"fsyms": ",".join(sorted(bases)), "tsyms": "USDT"},
        timeout=15,
    )
    r.raise_for_status()
    data = r.json()  # {"BTC": {"USDT": 80122.5}, ...} OR {"Response": "Error", ...}
    if not isinstance(data, dict):
        return {}
    out: dict[str, float] = {}
    for base, quotes in data.items():
        if not isinstance(quotes, dict):
            continue
        usdt = quotes.get("USDT")
        if usdt is None:
            continue
        try:
            out[f"{base}USDT"] = float(usdt)
        except (TypeError, ValueError):
            continue
    return out


def fetch_prices(symbols: list[str]) -> dict[str, float]:
    """Try each price source in order and return the first non-empty result.
    NEVER raises: if every source is down (e.g. Binance 451 AND CryptoCompare
    401), returns {} so the pipeline still writes a fresh snapshot — markets
    simply carry no live spot price for that run — instead of crashing the whole
    rebuild/refresh (and spamming failure emails)."""
    sources = (
        ("binance", lambda: fetch_binance_prices(symbols)),
        ("cryptocompare", lambda: fetch_cryptocompare_prices(symbols)),
    )
    for name, fn in sources:
        try:
            prices = fn()
            if prices:
                return prices
            print(f"  {name}: no prices returned; trying next source.")
        except requests.RequestException as e:
            status = getattr(getattr(e, "response", None), "status_code", None)
            print(f"  {name}: failed ({status or e}); trying next source.")
        except Exception as e:  # noqa: BLE001 — a price source must never kill the run
            print(f"  {name}: unexpected error ({e}); trying next source.")
    print(
        "  WARNING: all price sources failed — writing snapshot without live "
        "spot prices for this run."
    )
    return {}


def distance_to_yes(op: str, level: float, upper: float | None, spot: float) -> float:
    """Move the price still needs to be on the YES side, as a share of the
    current price: 0.05 = 5%. Zero or negative = it is on the YES side now, by
    that margin. ui/lib/priceRule.ts repeats this formula for live prices."""
    if op == "between":
        if spot < level:
            return (level - spot) / spot
        if spot >= upper:
            return (spot - upper) / spot
        return -min(spot - level, upper - spot) / spot
    if op == ">=":
        return (level - spot) / spot
    return (spot - level) / spot


def enrich_binance_price(m: dict, prices: dict[str, float]) -> dict:
    spot = prices.get(m["pair"].replace("/", ""))  # "BTC/USDT" → "BTCUSDT"
    if not spot:
        return {"state": "deferred"}

    distance = distance_to_yes(
        m["threshold_op"], m["threshold_value"], m.get("threshold_upper"), spot
    )
    return {
        "state": "live",
        "current_value": spot,
        # Only markets where any touch counts can be decided before their end
        # date. The others settle on one closing price at the end date.
        "already_triggered": m["observation"] == "touch" and distance <= 0,
        "distance_to_trigger_pct": round(distance, 6),
    }


def compute_resolution_confidence(m: dict, live: dict) -> Optional[float]:
    """The UI's "flip score", 0-100: how easily the outcome can still change.
    High when the price is near its line on either side, the end date is close
    and volume is high. It says nothing about which side wins. None without a
    live price, or once the market is decided."""
    if live.get("state") != "live" or live["already_triggered"]:
        return None

    # 1. Distance: 0% → 100; 10% → 78; 50% → 29; 100% → 8
    dist = live["distance_to_trigger_pct"]
    dist_score = 100.0 * math.exp(-2.5 * abs(dist))

    # 2. Time-pressure: closer to resolution = more weight on current state
    end = m.get("end_date")
    days_left = None
    if end:
        try:
            t = datetime.fromisoformat(end.replace("Z", "+00:00"))
            days_left = max(0, (t - datetime.now(timezone.utc)).total_seconds() / 86400)
        except Exception:
            days_left = None

    if days_left is None:
        time_score = 50.0
    elif days_left < 1:
        time_score = 100.0
    elif days_left < 7:
        time_score = 90.0
    elif days_left < 30:
        time_score = 70.0
    elif days_left < 90:
        time_score = 50.0
    else:
        time_score = 30.0

    # 3. Volume signal: log-scaled, normalized
    vol = m.get("volume_total") or 0
    if vol < 1000:
        vol_score = 10.0
    elif vol < 10_000:
        vol_score = 30.0
    elif vol < 100_000:
        vol_score = 50.0
    elif vol < 1_000_000:
        vol_score = 70.0
    else:
        vol_score = 90.0

    # Weighted blend: distance dominates, time matters, volume least
    rc = 0.55 * dist_score + 0.30 * time_score + 0.15 * vol_score
    return round(rc, 1)


# Parser output that the site doesn't read. Left out of the snapshot because
# every server instance downloads and parses that file.
NOT_IN_SNAPSHOT = ("event_title", "last_price", "ambiguity", "note", "candle_interval")


def main() -> None:
    rows = json.loads(IN.read_text())

    # 1. Pre-fetch Binance prices in one call
    binance_pairs = {r["pair"].replace("/", "") for r in rows
                     if r.get("family") == "binance_price" and r.get("pair")}
    print(f"Fetching Binance prices for {len(binance_pairs)} symbols...")
    t0 = time.time()
    prices = fetch_prices(list(binance_pairs))
    print(f"  got {len(prices)} symbols in {time.time()-t0:.1f}s")

    # 2. Enrich each market
    enriched = []
    family_state_count: dict = {}
    for r in rows:
        fam = r.get("family")
        if fam == "binance_price":
            live = enrich_binance_price(r, prices)
        else:
            live = {"state": "deferred"}

        rc = compute_resolution_confidence(r, live)
        out = {k: v for k, v in r.items() if k not in NOT_IN_SNAPSHOT}
        out["live"] = live
        out["resolution_confidence"] = rc
        enriched.append(out)

        key = f'{fam}:{live.get("state")}'
        family_state_count[key] = family_state_count.get(key, 0) + 1

    OUT.write_text(json.dumps(enriched, separators=(",", ":")))

    # Pipeline-time meta. The sync script ships this sidecar to ui/data/
    # alongside the data file so the UI doesn't have to guess at the
    # snapshot's age from file mtimes (which deploy systems mangle).
    snapshot_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    OUT_META.write_text(
        json.dumps({"snapshotAt": snapshot_at}, indent=2) + "\n"
    )

    print(f"\nWrote {OUT}")
    print(f"  rows: {len(enriched)}  size: {OUT.stat().st_size/1024/1024:.2f} MB")
    print(f"  meta: snapshotAt={snapshot_at}")
    print()
    print(f"{'family:state':<40}{'count':>8}")
    print("-" * 48)
    for k in sorted(family_state_count, key=lambda x: -family_state_count[x]):
        print(f"  {k:<38}{family_state_count[k]:>8}")


if __name__ == "__main__":
    main()
