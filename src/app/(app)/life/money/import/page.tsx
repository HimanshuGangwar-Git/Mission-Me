"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { MoneyScreen, type MoneyContext } from "@/components/money/MoneyScreen";
import { Button, EmptyBlock, Field, inputClass } from "@/components/ui";
import { createImportBatch, insertImportedRows, setImportBatchCounts } from "@/lib/db/money";
import { newId } from "@/lib/db/data";
import {
  buildRows,
  DATE_FORMAT_LABEL,
  parseCsv,
  suggestMapping,
  type AmountMode,
  type ColumnMapping,
  type CsvRow,
  type DateFormat,
} from "@/lib/finance/csv";
import { defaultDecision, fingerprintRows, planImport } from "@/lib/finance/importPlan";
import { guessCategory } from "@/lib/quickAdd";
import { formatDate } from "@/lib/time";

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const HEADER_CHOICES = 10;

type Step = "file" | "map" | "preview" | "done";
type Decision = "import" | "skip";
type Outcome = { created: number; duplicates: number; skipped: number; unreadable: number };

export default function ImportPage() {
  return <MoneyScreen title="Import a bank statement">{(ctx) => <ImportWizard ctx={ctx} />}</MoneyScreen>;
}

/** Suggests the columns from the header row and a few sample dates. The user can change every choice. */
function suggestFor(table: string[][]): ColumnMapping {
  const headers = table[0] ?? [];
  const first = suggestMapping(headers);
  const samples = table.slice(1, 6).map((row) => row[first.date ?? 0] ?? "");
  return suggestMapping(headers, samples);
}

/** The category suggested for a statement line. The user can change it on the entry afterwards. */
function suggestCategory(description: string): string {
  return guessCategory(description) ?? "Other";
}

function mappingProblem(m: ColumnMapping, style: AmountMode | "one" | "two"): string | null {
  if (m.date === null) return "Choose the column with the date.";
  if (m.description === null) return "Choose the column with the description.";
  if (style === "one" && m.amount === null) return "Choose the column with the amount.";
  if (style === "two" && m.debit === null && m.credit === null) return "Choose the withdrawal column, the deposit column, or both.";
  return null;
}

function ImportWizard({ ctx }: { ctx: MoneyContext }) {
  const app = useApp();
  const activeAccounts = ctx.data.accounts.filter((a) => !a.archived);
  const [step, setStep] = useState<Step>("file");
  const [accountId, setAccountId] = useState(() => activeAccounts[0]?.id ?? "");
  const [fileName, setFileName] = useState("");
  const [table, setTable] = useState<string[][] | null>(null);
  const [headerRow, setHeaderRow] = useState(0);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [amountStyle, setAmountStyle] = useState<"one" | "two">("two");
  const [decisions, setDecisions] = useState<Map<number, Decision>>(() => new Map());
  const [reading, setReading] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  // The statement's rows, from the chosen header row down.
  const rows: CsvRow[] = useMemo(() => {
    if (!table || !mapping) return [];
    return buildRows(table.slice(headerRow), mapping);
  }, [table, headerRow, mapping]);

  // Every fingerprint already stored, deleted rows included, so a deleted import is not added back.
  const existing = useMemo(
    () => new Set(ctx.data.entries.map((e) => e.import_fingerprint).filter((f): f is string => f !== null)),
    [ctx.data.entries],
  );
  const fingerprints = useMemo(() => new Map(fingerprintRows(rows, accountId).map((f) => [f.row.line, f.fingerprint] as const)), [rows, accountId]);
  const plan = useMemo(
    () => planImport({ rows, accountId, existing, decisions, categoryFor: suggestCategory }),
    [rows, accountId, existing, decisions],
  );

  function statusOf(row: CsvRow): "new" | "already" | "skip" | "unreadable" {
    if (row.error !== null || row.date === null || row.direction === null) return "unreadable";
    const decision = decisions.get(row.line) ?? defaultDecision(row);
    if (decision === "skip" || row.amountPaise === 0) return "skip";
    const fingerprint = fingerprints.get(row.line);
    if (fingerprint !== undefined && existing.has(fingerprint)) return "already";
    return "new";
  }

  async function onFile(file: File) {
    setError(null);
    if (!accountId) return setError("Choose the account this statement belongs to first.");
    if (file.size > MAX_FILE_BYTES) return setError("That file is larger than 5 MB. Download a shorter period and try again.");
    setReading(true);
    try {
      const parsed = parseCsv(await file.text());
      if (parsed.length < 2) return setError("This file has no rows under a header. Check that you chose the bank's CSV download.");
      setFileName(file.name);
      setTable(parsed);
      setHeaderRow(0);
      setMapping(suggestFor(parsed));
      setDecisions(new Map());
      setStep("map");
    } catch {
      setError("The file could not be read. Save it again as a CSV file and try once more.");
    } finally {
      setReading(false);
    }
  }

  function chooseHeader(index: number) {
    if (!table) return;
    setHeaderRow(index);
    setMapping(suggestFor(table.slice(index)));
  }

  function setColumn(key: "date" | "description" | "amount" | "debit" | "credit" | "balance", value: string) {
    setMapping((m) => (m ? { ...m, [key]: value === "" ? null : Number(value) } : m));
  }

  function chooseStyle(style: "one" | "two") {
    setAmountStyle(style);
    setMapping((m) => (m ? (style === "one" ? { ...m, debit: null, credit: null } : { ...m, amount: null }) : m));
  }

  function toggle(row: CsvRow) {
    setDecisions((current) => {
      const next = new Map(current);
      const now = current.get(row.line) ?? defaultDecision(row);
      next.set(row.line, now === "import" ? "skip" : "import");
      return next;
    });
  }

  function previewRows() {
    if (!mapping) return;
    const problem = mappingProblem(mapping, amountStyle);
    if (problem) return setError(problem);
    setError(null);
    setStep("preview");
  }

  async function runImport() {
    setError(null);
    if (plan.rows.length === 0) return setError("Nothing new to import. Every row is already imported or skipped.");
    setWorking(true);
    try {
      const batchId = newId();
      await createImportBatch(app.db, app.userId, {
        account_id: accountId,
        file_name: fileName.slice(0, 120),
        row_count: plan.total,
        skipped_count: 0,
      }, batchId);
      const created = await insertImportedRows(
        app.db,
        app.userId,
        plan.rows.map((r) => ({
          entry_date: r.date,
          kind: r.kind,
          amount_paise: r.amountPaise,
          category: r.category,
          note: r.description.slice(0, 300),
          account_id: accountId,
          import_batch_id: batchId,
          import_fingerprint: r.fingerprint,
        })),
      );
      await setImportBatchCounts(app.db, batchId, created, plan.total - created);
      setOutcome({ created, duplicates: plan.duplicates, skipped: plan.skipped, unreadable: plan.errors.length });
      setStep("done");
      app.bumpData();
    } catch (e) {
      setError(e instanceof Error && e.message ? `${e.message} Nothing more was imported. Try again.` : "The import did not finish. Try again.");
    } finally {
      setWorking(false);
    }
  }

  function startOver() {
    setStep("file");
    setTable(null);
    setMapping(null);
    setDecisions(new Map());
    setOutcome(null);
    setError(null);
    setFileName("");
  }

  if (activeAccounts.length === 0) {
    return (
      <EmptyBlock
        title="Add an account first"
        text="Every imported row goes into one account, so the balance can be checked. Add the account this statement is for."
        action={
          <Link href="/life/money/accounts" className="tap inline-flex items-center rounded-xl bg-marigold px-4 font-medium text-on-marigold">
            Add an account
          </Link>
        }
      />
    );
  }

  const headerChoices = table ? table.slice(0, HEADER_CHOICES) : [];
  const headers = table && mapping ? (table[headerRow] ?? []) : [];
  const columnOptions = [{ value: "", label: "Not used" }, ...headers.map((h, i) => ({ value: String(i), label: h || `Column ${i + 1}` }))];
  const valueOf = (index: number | null) => (index === null ? "" : String(index));

  return (
    <div className="flex flex-col gap-5">
      <ol className="flex flex-wrap gap-2 text-[15px]" aria-label="Import steps">
        {(["file", "map", "preview", "done"] as const).map((s, i) => (
          <li key={s} aria-current={step === s ? "step" : undefined} className={`rounded-full px-3 py-1 ${step === s ? "bg-fg text-bg" : "bg-surface-2"}`}>
            {i + 1}. {s === "file" ? "Choose file" : s === "map" ? "Match columns" : s === "preview" ? "Check rows" : "Done"}
          </li>
        ))}
      </ol>

      {error ? (
        <p role="alert" className="rounded-2xl border border-danger/40 bg-surface p-4 text-[15px] text-danger">
          {error}
        </p>
      ) : null}

      {step === "file" ? (
        <section aria-labelledby="file-h" className="flex flex-col gap-4 rounded-2xl bg-surface p-5">
          <h2 id="file-h" className="font-display text-xl font-semibold">Choose the statement</h2>
          <p className="text-[15px] text-muted">
            Download a statement as a CSV file from your bank&apos;s website or app. The file is read in your browser, only the columns you match are
            imported, and the file itself is not stored.
          </p>
          <Field label="Account this statement is for">
            {(p) => (
              <select {...p} className={inputClass} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.last4 ? `${a.name} ••${a.last4}` : a.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <div>
            <label className="tap inline-flex cursor-pointer items-center justify-center rounded-xl bg-marigold px-4 font-medium text-on-marigold focus-within:ring-2 focus-within:ring-work">
              {reading ? "Reading the file…" : "Choose a CSV file"}
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                disabled={reading}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void onFile(file);
                }}
              />
            </label>
          </div>
        </section>
      ) : null}

      {step === "map" && mapping && table ? (
        <section aria-labelledby="map-h" className="flex flex-col gap-4 rounded-2xl bg-surface p-5">
          <h2 id="map-h" className="font-display text-xl font-semibold">Match the columns</h2>
          <p className="text-[15px] text-muted">We guessed these from the headings. Check them before you continue.</p>

          <Field label="Which line is the heading row" hint="Some banks put account details above the table.">
            {(p) => (
              <select {...p} className={inputClass} value={String(headerRow)} onChange={(e) => chooseHeader(Number(e.target.value))}>
                {headerChoices.map((row, i) => (
                  <option key={i} value={i}>
                    Line {i + 1}: {row.slice(0, 3).join(" | ") || "(empty)"}
                  </option>
                ))}
              </select>
            )}
          </Field>

          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Date column">
              {(p) => (
                <select {...p} className={inputClass} value={valueOf(mapping.date)} onChange={(e) => setColumn("date", e.target.value)}>
                  {columnOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Date format">
              {(p) => (
                <select
                  {...p}
                  className={inputClass}
                  value={mapping.dateFormat}
                  onChange={(e) => setMapping({ ...mapping, dateFormat: e.target.value as DateFormat })}
                >
                  {(Object.keys(DATE_FORMAT_LABEL) as DateFormat[]).map((f) => (
                    <option key={f} value={f}>
                      {DATE_FORMAT_LABEL[f]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Description column">
              {(p) => (
                <select {...p} className={inputClass} value={valueOf(mapping.description)} onChange={(e) => setColumn("description", e.target.value)}>
                  {columnOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Balance column (optional)" hint="Helps tell two identical payments apart.">
              {(p) => (
                <select {...p} className={inputClass} value={valueOf(mapping.balance)} onChange={(e) => setColumn("balance", e.target.value)}>
                  {columnOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>

          <fieldset className="flex flex-col gap-3">
            <legend className="text-[15px] font-medium">How are amounts shown?</legend>
            <div className="grid gap-2 md:grid-cols-2">
              <label className="tap flex items-center gap-3 rounded-xl bg-surface-2 px-4 py-3">
                <input type="radio" name="style" checked={amountStyle === "two"} onChange={() => chooseStyle("two")} />
                Separate withdrawal and deposit columns
              </label>
              <label className="tap flex items-center gap-3 rounded-xl bg-surface-2 px-4 py-3">
                <input type="radio" name="style" checked={amountStyle === "one"} onChange={() => chooseStyle("one")} />
                One amount column
              </label>
            </div>
            {amountStyle === "two" ? (
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Withdrawal (money out) column">
                  {(p) => (
                    <select {...p} className={inputClass} value={valueOf(mapping.debit)} onChange={(e) => setColumn("debit", e.target.value)}>
                      {columnOptions.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Deposit (money in) column">
                  {(p) => (
                    <select {...p} className={inputClass} value={valueOf(mapping.credit)} onChange={(e) => setColumn("credit", e.target.value)}>
                      {columnOptions.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Amount column">
                  {(p) => (
                    <select {...p} className={inputClass} value={valueOf(mapping.amount)} onChange={(e) => setColumn("amount", e.target.value)}>
                      {columnOptions.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="In this column, money out is shown as">
                  {(p) => (
                    <select
                      {...p}
                      className={inputClass}
                      value={mapping.amountMode}
                      onChange={(e) => setMapping({ ...mapping, amountMode: e.target.value as AmountMode })}
                    >
                      <option value="signed">A minus sign (or Dr)</option>
                      <option value="positive_out">A plus sign (money out is positive)</option>
                    </select>
                  )}
                </Field>
              </div>
            )}
          </fieldset>

          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={previewRows}>
              Check the rows
            </Button>
            <Button variant="ghost" onClick={startOver}>
              Choose another file
            </Button>
          </div>
        </section>
      ) : null}

      {step === "preview" && mapping ? (
        <section aria-labelledby="prev-h" className="flex flex-col gap-4">
          <div className="rounded-2xl bg-surface p-5">
            <h2 id="prev-h" className="font-display text-xl font-semibold">
              Check the rows from {fileName}
            </h2>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-[15px] md:grid-cols-4">
              <div>
                <dt className="text-muted">New, to import</dt>
                <dd className="tabular font-semibold">{plan.rows.length}</dd>
              </div>
              <div>
                <dt className="text-muted">Already imported</dt>
                <dd className="tabular font-semibold">{plan.duplicates}</dd>
              </div>
              <div>
                <dt className="text-muted">Skipped</dt>
                <dd className="tabular font-semibold">{plan.skipped}</dd>
              </div>
              <div>
                <dt className="text-muted">Could not read</dt>
                <dd className="tabular font-semibold">{plan.errors.length}</dd>
              </div>
            </dl>
            <p className="mt-3 text-sm text-muted">
              Rows that look like transfers between your own accounts start as skipped, because a transfer is not spending. Tap a row to change it. Rows
              already imported are never added again.
            </p>
          </div>

          <ul className="flex flex-col gap-2" aria-label="Statement rows">
            {rows.map((row) => {
              const status = statusOf(row);
              const label = { new: "New", already: "Already imported", skip: "Skipped", unreadable: "Could not read" }[status];
              const out = row.direction === "out";
              return (
                <li key={row.line} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-surface px-4 py-3">
                  <div className="min-w-[10rem] flex-1">
                    <p className="break-words text-[15px] font-medium">{row.description || "(no description)"}</p>
                    <p className="text-sm text-muted">
                      {row.date ? formatDate(row.date) : "No date"} · Row {row.line}
                      {row.transferLike ? " · Looks like a transfer" : ""}
                    </p>
                    {row.error ? <p className="text-sm text-danger">{row.error}</p> : null}
                  </div>
                  <span className="tabular shrink-0 text-[15px] font-semibold">
                    {row.direction === null ? "" : `${out ? "−" : "+"}${ctx.fmt(row.amountPaise)}`}
                  </span>
                  <span className="shrink-0 rounded-full bg-surface-2 px-3 py-1 text-sm">{label}</span>
                  {status === "unreadable" || status === "already" ? null : (
                    <Button
                      className="ml-auto min-h-[44px] shrink-0"
                      aria-pressed={status === "new"}
                      aria-label={`${status === "new" ? "Skip" : "Import"} row ${row.line}: ${row.description}`}
                      onClick={() => toggle(row)}
                    >
                      {status === "new" ? "Skip" : "Import"}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>

          <div className="sticky bottom-[calc(76px+env(safe-area-inset-bottom))] flex flex-wrap gap-2 rounded-2xl bg-surface p-4 shadow-lg md:static md:shadow-none">
            <Button variant="primary" onClick={runImport} disabled={working || plan.rows.length === 0}>
              {working ? "Importing…" : `Import ${plan.rows.length} row${plan.rows.length === 1 ? "" : "s"}`}
            </Button>
            <Button variant="ghost" onClick={() => setStep("map")}>
              Change columns
            </Button>
          </div>
        </section>
      ) : null}

      {step === "done" && outcome ? (
        <section aria-labelledby="done-h" className="flex flex-col gap-4 rounded-2xl bg-surface p-5">
          <h2 id="done-h" className="font-display text-xl font-semibold">
            {outcome.created} row{outcome.created === 1 ? "" : "s"} imported
          </h2>
          <ul className="flex flex-col gap-1 text-[15px] text-muted">
            <li>{outcome.duplicates} were already imported, so they were not added again.</li>
            <li>{outcome.skipped} were skipped.</li>
            <li>{outcome.unreadable} could not be read.</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <Link href="/life/money" className="tap inline-flex items-center rounded-xl bg-marigold px-4 font-medium text-on-marigold">
              See this month
            </Link>
            <Button variant="ghost" onClick={startOver}>
              Import another file
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
