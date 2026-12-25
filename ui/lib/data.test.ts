import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { httpGetText } = vi.hoisted(() => ({ httpGetText: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("./httpGet", () => ({ httpGetText }));

const MIN = 60_000;
const NOW = Date.parse("2026-12-25T12:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * MIN).toISOString();

// What GitHub's CDN currently answers for each of the two files.
const remote = { slugs: ["old"], snapshotAt: ago(180) };

function markets(slugs: string[]): string {
  return JSON.stringify(
    slugs.map((slug) => ({
      id: slug,
      question: `${slug}?`,
      slug,
      family: "unmatched",
    })),
  );
}

const dataDownloads = () =>
  httpGetText.mock.calls.filter(([url]) => url.includes("enriched-markets"))
    .length;

/** A fresh copy of the module, i.e. a cold server instance. */
async function coldInstance() {
  vi.resetModules();
  const { getMarkets, getSnapshotMeta } = await import("./data");
  return {
    slugs: async () => (await getMarkets()).map((r) => r.slug),
    snapshotAt: async () => (await getSnapshotMeta()).snapshotAt,
  };
}

describe("snapshot loader", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    remote.slugs = ["old"];
    remote.snapshotAt = ago(180);
    httpGetText.mockReset().mockImplementation(async (url: string) =>
      url.includes("snapshot-meta")
        ? JSON.stringify({ snapshotAt: remote.snapshotAt })
        : markets(remote.slugs),
    );
  });
  afterEach(() => vi.useRealTimers());

  it("switches to a newer snapshot and downloads an unchanged one only once", async () => {
    const site = await coldInstance();
    expect(await site.slugs()).toEqual(["old"]);
    vi.setSystemTime(NOW + 6 * MIN);
    await site.slugs();
    expect(dataDownloads()).toBe(1);

    remote.slugs = ["new"];
    remote.snapshotAt = ago(5);
    vi.setSystemTime(NOW + 12 * MIN);
    expect(await site.slugs()).toEqual(["new"]);
    expect(dataDownloads()).toBe(2);
    vi.setSystemTime(NOW + 60 * MIN);
    await site.slugs();
    expect(dataDownloads()).toBe(2);
  });

  it("recovers when a running instance gets the new meta with the old data", async () => {
    const site = await coldInstance();
    await site.slugs();
    remote.snapshotAt = new Date(NOW + 5 * MIN).toISOString();
    vi.setSystemTime(NOW + 6 * MIN);
    expect(await site.slugs()).toEqual(["old"]);

    remote.slugs = ["new"];
    vi.setSystemTime(NOW + 12 * MIN);
    expect(await site.slugs()).toEqual(["new"]);
  });

  it("recovers when a cold instance starts in that gap", async () => {
    remote.snapshotAt = ago(1);
    const site = await coldInstance();
    expect(await site.slugs()).toEqual(["old"]);

    remote.slugs = ["new"];
    vi.setSystemTime(NOW + 6 * MIN);
    expect(await site.slugs()).toEqual(["new"]);
  });

  it("keeps its copy when an edge answers with an older snapshot or not at all", async () => {
    remote.slugs = ["new"];
    remote.snapshotAt = ago(1);
    const site = await coldInstance();
    await site.slugs();

    remote.slugs = ["old"];
    remote.snapshotAt = ago(180);
    vi.setSystemTime(NOW + 6 * MIN);
    expect(await site.slugs()).toEqual(["new"]);
    expect(await site.snapshotAt()).toBe(ago(1));

    httpGetText.mockResolvedValue(null);
    vi.setSystemTime(NOW + 12 * MIN);
    expect(await site.slugs()).toEqual(["new"]);
  });
});
