"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useApp } from "@/components/AppProvider";
import { Screen } from "@/components/Screen";
import { EmptyBlock, ErrorBlock, Loading } from "@/components/ui";
import { loadContentData, type ContentData } from "@/lib/db/content";
import type { Db } from "@/lib/db/data";
import { isModuleOn, todayFor } from "@/lib/today";
import { ContentNav } from "./ContentNav";
import { reason } from "./shared";

export type ContentContext = {
  db: Db;
  userId: string;
  /** The user's day, in the app's time zone. */
  today: string;
  data: ContentData;
  /** Changes the rows on screen at once. Always pair it with the database save, and undo it if the save fails. */
  update: (change: (data: ContentData) => ContentData) => void;
  /** Reads every row again from the database. */
  reload: () => void;
};

/**
 * Every Content screen uses this. It checks the module is on, loads the rows, and shows the loading,
 * error and empty states. Children get the rows through `ctx`.
 */
export function ContentScreen({
  title,
  children,
  actions,
  showNav = true,
  back,
}: {
  title: ReactNode | ((ctx: ContentContext) => ReactNode);
  children: (ctx: ContentContext) => ReactNode;
  actions?: ReactNode;
  showNav?: boolean;
  back?: ReactNode;
}) {
  const app = useApp();
  const today = todayFor(app.profile);
  const [loaded, setLoaded] = useState<ContentData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadContentData(app.db, app.userId)
      .then((data) => {
        if (cancelled) return;
        setError(null);
        setLoaded(data);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(reason(e, "Could not load content."));
      });
    return () => {
      cancelled = true;
    };
  }, [app.db, app.userId, app.dataVersion]);

  const update = useCallback((change: (data: ContentData) => ContentData) => setLoaded((prev) => (prev ? change(prev) : prev)), []);
  const { bumpData } = app;
  const reload = useCallback(() => bumpData(), [bumpData]);

  if (!isModuleOn(app.profile, "content")) {
    return (
      <Screen title="Content">
        <EmptyBlock
          title="Content is switched off"
          text="Switch it on in Settings to use it."
          action={
            <Link href="/settings" className="tap inline-flex items-center font-semibold underline">
              Open Settings
            </Link>
          }
        />
      </Screen>
    );
  }
  if (!loaded) {
    return (
      <Screen title={typeof title === "function" ? "Content" : title}>
        {error ? (
          <ErrorBlock title="Content could not load" fix={`${error} Check your connection, then try again.`} onRetry={reload} />
        ) : (
          <Loading label="Loading content…" />
        )}
      </Screen>
    );
  }

  const ctx: ContentContext = { db: app.db, userId: app.userId, today, data: loaded, update, reload };
  const heading = typeof title === "function" ? title(ctx) : title;

  return (
    <Screen
      title={heading}
      wide
      actions={actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : undefined}
    >
      {back ? <div>{back}</div> : null}
      {showNav ? <ContentNav /> : null}
      {error ? <ErrorBlock title="Content did not refresh" fix={`${error} The list may be out of date.`} onRetry={reload} /> : null}
      {children(ctx)}
    </Screen>
  );
}
