"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/life/money", label: "Overview" },
  { href: "/life/money/accounts", label: "Accounts" },
  { href: "/life/money/budgets", label: "Budgets" },
  { href: "/life/money/bills", label: "Bills" },
  { href: "/life/money/savings", label: "Savings" },
  { href: "/life/money/lending", label: "Lent & borrowed" },
  { href: "/life/money/investments", label: "Investments" },
  { href: "/life/money/net-worth", label: "Net worth" },
  { href: "/life/money/import", label: "Import" },
];

/** The Money sections. Scrolls sideways on a phone, and every tab is at least 44px tall. */
export function MoneyNav() {
  const path = usePathname();
  return (
    <nav aria-label="Money sections" className="-mx-1 overflow-x-auto">
      <ul className="flex w-max gap-2 px-1 pb-1">
        {TABS.map((tab) => {
          const active = tab.href === "/life/money" ? path === tab.href : path.startsWith(tab.href);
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
