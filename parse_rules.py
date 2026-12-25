"""
Phase 0b — rules parser.

Reads data/crypto-events.json, classifies each active market into a
resolution-source family, extracts structured metadata. Output:
data/parsed-markets.json.

Families:
  binance_price       — a Binance price against one level, or a range of two
  up_down             — "Bitcoin Up or Down", settled on Chainlink prices
  fdv_after_launch    — "<Project> FDV above $X one day after launch"
  token_launch        — "Will <Project> launch a token by <date>", airdrops
  holdings_event      — MSTR / Satoshi / on-chain holder watches
  public_sale         — "Over $X committed to <Project> public sale"
  subjective          — explicitly resolves by "consensus of credible reporting"
  unmatched           — none of the above; the UI links to Polymarket's rules
"""

import json
import re
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path

DUMP = Path(__file__).parent / "data" / "crypto-events.json"
OUT = Path(__file__).parent / "data" / "parsed-markets.json"


# ---------- helpers ----------

_SUFFIXES = {"k": 1_000, "m": 1_000_000, "b": 1_000_000_000, "t": 1_000_000_000_000}


def _parse_dollar_threshold(text: str):
    """Find the first $-prefixed numeric threshold. Returns float or None.
    Suffix (k/m/b/t) must be immediately attached to the number (no space)
    and followed by a word boundary — otherwise we'd grab the 'b' in
    '$250,000 by Dec...' and end up with $250 trillion."""
    m = re.search(r"\$\s*([\d,]+(?:\.\d+)?)([kKmMbBtT])?\b", text)
    if not m:
        return None
    val = float(m.group(1).replace(",", ""))
    suffix = (m.group(2) or "").lower()
    if suffix in _SUFFIXES:
        val *= _SUFFIXES[suffix]
    return val


_AMOUNT = r"\$?\s*([\d,]+(?:\.\d+)?)([kKmMbBtT])?\b"


def _amount(number: str, suffix: str | None) -> float:
    return float(number.replace(",", "")) * _SUFFIXES.get((suffix or "").lower(), 1)


def _parse_price_condition(q: str):
    """(op, level, upper) from a price question, or None.

    op is ">=", "<=" or "between"; upper is set for "between" only."""
    if re.search(r"\bfirst\b", q, re.I):
        return None  # "Will Ethereum hit $1,000 or $3,000 first?" has two levels
    m = re.search(rf"\bbetween\s+{_AMOUNT}\s+and\s+{_AMOUNT}", q, re.I)
    if m:
        low, high = _amount(m[1], m[2]), _amount(m[3], m[4])
        return ("between", low, high) if 0 < low < high else None
    level = _parse_dollar_threshold(q)
    if level is None:
        # Hourly markets leave the dollar sign out: "Bitcoin above 51,600 on …"
        m = re.search(rf"\b(?:above|below)\s+{_AMOUNT}", q, re.I)
        level = _amount(m[1], m[2]) if m else None
    if not level:
        return None
    falls = re.search(r"\b(dip|below|under|fall to|drop to|less than)\b|<", q, re.I)
    return ("<=" if falls else ">="), level, None


# ---------- family parsers ----------


def parse_binance_price(m: dict):
    desc = m.get("description") or ""
    q = m.get("question") or ""
    if "binance" not in desc.lower():
        return None

    # Spot rules write the pair as BTC/USDT, futures rules as HYPEUSDT.
    pair_m = re.search(r"\b([A-Z0-9]{2,10})/USDT\b", desc) or re.search(
        r"\b([A-Z0-9]{2,10}?)USDT\b", desc
    )
    if not pair_m:
        return None
    futures = "binance.com/en/futures" in desc.lower()

    # "touch": any one-minute candle during the window counts, so the market is
    # decided the moment the level is reached. "close": one closing price at the
    # end date decides, whatever the price does before.
    if re.search(r"\bany\s+Binance\b", desc, re.I):
        observation = "touch"
    elif re.search(r"[\"“]?\bClose\b[\"”]?\s+price", desc, re.I):
        observation = "close"
    else:
        return None

    condition = _parse_price_condition(q)
    if condition is None:
        return None
    op, level, upper = condition
    if op == "between" and observation == "touch":
        return None  # no such market exists; don't guess what it would mean

    interval_m = re.search(r"(\d+)[\s-]*(minute|hour)", desc, re.I)
    interval = (
        f"{interval_m.group(1)}{interval_m.group(2)[0].lower()}" if interval_m else "1m"
    )

    symbol = pair_m.group(1)
    out = {
        "family": "binance_price",
        "source": "binance_futures" if futures else "binance",
        "symbol": symbol,
        "pair": f"{symbol}/USDT",
        "observation": observation,
        "candle_interval": interval,
        "threshold_value": level,
        "threshold_op": op,
        "currency": "USD",
    }
    if upper is not None:
        out["threshold_upper"] = upper
    return out


def parse_up_down(m: dict):
    if not re.search(r"\bUp or Down\b", m.get("question") or ""):
        return None
    desc = m.get("description") or ""
    if "chainlink" not in desc.lower():
        return None
    symbol_m = re.search(r"\b([A-Z0-9]{2,10})/USD\b", desc)
    return {
        "family": "up_down",
        "source": "chainlink_twap",
        "symbol": symbol_m.group(1) if symbol_m else None,
    }


def _parse_launch_deadline(desc: str) -> str | None:
    """Last day a launch counts, as YYYY-MM-DD in New York time."""
    m = re.search(
        r"launch(?:es)? a token by ([A-Z][a-z]+ \d{1,2}, \d{4}), (\d{1,2}:\d{2} [AP]M) ET",
        desc,
    )
    if not m:
        return None
    deadline = datetime.strptime(f"{m[1]} {m[2]}", "%B %d, %Y %I:%M %p")
    # "January 1, 2028, 12:00 AM" is the end of December 31.
    return (deadline - timedelta(minutes=1)).date().isoformat()


def parse_fdv_after_launch(m: dict):
    q = m.get("question") or ""
    desc = m.get("description") or ""
    if not (re.search(r"\bFDV\b", q, re.I) and re.search(r"one day after launch", q + desc, re.I)):
        return None

    proj_m = re.match(r"^(?:Will\s+)?(.+?)(?:['’]s)?\s+FDV\b", q)
    threshold = _parse_dollar_threshold(q)
    if threshold is None:
        return None

    return {
        "family": "fdv_after_launch",
        "source": "fdv_t_plus_24h",
        "project": proj_m.group(1).strip() if proj_m else None,
        "threshold_value": threshold,
        "threshold_op": "<=" if re.search(r"\bbelow\b", q, re.I) else ">=",
        "currency": "USD",
        "launch_by": _parse_launch_deadline(desc),
    }


def parse_token_launch(m: dict):
    q = m.get("question") or ""
    launch = re.match(r"^Will\s+(.+?)\s+launch\s+a\s+(?:token|coin)\b", q, re.I)
    airdrop = re.match(r"^Will\s+(.+?)\s+perform\s+an\s+airdrop\b", q, re.I)
    listing = re.match(r"^(.+?)\s+listed on .+ of TGE\b", q, re.I)
    found = launch or airdrop or listing
    if not found:
        return None
    return {
        "family": "token_launch",
        "source": "project_announcement",
        "project": found.group(1).strip(),
        "action": "launch" if launch else "airdrop" if airdrop else "listing",
    }


def parse_holdings_event(m: dict):
    q = m.get("question") or ""
    pat = re.match(
        r"^(MicroStrategy|MSTR|Satoshi|Bitmine|Strategy Inc|Tether|BlackRock)"
        r"\s+(sells|moves|buys|holds|reveals|reaches)\s*(any\s+)?"
        r"(Bitcoin|Ethereum|BTC|ETH|USDT)?",
        q,
        re.I,
    )
    if not pat:
        # Satoshi-style "Will Satoshi move any Bitcoin"
        pat2 = re.match(
            r"^Will\s+(Satoshi|MicroStrategy|MSTR|Bitmine)\s+(move|sell|buy|hold|reveal)\s+(any\s+)?"
            r"(Bitcoin|Ethereum|BTC|ETH)?",
            q,
            re.I,
        )
        if not pat2:
            return None
        entity, action, _, asset = pat2.groups()
    else:
        entity, action, _, asset = pat.groups()

    desc = m.get("description") or ""
    src = "on_chain_observation"
    if "arkham" in desc.lower():
        src = "arkham_intel_explorer"
    elif re.search(r"consensus.*?report|credible.*?report", desc, re.I):
        src = "polymarket_team_judgment"

    return {
        "family": "holdings_event",
        "source": src,
        "entity": entity,
        "action": action.lower(),
        "asset": asset,
    }


def parse_public_sale(m: dict):
    q = m.get("question") or ""
    if not re.search(r"public\s*sale|presale|raise on \w+|committed", q, re.I):
        return None
    if "FDV" in q:  # FDV markets handled elsewhere
        return None

    threshold = _parse_dollar_threshold(q)
    if threshold is None:
        return None

    proj_m = re.search(r"(?:committed to (?:the )?|raise on )([A-Za-z][\w.\-]+)", q, re.I)
    project = proj_m.group(1) if proj_m else None

    desc = m.get("description") or ""
    url_m = re.search(r"(https?://[^\s\"]+)", desc)
    source_url = url_m.group(1).rstrip(".,") if url_m else None

    return {
        "family": "public_sale",
        "source": "project_public_sale_page",
        "project": project,
        "threshold_value": threshold,
        "threshold_op": ">=",
        "currency": "USD",
        "source_url": source_url,
    }


def parse_subjective(m: dict):
    desc = m.get("description") or ""
    if re.search(r"consensus.*?(report|reporting)|credible.*?(report|reporting)", desc, re.I):
        return {
            "family": "subjective",
            "source": "polymarket_team_judgment",
            "ambiguity": True,
            "note": "Resolves by consensus of credible reporting; no live Δ.",
        }
    return None


PARSERS = (
    parse_up_down,
    parse_binance_price,
    parse_fdv_after_launch,
    parse_token_launch,
    parse_holdings_event,
    parse_public_sale,
    parse_subjective,
)


def _outcomes(m: dict) -> list[str] | None:
    """Outcome names, first the one `token_yes` stands for. None for Yes/No."""
    try:
        names = json.loads(m.get("outcomes") or "[]")
    except ValueError:
        return None
    if len(names) != 2 or [n.lower() for n in names] == ["yes", "no"]:
        return None
    return names


def parse_market(m: dict, event_title: str | None = None) -> dict:
    fee = m.get("feeSchedule") or {}
    out = {
        "id": m.get("id"),
        "question": m.get("question"),
        "slug": m.get("slug"),
        "event_title": event_title,
        "end_date": m.get("endDate"),
        "volume_total": float(m.get("volumeNum") or 0),
        "volume_24h": float(m.get("volume24hr") or 0),
        "liquidity": float(m.get("liquidityClob") or m.get("liquidity") or 0),
        "best_bid": float(m.get("bestBid") or 0),
        "best_ask": float(m.get("bestAsk") or 0),
        "last_price": float(m.get("lastTradePrice") or 0),
        "implied_yes": float(json.loads(m.get("outcomePrices", "[]"))[0]) if m.get("outcomePrices") else None,
        "one_hour_change": float(m.get("oneHourPriceChange") or 0),
        "one_day_change": float(m.get("oneDayPriceChange") or 0),
        "one_week_change": float(m.get("oneWeekPriceChange") or 0),
        "one_month_change": float(m.get("oneMonthPriceChange") or 0),
        "neg_risk": bool(m.get("negRisk")),
        "tick_size": m.get("orderPriceMinTickSize"),
        "condition_id": m.get("conditionId"),
        # Polymarket's taker fee is shares × fee_rate × price × (1 − price).
        "fee_rate": fee.get("rate", 0) if m.get("feesEnabled") else 0,
    }
    outcomes = _outcomes(m)
    if outcomes:
        out["outcomes"] = outcomes

    # Shares of v2 markets are identified by position IDs. Polymarket sends the
    # same numbers as token IDs so far, but its docs name this field.
    raw_ids = m.get("clobTokenIds")
    if m.get("version") == "v2":
        raw_ids = m.get("positionIds") or raw_ids
    if raw_ids:
        try:
            ids = json.loads(raw_ids) if isinstance(raw_ids, str) else raw_ids
            out["token_yes"] = ids[0] if len(ids) > 0 else None
            out["token_no"] = ids[1] if len(ids) > 1 else None
        except Exception:
            pass

    parsed = None
    for fn in PARSERS:
        try:
            parsed = fn(m)
        except Exception:
            parsed = None
        if parsed:
            break

    if parsed:
        out.update(parsed)
        out.setdefault("ambiguity", False)
    else:
        out["family"] = "unmatched"
        out["source"] = None
        out["ambiguity"] = True

    return out


# ---------- main ----------


def main():
    events = json.loads(DUMP.read_text())
    rows = []
    for e in events:
        for m in e.get("markets", []):
            if not m.get("active") or m.get("closed"):
                continue
            if not (m.get("description") or "").strip():
                continue
            rows.append(parse_market(m, event_title=e.get("title")))

    OUT.write_text(json.dumps(rows, separators=(",", ":")))

    by_family = Counter(r["family"] for r in rows)
    vol_by_family = defaultdict(float)
    for r in rows:
        vol_by_family[r["family"]] += r["volume_total"]
    total_vol = sum(vol_by_family.values()) or 1

    print(f"Wrote {OUT}")
    print(f"  parsed: {len(rows)} markets")
    print(f"  size:   {OUT.stat().st_size / 1024 / 1024:.2f} MB\n")

    print(f'{"family":<22}{"count":>8}{"%n":>8}{"volume":>16}{"%vol":>8}')
    print("-" * 64)
    order = [
        "binance_price", "up_down", "fdv_after_launch", "token_launch",
        "holdings_event", "public_sale", "subjective", "unmatched",
    ]
    for fam in order:
        n = by_family.get(fam, 0)
        v = vol_by_family.get(fam, 0)
        if n == 0:
            continue
        print(f'{fam:<22}{n:>8}{100*n/len(rows):>7.1f}%${v:>14,.0f}{100*v/total_vol:>7.1f}%')

    covered_pct = 100 * (1 - vol_by_family["unmatched"] / total_vol)
    print(f"\nCoverage: {covered_pct:.1f}% of volume parsed into a family.")


if __name__ == "__main__":
    main()
