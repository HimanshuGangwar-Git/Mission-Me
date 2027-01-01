"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { EntrySheet, type EntryStart } from "@/components/money/EntrySheet";
import { MoneyScreen, type MoneyContext } from "@/components/money/MoneyScreen";
import { ObligationSheet } from "@/components/money/ObligationSheet";
import { Button, EmptyBlock, useUndo } from "@/components/ui";
import { updateObligation } from "@/lib/db/money";
import type { BillLine } from "@/lib/finance/commitments";
import { FREQUENCY_LABEL, OBLIGATION_KIND_LABEL } from "@/lib/finance/labels";
import { formatDate } from "@/lib/time";
import type { ObligationRow } from "@/lib/types";

type EmiItem = MoneyContext["view"]["emis"][number];

export default function BillsPage() {
  return <MoneyScreen title="Bills">{(ctx) => <BillsView ctx={ctx} />}</MoneyScreen>;
}

const STATUS_WORDS: Record<BillLine["status"], string> = { paid: "Paid", partial: "Part paid", due: "Due", overdue: "Overdue" };

/** The status as words, so it never depends on colour alone. */
function statusWords(line: BillLine): string {
  if (line.status === "paid" && line.dueDate === null) return "Paid this month";
  return STATUS_WORDS[line.status];
}

/** "2027-01-01" becomes "Jan 2027". */
function monthWords(monthKey: string): string {
  const [year = 2000, month = 1] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
}

function emiWords(item: EmiItem, fmt: (paise: number) => string): string {
  if (item.paymentsLeft === null) return "No end date";
  if (item.paymentsLeft === 0) return "No payments left";
  const count = `${item.paymentsLeft} payment${item.paymentsLeft === 1 ? "" : "s"} left`;
  return item.leftPaise === null ? count : `${count}. Still to pay ${fmt(item.leftPaise)}`;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-surface p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="font-display tabular text-2xl font-semibold">{value}</p>
    </div>
  );
}

function BillsView({ ctx }: { ctx: MoneyContext }) {
  const app = useApp();
  const undo = useUndo();
  const { data, view, fmt, today } = ctx;
  const [editing, setEditing] = useState<ObligationRow | "new" | null>(null);
  const [paying, setPaying] = useState<EntryStart | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const lineById = new Map(view.commitments.lines.map((line) => [line.id, line] as const));
  const emiById = new Map(view.emis.map((item) => [item.obligation.id, item] as const));
  // Every active bill, plus archived ones that were still paid this month.
  const listed = data.obligations
    .filter((o) => !o.archived || (lineById.get(o.id)?.paidPaise ?? 0) > 0)
    .sort((a, b) => a.due_day - b.due_day || a.name.localeCompare(b.name));
  const stillToPay = view.commitments.lines.reduce((sum, line) => sum + line.remainingPaise, 0);

  async function setArchived(o: ObligationRow, archived: boolean) {
    setNotice(null);
    try {
      await updateObligation(app.db, o.id, { archived });
      app.bumpData();
      undo.notify(archived ? "Bill archived" : "Bill restored", async () => {
        await updateObligation(app.db, o.id, { archived: !archived });
        app.bumpData();
      });
    } catch (e) {
      setNotice(e instanceof Error && e.message ? e.message : "Could not change this bill. Try again.");
    }
  }

  const sheets = (
    <>
      {paying ? <EntrySheet onClose={() => setPaying(null)} data={data} today={today} start={paying} /> : null}
      {editing !== null ? (
        <ObligationSheet onClose={() => setEditing(null)} today={today} obligation={editing === "new" ? null : editing} />
      ) : null}
    </>
  );

  return (
    <div className="flex flex-col gap-6">
      <p className="text-[15px] text-muted">Reminders are not sent yet. Due dates show in the app only.</p>
      {notice ? (
        <p role="alert" className="text-sm text-danger">
          {notice}
        </p>
      ) : null}

      {listed.length === 0 ? (
        <EmptyBlock
          title="No bills yet"
          text="Add a bill, EMI or subscription to see what is due and what is left to pay."
          action={<Button variant="primary" onClick={() => setEditing("new")}>Add a bill, EMI or subscription</Button>}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat label="Bills this month" value={fmt(view.commitments.fixedPaise)} />
            <Stat label="Still to pay this month" value={fmt(stillToPay)} />
            <Stat label="EMIs still to pay" value={fmt(view.netWorth.liabilities.emis)} />
          </div>

          <section aria-labelledby="month-h" className="flex flex-col gap-3">
            <h2 id="month-h" className="font-display text-xl font-semibold">
              This month
            </h2>
            {view.commitments.lines.length === 0 ? (
              <EmptyBlock
                title="Nothing due this month"
                text="Bills appear here in the month they fall due, or when you pay them."
                action={<Button variant="primary" onClick={() => setEditing("new")}>Add a bill, EMI or subscription</Button>}
              />
            ) : (
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {view.commitments.lines.map((line) => (
                  <li key={line.id} className="flex flex-col gap-2 rounded-2xl bg-surface p-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="break-words font-semibold">{line.name}</p>
                      <p className="text-sm font-semibold">{statusWords(line)}</p>
                    </div>
                    <p className="text-sm text-muted">
                      {OBLIGATION_KIND_LABEL[line.kind]} · {line.dueDate ? `Due ${formatDate(line.dueDate)}` : "Not due this month"}
                    </p>
                    <p className="tabular text-[15px]">
                      Paid {fmt(line.paidPaise)} of {fmt(line.committedPaise)}
                      {line.remainingPaise > 0 ? `. Left ${fmt(line.remainingPaise)}.` : "."}
                    </p>
                    {line.remainingPaise > 0 ? (
                      <Button
                        variant="primary"
                        className="self-start"
                        onClick={() =>
                          setPaying({
                            kind: "expense",
                            obligationId: line.id,
                            amountPaise: line.remainingPaise,
                            category: line.category,
                            note: line.name,
                          })
                        }
                      >
                        Mark paid
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="all-h" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="all-h" className="font-display text-xl font-semibold">
                Bills, EMIs and subscriptions
              </h2>
              <Button onClick={() => setEditing("new")}>Add a bill, EMI or subscription</Button>
            </div>
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {listed.map((o) => {
                const line = lineById.get(o.id);
                const emi = emiById.get(o.id);
                return (
                  <li key={o.id} className="flex flex-col gap-2 rounded-2xl bg-surface p-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="break-words font-semibold">{o.name}</p>
                      <p className="text-sm text-muted">{o.archived ? "Archived" : line ? statusWords(line) : "Not due this month"}</p>
                    </div>
                    <p className="text-sm text-muted">
                      {OBLIGATION_KIND_LABEL[o.kind]} · {FREQUENCY_LABEL[o.frequency]} · Due day {o.due_day} · Starts {monthWords(o.start_month)}
                    </p>
                    <p className="tabular text-[15px]">{fmt(o.amount_paise)} each time</p>
                    {emi ? <p className="text-[15px]">{emiWords(emi, fmt)}</p> : null}
                    <p className="break-words text-sm text-muted">
                      Category {o.category}
                      {o.note ? ` · ${o.note}` : ""}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={() => setEditing(o)}>Edit</Button>
                      <Button variant="ghost" onClick={() => setArchived(o, !o.archived)}>
                        {o.archived ? "Restore" : "Archive"}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
      {sheets}
    </div>
  );
}
