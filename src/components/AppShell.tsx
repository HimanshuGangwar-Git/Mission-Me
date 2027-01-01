"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useApp } from "@/components/AppProvider";
import { Icon, type IconName } from "@/components/icons";
import { QuickAddSheet } from "@/components/QuickAddSheet";

type Tool = { href: string; label: string; icon: IconName };

// Phone bottom bar: Today, Calendar, + (Add anything), Notes, All.
const BAR_LEFT: Tool[] = [
  { href: "/", label: "Today", icon: "today" },
  { href: "/calendar", label: "Calendar", icon: "calendar" },
];
const BAR_RIGHT: Tool[] = [
  { href: "/notes", label: "Notes", icon: "notes" },
  { href: "/life", label: "All", icon: "all" },
];

// Laptop sidebar: every tool. Tools that are not built yet open a "coming soon" page.
const SIDEBAR: { heading: string | null; items: Tool[] }[] = [
  {
    heading: null,
    items: [
      { href: "/", label: "Today", icon: "today" },
      { href: "/calendar", label: "Calendar", icon: "calendar" },
      { href: "/reminders", label: "Reminders", icon: "reminder" },
      { href: "/notes", label: "Notes", icon: "notes" },
      { href: "/clock", label: "Clock", icon: "clock" },
      { href: "/life", label: "All", icon: "all" },
    ],
  },
  {
    heading: "Life",
    items: [
      { href: "/life/money", label: "Money", icon: "money" },
      { href: "/life/work", label: "Work", icon: "work" },
      { href: "/life/content", label: "Content", icon: "content" },
      { href: "/life/health", label: "Health", icon: "health" },
      { href: "/life/habits", label: "Habits", icon: "habits" },
      { href: "/life/journal", label: "Journal", icon: "journal" },
      { href: "/life/learning", label: "Learning", icon: "learning" },
      { href: "/life/people", label: "People", icon: "people" },
      { href: "/life/home", label: "Home & documents", icon: "home" },
    ],
  },
  {
    heading: null,
    items: [
      { href: "/review", label: "Review", icon: "review" },
      { href: "/search", label: "Search", icon: "search" },
      { href: "/settings", label: "Settings", icon: "settings" },
    ],
  },
];

// Full-screen flows have no navigation.
const FULL_SCREEN = ["/onboarding", "/debrief"];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const app = useApp();
  const hideNav = FULL_SCREEN.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  // "All" is active only on its own page. Tools below it keep their own highlight.
  const isActive = (href: string) => {
    if (href === "/" || href === "/life") return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  if (hideNav) {
    return <div className="min-h-dvh bg-sheet text-fg">{children}</div>;
  }

  return (
    <div className="min-h-dvh bg-top lg:flex">
      {/* Laptop sidebar (1024px and wider) */}
      <aside aria-label="Tools" className="on-top sticky top-0 hidden h-dvh w-64 shrink-0 flex-col overflow-y-auto px-4 py-6 text-top-fg lg:flex">
        <Link href="/" className="font-display px-3 pb-6 text-2xl font-bold">
          Mission Me
        </Link>
        <nav aria-label="Main" className="flex flex-col gap-4">
          {SIDEBAR.map((group, index) => (
            <div key={index} className="flex flex-col gap-1">
              {group.heading ? <p className="px-3 pb-1 text-[13px] font-semibold text-top-sub">{group.heading}</p> : null}
              <ul className="flex flex-col gap-1">
                {group.items.map((tool) => (
                  <li key={tool.href}>
                    <SideLink tool={tool} active={isActive(tool.href)} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Phone top area: the brand, search and settings. Each screen adds its own title below. */}
        <header className="on-top flex items-center justify-between px-5 pb-3 pt-[calc(env(safe-area-inset-top)+12px)] text-top-fg lg:hidden">
          <Link href="/" className="font-display text-xl font-bold">
            Mission Me
          </Link>
          <div className="flex items-center gap-2">
            <QuietLink href="/search" label="Search" icon="search" />
            <QuietLink href="/settings" label="Settings" icon="settings" />
          </div>
        </header>

        {!app.online ? (
          <p role="status" className="mx-5 mb-2 rounded-2xl bg-top-quiet px-4 py-3 text-[15px] text-top-quiet-fg lg:mx-10">
            You are offline. Showing saved data. Anything you add will sync when you reconnect.
          </p>
        ) : null}
        {/* Each screen draws its own top area and white sheet with the Screen component. */}
        <main id="main" className="flex min-w-0 flex-1 flex-col">
          {children}
        </main>
      </div>

      {/* Phone bottom bar (below 1024px) */}
      <nav aria-label="Main tools" className="fixed inset-x-0 bottom-0 z-40 bg-sheet pb-[env(safe-area-inset-bottom)] text-fg lg:hidden">
        <ul className="mx-auto grid h-[84px] max-w-md grid-cols-5 items-center px-2">
          {BAR_LEFT.map((tool) => (
            <li key={tool.href} className="flex justify-center">
              <BarLink tool={tool} active={isActive(tool.href)} />
            </li>
          ))}
          <li className="flex justify-center">
            <button
              type="button"
              onClick={app.openQuickAdd}
              aria-label="Add anything"
              className="tap grid h-14 w-14 place-items-center rounded-full bg-accent text-on-accent"
            >
              <Icon name="plus" strokeWidth={3} className="h-7 w-7" />
            </button>
          </li>
          {BAR_RIGHT.map((tool) => (
            <li key={tool.href} className="flex justify-center">
              <BarLink tool={tool} active={isActive(tool.href)} />
            </li>
          ))}
        </ul>
      </nav>

      <QuickAddSheet />
    </div>
  );
}

/** A round quiet button on the top area (search, settings). */
function QuietLink({ href, label, icon }: { href: string; label: string; icon: IconName }) {
  return (
    <Link href={href} aria-label={label} className="tap grid h-11 w-11 place-items-center rounded-full bg-top-quiet text-top-quiet-fg">
      <Icon name={icon} />
    </Link>
  );
}

function BarLink({ tool, active }: { tool: Tool; active: boolean }) {
  return (
    <Link
      href={tool.href}
      aria-current={active ? "page" : undefined}
      className={`tap flex flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[13px] ${
        active ? "font-bold text-fg" : "font-semibold text-muted"
      }`}
    >
      <Icon name={tool.icon} className={`h-[26px] w-[26px] ${active ? "fill-top-active" : ""}`} />
      <span>{tool.label}</span>
    </Link>
  );
}

function SideLink({ tool, active }: { tool: Tool; active: boolean }) {
  return (
    <Link
      href={tool.href}
      aria-current={active ? "page" : undefined}
      className={`tap flex items-center gap-3 rounded-full px-4 text-[15px] font-semibold ${
        active ? "bg-top-active text-top-active-fg" : "text-top-fg hover:bg-top-ring"
      }`}
    >
      <Icon name={tool.icon} className="h-5 w-5" />
      <span>{tool.label}</span>
    </Link>
  );
}
