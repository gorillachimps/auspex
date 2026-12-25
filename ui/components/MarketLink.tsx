"use client";

import { ExternalLink } from "lucide-react";
import { cn } from "@/lib/cn";

/** Where a market's title leads: its page here when Auspex lists the market,
 *  and Polymarket for the rest. Those are closed or not about crypto. */
export function marketLinkProps(slug: string, listed: boolean) {
  return listed
    ? { href: `/markets/${slug}` }
    : {
        href: `https://polymarket.com/market/${slug}`,
        target: "_blank",
        rel: "noopener noreferrer",
      };
}

export function MarketLink({
  slug,
  title,
  listed,
  className,
}: {
  slug: string | undefined;
  title: string | undefined;
  /** Whether Auspex has a page for it. */
  listed: boolean;
  className?: string;
}) {
  const text = title || "—";
  if (!slug) return <span className={className}>{text}</span>;
  return (
    <a
      {...marketLinkProps(slug, listed)}
      title={listed ? text : `${text} (opens on Polymarket)`}
      className={cn("hover:text-accent hover:underline", className)}
    >
      {text}
      {listed ? null : (
        <ExternalLink
          className="ml-1 inline h-3 w-3 align-[-1px] text-muted-2"
          aria-hidden="true"
        />
      )}
    </a>
  );
}
