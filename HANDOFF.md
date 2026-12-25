# Auspex — session handoff

**Live:** https://auspex.to
**Repo:** https://github.com/gorillachimps/auspex (public)
**Last updated:** 2026-12-25 (review fixes)

Single source of truth between sessions. Read top to bottom on start; update
on end. For the full architecture audit see **REVIEW.md**.

---

## TL;DR

Auspex is a Polymarket-backed crypto-bet screener + trading surface at
auspex.to. Builder-code attributed for retro/volume rewards (the friendly
profile name is kept out of all user-facing copy — only the bytes32 shows on
the operator `/builder` dashboard). Brand stands independent; Polymarket is
disclosed in the footer + onboarding only.

The product is well past MVP: screener with live prices, market detail with a
live order book / recent trades / depth chart / order-flow bar / interactive
price history, full trading (limit + market + sell + one-click close),
portfolio + activity + open orders, wallet tracker + leaderboard + social
follows, embeds, deposit addresses from Polymarket's own deposit service,
on-chain account auto-detect, a notifications inbox (fills + settlement +
**Trigger Radar** alerts), and legal pages.

Most recent work: the fixes from the 2026-12-25 review (next section).

---

## 2026-12-25 review fixes

- **New markets (V2).** Crypto markets created since 2026-12-01 trade on
  Polymarket's ExchangeV3 and hold their shares in new contracts. `/book` marks
  them with `"version": "v2"`. Orders for them are signed with `positionID`, and
  balances are read with asset type `CONDITIONAL-V2`. All addresses are in
  `lib/contracts.ts`, the version lookup is in `lib/marketInfo.ts`. When the
  version can't be read, nothing is signed.
- **Order safety** (`lib/polymarket.ts`, `lib/orderBook.ts`). A market order is
  signed with a price limit, at most 5% beyond the last price in the estimate.
  From $100 on the form asks for a second click, and the limit shown there stays
  until the order is signed. Once the book has passed that limit, the form asks
  for a new review, even if the price comes back. The Limit tab starts with the
  live price and keeps it until the user changes it.
  Price step and version come from the book the user saw, or from a fresh
  `/book`. An order that Polymarket doesn't answer clearly (no connection, 5xx,
  30 seconds without a reply) throws `OrderUnconfirmed`: it may have gone
  through, so the site never calls it failed and never sends it again.
- **Sign-in** (`lib/useAutoSignIn.ts`). The order form, /portfolio and /orders ask
  the wallet to sign in to Polymarket, once for each account. After that the page
  shows a button (`lib/sessionStep.ts`, `StepNotice`, `SessionNotice`).
- **Close** reads the book first and asks before it sells for much less than the
  value shown (`lib/usePositionActions.ts`, `LowOfferDialog`). Close all skips
  those positions and stops when a signature is declined.
- **Money is pUSD** and arrives through Polymarket's deposit service
  (`lib/deposit.ts`, `AddFundsDialog`). The Across bridge is gone.
- **Data API v2** (`lib/dataApi.ts`). The v1 routes were switched off, which had
  emptied the portfolio, activity, wallet, price chart and top holder panels.
- **Redeeming** goes through the router for V2 and the matching adapter for older
  markets (`lib/redeem.ts`). The gasless relayer accepts only the wallet its key
  belongs to (`lib/useCanRelay.ts`); everyone else is sent to Polymarket.
- **Rules.** Price markets are marked `touch` or `close` (`observation`). Only
  touch markets can trigger before the end. Distance is a share of the current
  price, and "between" markets use both limits.
- **Flip score** is the new name of the clarity score / Resolution Confidence.
- **Snapshot.** Both data jobs now rebuild the market list, so settled markets
  drop out at the next run. GitHub starts the jobs later than scheduled: over
  the last 100 runs the snapshot was renewed every 5 hours (median), at worst
  after 21.
- **Links.** `components/MarketLink.tsx` sends titles of markets Auspex doesn't
  list (closed ones, other subjects) to Polymarket.
- **Search and number filters** keep their text in `lib/useTypedQuery.ts` and
  write it to the address. Reading it back from there, as nuqs does, lost letters
  while the browser was busy.

---

## State of production — working flows

- **Wallet connect** via Privy (Polygon).
- **Onboarding**: works out the possible Polymarket account addresses of the
  connected wallet, checks which exist on Polygon and picks the one with the most
  money (`lib/polymarketAccounts.ts`, `/api/find-proxy`). Nothing is pasted.
  Places that need an account show a "Link account" button.
- **Funding**: deposit addresses from Polymarket's service, with the state of
  recent deposits (`AddFundsDialog`).
- **Trading**: limit + market orders with live order-book slippage estimate;
  sell + one-click close (single + close-all). Missing approvals are named before
  signing (`ApprovalNotice`), with a link to Polymarket for wallets the relayer
  doesn't serve. The builder code is on every order.
- **Live market data**: singleton WS (`polymarketWs`) → live order book,
  recent-trades ticker, live mid, top-50 live prices on the screener, whale-fill
  ticker, order-flow pressure bar.
- **Portfolio**: positions (shared store — one poll per funder), avg-entry +
  P&L, TotalBalance widget, CSV export. **Activity**: fill history.
  **Orders**: open orders + cancel/cancel-all.
- **Wallet tracker** (`/wallets/[address]`) + **leaderboard** + **follow feed**.
- **Notifications**: inbox (`useNotifications`) + browser notifications for
  fills, settlement/redeemable, and **Trigger Radar** (distance-to-trigger
  alerts — the flagship differentiator).
- **Embeds** (`/embed/[slug]`), legal pages, PWA install, first-visit tour.

### Data pipeline (cron)
- `data-refresh.yml` every 4 h: dump, parse, enrich; commits only the finished
  snapshot.
- `data-rebuild.yml` every 12 h: the same steps, and commits the raw files too.
- `leaderboard-stats.yml` daily.
- GitHub often starts these jobs an hour or more late. `/api/health` answers 503
  once the snapshot is older than 12 h.
- Data commits don't deploy the site. Its servers read the snapshot from GitHub.

---

## 2026-05-16 architecture review (see REVIEW.md for full detail)

Five parallel agents audited correctness / security / realtime / architecture
/ product. **No fund-loss bugs.** Shipped this session:

Review fixes:
- Shared positions store — one `/positions` poll per funder, not 4–5 (`296982d`)
- Global clickjacking headers, `frame-ancestors 'self'` (`0d4839f`)
- Auth-race guard, bridge spender assertion, sell-cap floor, large-market
  re-arm, defensive parses (`3ed08c5`)
- Realtime hygiene: WS stale-socket guard, whale-feed churn, unmount guards,
  pressure-bar prune (`e43d7e5`)
- Extract `lib/orderBook` (pure fill math) + dead-code removal (`81642fe`)

Follow-ups (this session):
- `/api/find-proxy` in-memory cache + per-IP rate limit
- Generic `lib/usePolledResource` (adopted in `useWalletTrades`; others can
  adopt incrementally)
- No-funder dead-end → inline "Link account" CTA (`lib/depositDialog`)
- **Trigger Radar** — distance-to-trigger alerts (flagship)
- Fixed providers bug: SettlementNotifications/FirstVisitTour/PwaInstallPrompt
  were mounted only in the non-Privy branch → never ran in production. Now a
  shared `GlobalChrome` in both branches.

---

## Deferred backlog (carried forward)

Refactors (behavior-touching — want UI verification):
1. **Adopt `usePolledResource`** in the remaining single-consumer loops
   (`useFollowedActivityFeed`, `ActivityView`, `BuilderStatsView`). NOT
   `useFillNotifications` (bespoke diffing) / `useBalanceAllowance` (SDK shape).

Features / infra:
2. **Full Web Push** (Service Worker + VAPID + backend) — current notifications
   are tab-open only.
3. **Disqus**: set `NEXT_PUBLIC_DISQUS_SHORTNAME` on Vercel to light up comments.
4. **Wallet code on demand**: load Privy and wagmi only when someone connects, so
   pages start faster.
5. **Onramper** fiat on-ramp widget.

Product (higher leverage — Builder Program now pays weekly USDC by attributed
volume, so driving fills = revenue):
6. **Farm mode** — reward-optimized maker placement.

**DO NOT SHIP — B5 in-app account creation.** The factory
`0xD3447596…` deploys proxies via `deploy(address[],bytes32[])` from a
Polymarket-controlled EOA with custom salts. Calling it ourselves makes a
"rogue" proxy invisible to polymarket.com → silent fund loss. Auto-detect
handles returning users; send new users to polymarket.com once.

---

## Key files

### Frontend
- `app/page.tsx` (screener), `app/markets/[slug]/page.tsx` (detail)
- `app/{portfolio,activity,orders,builder,leaderboard,wallets/[address]}/page.tsx`
- `app/embed/[slug]/page.tsx`, `app/providers.tsx` (GlobalChrome mounts)
- `app/api/find-proxy/route.ts` (Etherscan V2 lookup, cached + rate-limited)
- `components/OrderTicket.tsx` — limit/market/sell/approve (fill math now in
  `lib/orderBook`). Most-touched file.
- `components/AddFundsDialog.tsx` + `lib/deposit.ts` — deposit addresses
- `components/DepositWalletDialog.tsx` — onboarding + auto-detect
- `components/{ApprovalNotice,FundingBanner,ConnectButton,PositionCard,TotalBalance}.tsx`
- `components/Trigger{AlertButton,AlertsWatcher}.tsx` — Trigger Radar UI/mount

### Lib
- `lib/polymarketWs.ts` — singleton WS, ref-counted, stale-socket-guarded
- `lib/useLiveMarket.ts` — useLiveBook/Mid/LastTrade/MidMap/WhaleFeed/TradePressure
- `lib/orderBook.ts` — pure order-book math: `estimateMarketFill`,
  `marketPriceLimit`, `limitFillNow`
- `lib/orderRules.ts` — what the form refuses, and the texts for replies and
  errors
- `lib/polymarket.ts` — SDK wrapper (placeLimitOrder/placeMarketOrder);
  BUILDER_CODE here
- `lib/useClobSession.tsx` — auth state machine (gen-token guarded)
- `lib/useUserPositions.ts` — **shared** positions store (one poll/funder)
- `lib/usePolledResource.ts` — generic poll hook
- `lib/useTriggerAlerts.ts` + `lib/useTriggerAlertsWatcher.ts` — alerts
- `lib/useNotifications.ts` — inbox; `lib/depositDialog.ts` — open-dialog trigger

### Data pipeline (Python, repo root)
- `dump_crypto_events.py` → `parse_rules.py` → `enrich_state.py`
  (CryptoCompare fallback for Binance 451) → `.github/workflows/*.yml`

---

## Operational reference

### Production
- Domain: auspex.to (Porkbun, expires 2027-05-15, WHOIS-private)
- Host: Vercel Hobby, project `auspex` under "AC's projects"
- GitHub: gorillachimps/auspex (public)
- Builder code: `0x1cc4300fca20eb0449c32d3c56d937d0a46e172d2707a62860b5f5311f2b608b`
- Operator proxy: `0xb4fB45069b3f0F7C69937CA114849f5A8380DA04`
- Operator EOA: private (owner of the proxy above; derivable on-chain but not published here)

### Vercel env vars (Production)
- `NEXT_PUBLIC_PRIVY_APP_ID` — set
- `NEXT_PUBLIC_SITE_URL=https://auspex.to`
- `NEXT_PUBLIC_POLYGON_RPC_URL` — optional; without it `lib/polygonClient.ts` uses
  public addresses
- `POLYGONSCAN_API_KEY` — set (server-only; powers /api/find-proxy)
- `NEXT_PUBLIC_DISQUS_SHORTNAME` — **not set**; comments hidden until it is

### Local dev
```bash
cd ui
npm install --legacy-peer-deps   # recharts/react-19 peer ranges
npm run dev                       # http://localhost:3000
npm run build                     # prebuild syncs ../data → ui/data
```

### Quick verification
```bash
curl -s 'https://auspex.to/api/find-proxy?eoa=0x1111111111111111111111111111111111111111' | python3 -m json.tool
#   → { "proxy": …, "proxyType": "safe" | "proxy" | …, "signatureType": … }
curl -s 'https://auspex.to/api/health' | python3 -m json.tool
#   → status "ok", snapshotAgeSeconds below 43200
gh run list --workflow=data-refresh.yml --limit 5 --repo gorillachimps/auspex
```

---

## How to start the next session

1. Read this file + skim REVIEW.md (~5 min).
2. `git pull` (cron pushes frequent `data:` commits).
3. Health-check via the verification commands above.
4. Ask the user which track: **product** (copy-trade / farm mode — revenue via
   the Builder Program) or **remaining refactors** (Modal shell needs them at
   the keyboard; the rest are safe).
5. Update this file + REVIEW.md at session end.
