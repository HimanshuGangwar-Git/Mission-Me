"use client";

import Link from "next/link";
import { useApp } from "@/components/AppProvider";
import { Screen } from "@/components/Screen";
import { EmptyBlock } from "@/components/ui";
import { MODULES, isModuleOn } from "@/lib/today";

export default function LifePage() {
  const { profile } = useApp();
  const on = MODULES.filter((m) => isModuleOn(profile, m.key));
  return (
    <Screen title="All" subtitle="Every tool, and search">
      {on.length === 0 ? (
        <EmptyBlock
          title="All life modules are off"
          text="Switch a module back on in Settings to see it here."
          action={<Link href="/settings" className="font-semibold underline">Open Settings</Link>}
        />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {on.map((m) => (
            <li key={m.key}>
              <Link href={m.href} className="tap flex flex-col gap-1 rounded-2xl bg-surface p-5">
                <span className="font-display text-xl font-semibold">{m.label}</span>
                <span className="text-[15px] text-muted">{m.note}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted">Search everything from the search button at the top of the screen.</p>
    </Screen>
  );
}
