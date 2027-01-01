import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/icons";

/**
 * The frame for every screen: a coloured top area with the title (and optional date, actions or
 * summary) above a white sheet with 28px top corners. Lists and forms go in the sheet.
 */
export function Screen({
  title,
  subtitle,
  actions,
  back,
  top,
  side,
  wide = false,
  children,
}: {
  title: ReactNode;
  /** A short line under the title, for example the date. */
  subtitle?: ReactNode;
  /** Buttons on the right of the title, for example a pill button. */
  actions?: ReactNode;
  /** Shows a round back button above the title. */
  back?: { href: string; label: string };
  /** Anything big under the title inside the top area, for example a total or the day's dial. */
  top?: ReactNode;
  /**
   * Laptop only (1024px and wider): a third column. The top area becomes a left column, the sheet is
   * split into two columns (children, then side). On phones the side content follows the children.
   */
  side?: ReactNode;
  /** Wider layout for boards and calendars. */
  wide?: boolean;
  children: ReactNode;
}) {
  const width = wide ? "max-w-6xl" : "max-w-3xl";
  const split = side !== undefined;
  return (
    <div className={`flex min-h-dvh flex-col ${split ? "lg:flex-row" : ""}`}>
      <div className={`on-top bg-top text-top-fg ${split ? "lg:sticky lg:top-0 lg:h-dvh lg:w-[360px] lg:shrink-0 lg:overflow-y-auto" : "w-full"}`}>
        <div className={`mx-auto w-full ${split ? "" : width} px-5 pb-7 pt-2 lg:px-10`}>
          {back ? (
            <Link href={back.href} aria-label={back.label} className="tap mb-2 grid h-11 w-11 place-items-center rounded-full bg-top-quiet text-top-quiet-fg">
              <Icon name="back" />
            </Link>
          ) : null}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="font-display text-[28px] font-bold leading-[1.1]">{title}</h1>
              {subtitle ? <p className="mt-1 text-[15px] text-top-sub">{subtitle}</p> : null}
            </div>
            {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
          </div>
          {top ? <div className="mt-5">{top}</div> : null}
        </div>
      </div>
      {split ? (
        <div className="flex min-w-0 flex-1 flex-col rounded-t-[28px] bg-sheet text-fg lg:flex-row lg:rounded-none lg:rounded-tl-[28px]">
          <div className="flex min-w-0 flex-1 flex-col gap-6 px-5 pb-10 pt-6 md:px-8 lg:px-10 lg:pb-12">{children}</div>
          <div className="flex flex-col gap-6 px-5 pb-32 pt-6 md:px-8 lg:w-[360px] lg:shrink-0 lg:border-l lg:border-line lg:px-6 lg:pb-12">{side}</div>
        </div>
      ) : (
        <div className="flex-1 rounded-t-[28px] bg-sheet text-fg">
          <div className={`mx-auto flex w-full ${width} flex-col gap-6 px-5 pb-32 pt-6 md:px-8 lg:px-10 lg:pb-12`}>{children}</div>
        </div>
      )}
    </div>
  );
}
