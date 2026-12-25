import "server-only";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { EnrichedMarketSchema, projectToRow, type TableRow, type EnrichedMarket } from "./types";
import { httpGetText } from "./httpGet";

// Look for the enriched snapshot in the in-repo copy first (the one Vercel
// deploys), then fall back to the parent pipeline dir for local-dev where the
// Python pipeline writes directly to ../data/. The `prebuild` script in
// package.json copies the parent file into ./data before `next build` so
// production always has a current snapshot.
const DATA_CANDIDATES = [
  path.resolve(process.cwd(), "data", "enriched-markets.json"),
  path.resolve(process.cwd(), "..", "data", "enriched-markets.json"),
];

// Sidecar file written by scripts/sync-data.mjs at build time. Carries the
// SOURCE snapshot's mtime through to runtime — necessary because Vercel's
// serverless packaging normalises file mtimes, so stat()-based freshness
// would always read as either epoch or build-time, never the real age.
const META_CANDIDATES = [
  path.resolve(process.cwd(), "data", "snapshot-meta.json"),
  path.resolve(process.cwd(), "..", "data", "snapshot-meta.json"),
];

async function resolveFirst(paths: string[]): Promise<string | null> {
  for (const p of paths) {
    try {
      await stat(p);
      return p;
    } catch {
      // try next candidate
    }
  }
  return null;
}

async function resolveDataPath(): Promise<string> {
  const p = await resolveFirst(DATA_CANDIDATES);
  if (p) return p;
  throw new Error(
    `enriched-markets.json not found in any of: ${DATA_CANDIDATES.join(", ")}`,
  );
}

// ---------------------------------------------------------------------------
// Snapshot sourcing: GitHub or the bundled copy, whichever is newer.
//
// The pipeline commits a fresh snapshot every few hours. Each of those commits
// used to trigger a Vercel rebuild — ~21 CPU-minutes producing byte-identical
// CODE, which was 87% of the August bill ($15.06 of $17.35). Production now
// reads the snapshot over HTTPS from the repo's raw endpoint, so data freshness
// is decoupled from deploys and data-only commits skip the build entirely
// (see ui/vercel.json's ignoreCommand).
//
// The on-disk copy (synced into ./data by the `prebuild` script) is used when
// the fetch fails and as long as GitHub has nothing newer. The snapshot-age chip
// shows its age.
const REMOTE_BASE =
  process.env.SNAPSHOT_BASE_URL ??
  "https://raw.githubusercontent.com/gorillachimps/auspex/main/data";
const REMOTE_TIMEOUT_MS = 8_000;
// How often a warm instance checks whether the pipeline has committed a new
// snapshot. The check downloads only the 50-byte snapshot-meta.json; the
// 4.6 MB snapshot is downloaded and parsed again only when its snapshotAt
// changes, which happens a few times a day. A full parse plus schema pass
// costs ~150-280 ms of CPU out of the Hobby plan's 4 CPU-hours per rolling
// 30 days, so the earlier full parse every 30 minutes per instance was mostly
// spent on an unchanged file. raw.githubusercontent.com caches files
// for 5 minutes, so checking more often than this would not see changes sooner.
const META_CHECK_INTERVAL_MS = 5 * 60_000;
// GitHub caches the meta and the data file separately, so for up to 5 minutes
// after a commit the new meta can arrive with the old data. A copy loaded this
// soon after its snapshotAt is downloaded again at the next check; otherwise
// the old rows would pass for current until the following snapshot, hours
// later. The pipeline commits within a second of snapshotAt, so 10 minutes
// leaves a margin.
const PAIR_SETTLE_MS = 10 * 60_000;

// Plain node:https rather than fetch(), so these requests don't shorten the
// ISR windows of the pages that read the snapshot (see lib/httpGet.ts).
function fetchRemote(name: string): Promise<string | null> {
  return httpGetText(`${REMOTE_BASE}/${name}`, REMOTE_TIMEOUT_MS);
}

function parseSnapshotAt(metaText: string): string | null {
  try {
    const meta = JSON.parse(metaText) as { snapshotAt?: string };
    if (meta.snapshotAt && !Number.isNaN(Date.parse(meta.snapshotAt))) {
      return meta.snapshotAt;
    }
  } catch {
    // malformed meta — treat as absent
  }
  return null;
}

/** When the snapshot bundled with this build was made. Prefers the sidecar meta
 *  written at build time; falls back to file mtime so local-dev (where the meta
 *  file may not exist yet) still works. */
async function bundledSnapshotAt(): Promise<string> {
  const metaPath = await resolveFirst(META_CANDIDATES);
  if (metaPath) {
    try {
      const fromMeta = parseSnapshotAt(await readFile(metaPath, "utf-8"));
      if (fromMeta) return fromMeta;
    } catch {
      // ignore unreadable meta; fall back to mtime
    }
  }
  return (await stat(await resolveDataPath())).mtime.toISOString();
}

type Loaded = {
  rows: TableRow[];
  raw: EnrichedMarket[];
  snapshotAt: string;
  /** Which source served this copy — surfaced by /api/health for debugging. */
  source: "remote" | "disk";
};

let cached: (Loaded & { at: number; settled: boolean }) | null = null;
let refreshing: Promise<Loaded> | null = null;

function load(): Promise<Loaded> {
  if (cached && Date.now() - cached.at < META_CHECK_INTERVAL_MS) {
    return Promise.resolve(cached);
  }
  // Requests that arrive together on a cold or expired instance share one
  // refresh instead of each downloading and parsing the snapshot.
  if (!refreshing) {
    refreshing = refresh().finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

async function refresh(): Promise<Loaded> {
  if (cached?.settled) {
    const meta = await fetchRemote("snapshot-meta.json");
    const metaAt = meta ? parseSnapshotAt(meta) : null;
    // Keep the parsed copy unless the remote snapshot is newer. A CDN edge
    // still serving an older meta must not make this instance step back to
    // older data.
    if (metaAt === null || Date.parse(metaAt) <= Date.parse(cached.snapshotAt)) {
      cached = { ...cached, at: Date.now() };
      return cached;
    }
  }

  // Data and meta are fetched together and adopted only as a PAIR: pairing a
  // fresh snapshot with a stale age (or vice versa) would make the freshness
  // chip lie, which is worse than serving the older disk copy.
  const [remoteData, remoteMeta] = await Promise.all([
    fetchRemote("enriched-markets.json"),
    fetchRemote("snapshot-meta.json"),
  ]);
  const remoteAt = remoteMeta ? parseSnapshotAt(remoteMeta) : null;
  if (
    cached &&
    !(
      remoteData &&
      remoteAt &&
      Date.parse(remoteAt) >= Date.parse(cached.snapshotAt)
    )
  ) {
    // The download failed, or a CDN edge answered with an older snapshot. The
    // copy in memory is the better one; keep it and retry later.
    cached = { ...cached, at: Date.now() };
    return cached;
  }

  // A cold instance uses the bundled snapshot unless GitHub has a newer one.
  // For some minutes after a push GitHub still serves the previous files, and
  // those can lack fields that this build's code relies on.
  const bundledAt = cached ? null : await bundledSnapshotAt();
  let buf: string;
  let snapshotAt: string;
  let source: Loaded["source"];
  if (
    remoteData &&
    remoteAt &&
    !(bundledAt && Date.parse(remoteAt) <= Date.parse(bundledAt))
  ) {
    buf = remoteData;
    snapshotAt = remoteAt;
    source = "remote";
  } else {
    buf = await readFile(await resolveDataPath(), "utf-8");
    snapshotAt = bundledAt!;
    source = "disk";
  }

  const parsed: unknown = JSON.parse(buf);
  if (!Array.isArray(parsed)) {
    throw new Error("enriched-markets.json: expected top-level array");
  }
  const raw: EnrichedMarket[] = [];
  let dropped = 0;
  const dropSample: string[] = [];
  for (const r of parsed) {
    const result = EnrichedMarketSchema.safeParse(r);
    if (result.success) {
      raw.push(result.data);
      continue;
    }
    dropped++;
    if (dropSample.length < 3) {
      const rec = r as { slug?: string };
      dropSample.push(
        `${rec.slug ?? "?"}: ${result.error.issues
          .map((i) => i.path.join("."))
          .join(",")}`,
      );
    }
  }
  if (dropped > 0) {
    // Don't silently lose markets to schema drift — surface it. (This is how
    // ~72 markets vanished on a `source: null` the schema used to reject.)
    console.warn(
      `[data] dropped ${dropped}/${parsed.length} markets failing schema — sample: ${dropSample.join(" | ")}`,
    );
  }
  if (raw.length === 0) {
    // An empty parse would blank the whole site. If the remote copy is somehow
    // truncated/garbage, prefer the last good in-process copy over serving
    // nothing; only when there's no cache at all do we surface the failure.
    if (cached) {
      console.warn("[data] snapshot parsed to 0 markets — keeping prior copy");
      return cached;
    }
    throw new Error(`enriched-markets.json (${source}): parsed to 0 markets`);
  }
  const rows = raw.map(projectToRow);
  const settled =
    source === "disk" || Date.now() - Date.parse(snapshotAt) >= PAIR_SETTLE_MS;
  cached = { rows, raw, snapshotAt, source, at: Date.now(), settled };
  return cached;
}

export async function getMarkets(): Promise<TableRow[]> {
  const { rows } = await load();
  return rows;
}

/** Markets for the home list and the API, most traded first. Leaves out Up/Down
 *  rounds that are over: they last minutes to hours, so between two data
 *  refreshes most of the listed ones end. */
export async function getRankedMarkets(): Promise<TableRow[]> {
  const now = Date.now();
  return (await getMarkets())
    .filter(
      (r) => r.family !== "up_down" || !(Date.parse(r.endDate ?? "") <= now),
    )
    .sort((a, b) => b.volumeTotal - a.volumeTotal);
}

export async function getRawMarkets(): Promise<EnrichedMarket[]> {
  const { raw } = await load();
  return raw;
}

export async function getSnapshotMeta(): Promise<{
  snapshotAt: string;
  total: number;
  source: "remote" | "disk";
}> {
  const { snapshotAt, rows, source } = await load();
  return { snapshotAt, total: rows.length, source };
}

/** Gamma occasionally suffixes a market slug with a volatile run of numeric ids
 *  after the year — e.g. `…-december-31-2026-416-954-417-853-…`. That run drifts
 *  between data rebuilds (the same market comes back with a different tail), so a
 *  link minted by one build 404s against the next. Strip the tail down to the
 *  year to recover the stable base. Slugs without such a tail are returned
 *  unchanged (the year must be followed by at least one more numeric group). */
function stableSlugBase(slug: string): string {
  return slug.replace(/(-20\d\d)(-\d+)+$/, "$1");
}

export async function getMarketBySlug(slug: string): Promise<TableRow | null> {
  const { rows } = await load();
  const exact = rows.find((r) => r.slug === slug);
  if (exact) return exact;
  // Fall back to the stable year-anchored base so a drifted/older link still
  // resolves. Only runs when the exact match already failed (would 404), so it
  // can only turn a dead link live — never redirect a currently-working page.
  const base = stableSlugBase(slug);
  if (base === slug) return null;
  return rows.find((r) => stableSlugBase(r.slug) === base) ?? null;
}

/** Polymarket's condition id, which its trade and holder lists are keyed by.
 *  Kept out of TableRow because only the market page needs it. */
export async function getConditionId(marketId: string): Promise<string | null> {
  const { raw } = await load();
  return raw.find((m) => m.id === marketId)?.condition_id ?? null;
}

/** Look up full rows for a set of market ids. Used by Trigger Radar's watcher
 *  so it can evaluate exactly the markets the user armed an alert on — at any
 *  volume rank — instead of scanning only the top-N-by-volume slice. Returns
 *  only the ids present in the current snapshot (resolved/expired markets that
 *  the pipeline has dropped won't appear). */
export async function getMarketsByIds(ids: string[]): Promise<TableRow[]> {
  const { rows } = await load();
  const wanted = new Set(ids.map((id) => String(id)));
  return rows.filter((r) => wanted.has(r.id));
}

export type MarketLookupEntry = {
  /** Either `tokenYes` or `tokenNo` matched. */
  tokenId: string;
  marketId: string;
  question: string;
  slug: string;
  family: TableRow["family"];
  outcome: "yes" | "no";
  impliedYes: number | null;
  /** Polymarket tick size — needed to submit valid orders against this
   *  token. Null when the snapshot didn't capture one (defaults to 0.01
   *  on the caller side). */
  tickSize: number | null;
  /** "Negative risk" multi-leg flag. Threaded into placeMarketOrder. */
  negRisk: boolean;
};

/** Look up market info for a batch of conditional-token IDs (asset IDs). Used
 *  by /orders, /builder and /portfolio to display human-readable market names
 *  alongside opaque uint256 token hashes. */
export async function getMarketsByTokens(
  tokenIds: string[],
): Promise<Record<string, MarketLookupEntry>> {
  const { rows } = await load();
  const wanted = new Set(tokenIds.map((t) => String(t)));
  const out: Record<string, MarketLookupEntry> = {};
  for (const r of rows) {
    if (r.tokenYes && wanted.has(r.tokenYes)) {
      out[r.tokenYes] = {
        tokenId: r.tokenYes,
        marketId: r.id,
        question: r.question,
        slug: r.slug,
        family: r.family,
        outcome: "yes",
        impliedYes: r.impliedYes,
        tickSize: r.tickSize,
        negRisk: r.negRisk,
      };
    }
    if (r.tokenNo && wanted.has(r.tokenNo)) {
      out[r.tokenNo] = {
        tokenId: r.tokenNo,
        marketId: r.id,
        question: r.question,
        slug: r.slug,
        family: r.family,
        outcome: "no",
        impliedYes: r.impliedYes,
        tickSize: r.tickSize,
        negRisk: r.negRisk,
      };
    }
  }
  return out;
}
