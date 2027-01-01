import { Screen } from "@/components/Screen";
import Link from "next/link";

/** Shown for tools that are in the navigation but not built yet. It always gives one next action. */
export function ComingSoon({ title, text, next }: { title: string; text: string; next: { href: string; label: string } }) {
  return (
    <Screen title={title}>
      <section aria-label={title} className="flex flex-col gap-4">
        <p className="text-[16px] text-muted">{text}</p>
        <div>
          <Link href={next.href} className="tap inline-flex min-h-12 items-center rounded-full bg-accent px-5 font-semibold text-on-accent">
            {next.label}
          </Link>
        </div>
      </section>
    </Screen>
  );
}
