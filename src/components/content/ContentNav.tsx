"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/life/content", label: "Board" },
  { href: "/life/content/calendar", label: "Calendar" },
  { href: "/life/content/templates", label: "Templates" },
  { href: "/life/content/performance", label: "Performance" },
];

/** The Content sections. On a phone the tabs wrap onto more lines, so none is cut off. Every tab is at least 44px tall. */
export function ContentNav() {
  const path = usePathname();
  return (
    <nav aria-label="Content sections">
      <ul className="flex flex-wrap gap-2">
        {TABS.map((tab) => {
          const active = tab.href === "/life/content" ? path === tab.href : path.startsWith(tab.href);
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={`tap inline-flex items-center whitespace-nowrap rounded-full px-4 text-[15px] ${
                  active ? "bg-accent text-on-accent" : "bg-surface-2 text-fg"
                }`}
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
