import "server-only";
import http from "node:http";
import https from "node:https";
import { createGunzip } from "node:zlib";

/** GET a URL and return its body as text, or null on any failure (network
 *  error, non-2xx status, timeout).
 *
 *  Uses node:http(s) instead of fetch() on purpose. Next.js patches fetch():
 *  every fetch() made while a page renders joins that page's ISR bookkeeping,
 *  and the page's revalidate window becomes the shortest `next.revalidate`
 *  among them. The snapshot and live-price loaders keep their own in-process
 *  caches, so their requests must not shorten the windows the pages declare.
 *  (The 4.6 MB snapshot is also over the 2 MB Data Cache item limit, so
 *  fetch() never cached it anyway.) */
export function httpGetText(url: string, timeoutMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(deadline);
      resolve(value);
    };
    const client = url.startsWith("http://") ? http : https;
    const req = client.get(
      url,
      { headers: { "accept-encoding": "gzip", "user-agent": "auspex/1.0 (+https://auspex.to)" } },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status < 200 || status >= 300) {
          res.resume();
          finish(null);
          return;
        }
        const body = res.headers["content-encoding"] === "gzip" ? res.pipe(createGunzip()) : res;
        const chunks: Buffer[] = [];
        body.on("data", (chunk: Buffer) => chunks.push(chunk));
        body.on("end", () => finish(Buffer.concat(chunks).toString("utf-8")));
        body.on("error", () => finish(null));
      },
    );
    req.on("error", () => finish(null));
    // Total deadline (like AbortSignal.timeout), not just a socket idle timeout.
    const deadline = setTimeout(() => {
      req.destroy();
      finish(null);
    }, timeoutMs);
  });
}
