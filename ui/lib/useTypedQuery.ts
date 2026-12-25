"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQueryStates, type parseAsString } from "nuqs";

/**
 * Texts that the user types and that the page's address keeps, such as a search.
 *
 * The address follows with a delay. While the browser is busy, it can still show
 * an older text after a newer one was typed, and so can the state that nuqs
 * reads from it. So the texts live here. One is taken from the address only when
 * something else has put it there: a link or the back button.
 */
export function useTypedQuery<K extends string>(
  parsers: Record<K, typeof parseAsString>,
): [Record<K, string>, (change: Partial<Record<K, string>>) => void] {
  type Texts = Record<K, string>;
  const params = useSearchParams();
  const names = Object.keys(parsers) as K[];
  const address = JSON.stringify(
    Object.fromEntries(names.map((name) => [name, params.get(name) ?? ""])),
  );
  const [texts, setTexts] = useState<Texts>(() => JSON.parse(address));
  const [, write] = useQueryStates(parsers, { shallow: true });

  // What the address said last, followed by what has been written to it since.
  // Those arrive in this order, though some may be skipped.
  const written = useRef([address]);
  useEffect(() => {
    const i = written.current.indexOf(address);
    if (i >= 0) {
      written.current = written.current.slice(i);
      return;
    }
    written.current = [address];
    setTexts(JSON.parse(address));
  }, [address]);

  const change = useCallback(
    (part: Partial<Texts>) => {
      const next: Texts = { ...JSON.parse(written.current.at(-1)!), ...part };
      written.current.push(JSON.stringify(next));
      setTexts(next);
      // An empty text leaves the address.
      write(
        Object.fromEntries(
          Object.entries(next).map(([name, text]) => [name, text || null]),
        ) as Parameters<typeof write>[0],
      );
    },
    [write],
  );
  return [texts, change];
}
