"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button, EmptyBlock, ErrorBlock, Loading, inputClass } from "@/components/ui";
import { readParam, useMounted } from "@/components/useClientValue";
import { runSearch, type SearchOutcome } from "@/lib/db/search";
import { describeError, explainError } from "@/lib/errors";
import { SEARCH_MAX_CHARS, SEARCH_MIN_CHARS, cleanQuery, groupHits, highlightParts } from "@/lib/search";
import { formatDate } from "@/lib/time";

/** The answer to one search. It is kept with the query it answers, so a slow old answer never shows for a new query. */
type Answer = { query: string; outcome: SearchOutcome | null; error: string | null };

export function SearchScreen() {
  const app = useApp();
  const mounted = useMounted();
  const [typed, setTyped] = useState<string | null>(null);
  // The text in the box: what the user typed, or the ?q= in the address on arrival.
  const text = typed ?? (mounted ? (readParam("q") ?? "").slice(0, SEARCH_MAX_CHARS) : "");
  const [query, setQuery] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Wait for a pause in typing before searching, so each keystroke does not send a request.
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(cleanQuery(text)), 300);
    return () => window.clearTimeout(timer);
  }, [text]);

  // Keep the address in step with the search, so it can be shared or come back to. A short word in progress leaves it alone.
  useEffect(() => {
    if (!mounted) return;
    if (query === null && text.trim() !== "") return;
    window.history.replaceState(null, "", query ? `/search?q=${encodeURIComponent(query)}` : "/search");
  }, [mounted, query, text]);

  useEffect(() => {
    if (!query) return;
    let cancelled = false;
    runSearch(app.db, app.userId, query).then(
      (outcome) => {
        if (!cancelled) setAnswer({ query, outcome, error: null });
      },
      (e: unknown) => {
        if (!cancelled) setAnswer({ query, outcome: null, error: describeError(e) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [app.db, app.userId, query, attempt]);

  // Only an answer to the current query counts. Until it arrives, the screen shows that a search is running.
  const current = query !== null && answer?.query === query ? answer : null;
  const loading = query !== null && current === null;
  const outcome = current?.outcome ?? null;
  const error = current?.error ?? null;
  const groups = useMemo(() => (outcome ? groupHits(outcome.hits) : []), [outcome]);
  const tooShort = text.trim().length > 0 && text.trim().length < SEARCH_MIN_CHARS;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-3xl font-semibold">Search</h1>
        <label htmlFor="search-q" className="sr-only">
          Search everything
        </label>
        <input
          id="search-q"
          type="search"
          autoFocus
          value={text}
          maxLength={SEARCH_MAX_CHARS}
          onChange={(e) => setTyped(e.target.value)}
          placeholder="A name, a word, a place"
          aria-describedby="search-hint"
          className={`${inputClass} text-[17px]`}
        />
        <p id="search-hint" className={`text-sm ${tooShort ? "text-danger" : "text-muted"}`}>
          {tooShort
            ? `Type at least ${SEARCH_MIN_CHARS} letters.`
            : "Searches tasks, journal, people, learning, health, home, documents, content, money, work and habits."}
        </p>
      </div>

      {error ? (
        (() => {
          const explained = explainError(error);
          return <ErrorBlock title={explained.title} fix={explained.fix} onRetry={() => setAttempt((n) => n + 1)} />;
        })()
      ) : null}

      {loading && query ? <Loading label="Searching…" /> : null}

      {outcome && query ? (
        <>
          {outcome.failedModules.length > 0 ? (
            <div role="alert" className="flex flex-col gap-2 rounded-2xl border border-danger/40 bg-surface p-4">
              <p className="text-[15px]">Some areas could not be searched: {outcome.failedModules.join(", ")}. Results from the other areas are shown.</p>
              <div>
                <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
                  Search again
                </Button>
              </div>
            </div>
          ) : null}

          {outcome.hits.length === 0 && outcome.failedModules.length === 0 ? (
            <EmptyBlock title={`Nothing matches “${query}”`} text="Try a shorter word, check the spelling, or search for a name or a place." />
          ) : null}

          {outcome.hits.length > 0 ? (
            <p className="text-sm text-muted" aria-live="polite">
              {outcome.hits.length} result{outcome.hits.length === 1 ? "" : "s"} for “{query}”
            </p>
          ) : null}

          {groups.map((group) => (
            <section key={group.module} aria-labelledby={`group-${group.module}`} className="flex flex-col gap-2">
              <h2 id={`group-${group.module}`} className="font-display text-lg font-semibold">
                {group.module} <span className="text-sm font-normal text-muted">({group.hits.length})</span>
              </h2>
              <ul className="flex flex-col gap-2">
                {group.hits.map((hit) => (
                  <li key={`${hit.module}-${hit.id}`}>
                    <Link href={hit.href} className="tap flex flex-col gap-0.5 rounded-xl bg-surface px-4 py-3 hover:bg-surface-2">
                      <span className="font-semibold">
                        {highlightParts(hit.title, query).map((part, i) =>
                          part.match ? (
                            <mark key={i} className="rounded bg-marigold/40 px-0.5 text-fg">
                              {part.text}
                            </mark>
                          ) : (
                            <span key={i}>{part.text}</span>
                          ),
                        )}
                      </span>
                      {hit.subtitle || hit.date ? (
                        <span className="text-sm text-muted">
                          {hit.subtitle}
                          {hit.subtitle && hit.date ? " · " : ""}
                          {hit.date ? formatDate(hit.date) : ""}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      ) : null}
    </div>
  );
}
