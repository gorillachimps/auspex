import { fmtDaysLeft, fmtImpliedPct } from "@/lib/format";
import type { TableRow } from "@/lib/types";
import { HomeIntro } from "./HomeIntro";

/**
 * First view of the home page, rendered on the server: the headline and the
 * first markets as plain links. HomeShell reads the URL, so it can only render
 * in the browser, and on a phone that takes several seconds. Crawlers that
 * don't run scripts also get their links from here.
 */
export function HomeFallback({ rows }: { rows: TableRow[] }) {
  return (
    <main id="main" className="flex-1">
      <div className="mx-auto max-w-[1480px] px-4 pt-6 pb-4">
        <HomeIntro />
      </div>
      <ul className="mx-auto max-w-[1480px] divide-y divide-border border-t border-border">
        {rows.map((r) => (
          <li key={r.id}>
            <a
              href={`/markets/${r.slug}`}
              className="flex items-baseline justify-between gap-4 px-4 py-3 text-[13px] hover:text-accent"
            >
              <span className="font-medium leading-snug">{r.question}</span>
              <span className="tabular shrink-0 text-[12px] text-muted">
                {fmtImpliedPct(r.impliedYes)} · {fmtDaysLeft(r.endDate)}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
