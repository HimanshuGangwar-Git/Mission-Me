"use client";

import { useId, type ReactNode } from "react";

/** A titled block on the idea page. Each one is a labelled region, so screen readers can jump between them. */
export function Panel({ title, action, children, className = "" }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={`flex flex-col gap-4 rounded-2xl bg-surface p-5 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={headingId} className="font-display text-xl font-semibold">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}
