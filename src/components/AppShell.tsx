"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useApp } from "@/components/AppProvider";
import { QuickAddSheet } from "@/components/QuickAddSheet";

const ITEMS = [
  { href: "/", label: "Today", icon: "☀" },
  { href: "/plan", label: "Plan", icon: "▦" },
  { href: "/life", label: "Life", icon: "◎" },
  { href: "/review", label: "Review", icon: "✦" },
] as const;

// Full-screen flows have no navigation.
const FULL_SCREEN = ["/onboarding", "/debrief"];
// The Content board and calendar show six stages or seven days side by side, so they get a wider page.
const WIDE_PAGES = ["/life/content", "/life/content/calendar"];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const app = useApp();
  const hideNav = FULL_SCREEN.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));
  const initial = (app.profile.display_name || "M").trim().charAt(0).toUpperCase();

  if (hideNav) {
    return <div className="min-h-dvh">{children}</div>;
  }

  return (
    <div className="min-h-dvh md:flex">
      {/* Laptop sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col gap-1 border-r border-line bg-surface px-4 py-6 md:sticky md:top-0 md:flex md:h-dvh">
        <p className="font-display px-3 pb-4 text-xl font-semibold">Mission Me</p>
        <Link href="/search" className="tap flex items-center gap-3 rounded-xl px-3 text-muted hover:bg-surface-2" aria-current={pathname === "/search" ? "page" : undefined}>
          <span aria-hidden className="text-lg leading-none">⌕</span>
          <span className="text-[15px]">Search</span>
        </Link>
        {ITEMS.slice(0, 2).map((item) => (
          <NavLink key={item.href} item={item} active={isActive(item.href)} />
        ))}
        <button
          onClick={app.openQuickAdd}
          className="tap mt-2 flex items-center gap-3 rounded-xl bg-marigold px-3 font-semibold text-on-marigold"
        >
          <span aria-hidden className="text-lg">+</span> Quick Add
        </button>
        {ITEMS.slice(2).map((item) => (
          <NavLink key={item.href} item={item} active={isActive(item.href)} />
        ))}
        <div className="mt-auto">
          <Link href="/settings" className="tap flex items-center gap-3 rounded-xl px-3 hover:bg-surface-2" aria-current={pathname === "/settings" ? "page" : undefined}>
            <span className="grid h-8 w-8 place-items-center rounded-full bg-personal font-semibold text-on-personal" aria-hidden>{initial}</span>
            Settings
          </Link>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        {/* Phone header with avatar */}
        <header className="flex items-center justify-between px-4 pt-[calc(env(safe-area-inset-top)+12px)] md:hidden">
          <p className="font-display text-lg font-semibold">Mission Me</p>
          <div className="flex items-center gap-1">
            <Link href="/search" aria-label="Search" className="tap grid h-11 w-11 place-items-center rounded-full text-xl text-fg hover:bg-surface-2">
              <span aria-hidden>⌕</span>
            </Link>
            <Link href="/settings" aria-label="Settings" className="tap grid h-11 w-11 place-items-center rounded-full bg-personal font-semibold text-on-personal">
              {initial}
            </Link>
          </div>
        </header>
        {!app.online ? (
          <p role="status" className="mx-4 mt-2 rounded-xl bg-surface-2 px-3 py-2 text-sm">
            You are offline. Showing saved data. Quick Add entries will sync when you reconnect.
          </p>
        ) : null}
        {/* Only the wide Content pages change width, so forms and other pages keep their reading width. */}
        <main id="main" className={`mx-auto w-full ${WIDE_PAGES.includes(pathname) ? "max-w-6xl" : "max-w-3xl"} px-4 pb-32 pt-4 md:px-8 md:pb-12 md:pt-8`}>{children}</main>
      </div>

      {/* Phone bottom bar */}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
        <ul className="mx-auto grid max-w-md grid-cols-5 items-end">
          {ITEMS.slice(0, 2).map((item) => (
            <li key={item.href}>
              <NavLink item={item} active={isActive(item.href)} compact />
            </li>
          ))}
          <li className="flex justify-center">
            <button
              onClick={app.openQuickAdd}
              aria-label="Quick Add"
              className="tap -mt-5 grid h-14 w-14 place-items-center rounded-full bg-marigold text-2xl font-semibold text-on-marigold shadow-lg"
            >
              +
            </button>
          </li>
          {ITEMS.slice(2).map((item) => (
            <li key={item.href}>
              <NavLink item={item} active={isActive(item.href)} compact />
            </li>
          ))}
        </ul>
      </nav>

      <QuickAddSheet />
    </div>
  );
}

function NavLink({ item, active, compact }: { item: (typeof ITEMS)[number]; active: boolean; compact?: boolean }) {
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={`tap flex rounded-xl ${
        compact ? "flex-col items-center justify-center gap-0.5 px-2 py-2" : "flex-row items-center justify-start gap-3 px-3 py-2"
      } ${active ? "font-semibold text-fg" : "text-muted"}`}
    >
      <span aria-hidden className="text-lg leading-none">{item.icon}</span>
      <span className="text-xs md:text-[15px]">{item.label}</span>
    </Link>
  );
}
