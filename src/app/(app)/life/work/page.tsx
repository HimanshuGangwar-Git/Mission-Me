"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Screen } from "@/components/Screen";
import { Button, EmptyBlock, ErrorBlock, Loading, inputClass, areaClass, useUndo } from "@/components/ui";
import { addWorkLog, loadWork, restoreWork, softDeleteWork } from "@/lib/db/data";
import { useLocalValue } from "@/lib/useStore";
import { formatMinutes } from "@/lib/feedback";
import { isModuleOn, todayFor } from "@/lib/today";
import { formatDate } from "@/lib/time";
import type { WorkLogRow } from "@/lib/types";

const FOCUS_KEY = "mm:focus:start";

export default function WorkPage() {
  const app = useApp();
  const undo = useUndo();
  const today = todayFor(app.profile);
  const [logs, setLogs] = useState<WorkLogRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [what, setWhat] = useState("");
  const [project, setProject] = useState("");
  const [minutes, setMinutes] = useState("");
  const [result, setResult] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  // Focus timer. The start time is kept in localStorage so it survives a reload.
  const [focusRaw, setFocusRaw] = useLocalValue(FOCUS_KEY);
  const focusStart = focusRaw ? Number(focusRaw) : null;
  const [nowMs, setNowMs] = useState(0);
  const [focusWhat, setFocusWhat] = useState("");
  const [stopping, setStopping] = useState(false);
  const focusInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusStart === null) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [focusStart]);

  useEffect(() => {
    let cancelled = false;
    loadWork(app.db, app.userId, today)
      .then((rows) => !cancelled && setLogs(rows))
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : "Could not load work."));
    return () => {
      cancelled = true;
    };
  }, [app.db, app.userId, today, app.dataVersion]);

  if (!isModuleOn(app.profile, "work")) {
    return (
      <Screen title="Work">
        <EmptyBlock title="Work is switched off" text="Switch it on in Settings to use it." action={<Link href="/settings" className="font-semibold underline">Open Settings</Link>} />
      </Screen>
    );
  }
  if (error)
    return (
      <Screen title="Work">
        <ErrorBlock title="Work could not load" fix={`${error} Check your connection and try again.`} onRetry={() => app.bumpData()} />
      </Screen>
    );
  if (!logs)
    return (
      <Screen title="Work">
        <Loading label="Loading work…" />
      </Screen>
    );

  const totalMinutes = logs.reduce((s, l) => s + (l.minutes ?? 0), 0);
  // nowMs is refreshed every second while the timer runs.
  const elapsedSeconds = focusStart !== null && nowMs > 0 ? Math.max(0, Math.floor((nowMs - focusStart) / 1000)) : 0;

  async function addEntry() {
    setFormError(null);
    if (!what.trim()) return setFormError("Say what you did.");
    const mins = minutes ? Number(minutes) : null;
    if (mins !== null && (!Number.isInteger(mins) || mins < 0 || mins > 1440)) return setFormError("Minutes must be a whole number.");
    await addWorkLog(app.db, app.userId, { log_date: today, what: what.trim(), project: project.trim(), minutes: mins, result: result.trim() });
    setWhat("");
    setProject("");
    setMinutes("");
    setResult("");
    app.bumpData();
    undo.feedback("Work logged");
  }

  function startFocus() {
    const now = Date.now();
    setNowMs(now);
    setFocusRaw(String(now));
  }

  async function stopFocus() {
    if (focusStart === null) return;
    const mins = Math.max(1, Math.round((Date.now() - focusStart) / 60000));
    if (!focusWhat.trim()) {
      setStopping(true);
      focusInput.current?.focus();
      return;
    }
    await addWorkLog(app.db, app.userId, { log_date: today, what: focusWhat.trim(), minutes: mins, source: "focus" });
    setFocusRaw(null);
    setFocusWhat("");
    setStopping(false);
    app.bumpData();
    undo.feedback(`Focus session logged: ${mins} min`);
  }

  async function remove(l: WorkLogRow) {
    await softDeleteWork(app.db, l.id);
    app.bumpData();
    undo.notify("Work entry deleted", async () => {
      await restoreWork(app.db, l.id);
      app.bumpData();
    });
  }

  function summaryText(): string {
    const lines = logs!.map((l) => {
      const parts = [l.what];
      if (l.project) parts.push(`(${l.project})`);
      if (l.minutes) parts.push(`- ${formatMinutes(l.minutes)}`);
      if (l.result) parts.push(`- Result: ${l.result}`);
      return `- ${parts.join(" ")}`;
    });
    return [`Work summary, ${formatDate(today)}`, ...lines, totalMinutes ? `Total: ${formatMinutes(totalMinutes)}` : ""].filter(Boolean).join("\n");
  }

  async function copySummary() {
    const text = summaryText();
    try {
      await navigator.clipboard.writeText(text);
      setCopied("Copied. Paste it wherever you need it.");
    } catch {
      setCopied("Could not copy automatically. Select the text below and copy it.");
    }
  }

  const focusMinutes = Math.floor(elapsedSeconds / 60);
  const focusSecs = String(elapsedSeconds % 60).padStart(2, "0");

  return (
    <Screen title="Work" subtitle={`Today: ${formatMinutes(totalMinutes)}`}>
      <section aria-labelledby="focus-h" className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
        <h2 id="focus-h" className="font-display text-xl font-semibold">Focus timer</h2>
        {focusStart === null ? (
          <Button variant="primary" onClick={startFocus}>Start focus</Button>
        ) : (
          <>
            <p className="font-display tabular text-4xl font-semibold" aria-live="off">
              {focusMinutes}:{focusSecs}
            </p>
            <label htmlFor="focus-what" className="text-[15px] font-medium">What are you working on?</label>
            <input id="focus-what" ref={focusInput} className={inputClass} value={focusWhat} onChange={(e) => setFocusWhat(e.target.value)} placeholder="For example: budget report" />
            {stopping && !focusWhat.trim() ? <p role="alert" className="text-sm text-danger">Write what you worked on so the log makes sense.</p> : null}
            <div className="flex gap-2">
              <Button variant="primary" onClick={stopFocus}>Stop and log</Button>
              <Button variant="ghost" onClick={() => setFocusRaw(null)}>Cancel</Button>
            </div>
          </>
        )}
      </section>

      <section aria-labelledby="add-h" className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
        <h2 id="add-h" className="font-display text-xl font-semibold">Log work</h2>
        <div>
          <label htmlFor="w-what" className="text-[15px] font-medium">What did you do?</label>
          <input id="w-what" className={`${inputClass} mt-1.5`} value={what} onChange={(e) => setWhat(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="w-project" className="text-[15px] font-medium">Project</label>
            <input id="w-project" className={`${inputClass} mt-1.5`} value={project} onChange={(e) => setProject(e.target.value)} />
          </div>
          <div>
            <label htmlFor="w-minutes" className="text-[15px] font-medium">Minutes</label>
            <input id="w-minutes" inputMode="numeric" className={`${inputClass} mt-1.5 tabular`} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          </div>
        </div>
        <div>
          <label htmlFor="w-result" className="text-[15px] font-medium">Result</label>
          <input id="w-result" className={`${inputClass} mt-1.5`} value={result} onChange={(e) => setResult(e.target.value)} placeholder="What came out of it" />
        </div>
        {formError ? <p role="alert" className="text-sm text-danger">{formError}</p> : null}
        <Button onClick={addEntry}>Add work log</Button>
      </section>

      <section aria-labelledby="list-h" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="list-h" className="font-display text-xl font-semibold">Today&apos;s work</h2>
          <Button onClick={copySummary} disabled={logs.length === 0}>Copy today&apos;s work summary</Button>
        </div>
        {copied ? <p role="status" className="text-sm text-muted">{copied}</p> : null}
        {logs.length === 0 ? (
          <EmptyBlock title="No work logged yet today" text="Log one thing you did, or start the focus timer." />
        ) : (
          <>
            <ul className="flex flex-col gap-2">
              {logs.map((l) => (
                <li key={l.id} className="flex items-start gap-3 rounded-xl bg-surface px-4 py-3">
                  <span aria-hidden className="mt-2 h-3 w-3 shrink-0 rounded-full bg-work" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[16px]">{l.what}{l.project ? <span className="text-muted"> · {l.project}</span> : null}</p>
                    <p className="text-sm text-muted tabular">
                      {l.minutes ? formatMinutes(l.minutes) : "No time given"}
                      {l.source === "focus" ? " · focus session" : ""}
                      {l.result ? ` · ${l.result}` : ""}
                    </p>
                  </div>
                  <Button variant="ghost" className="px-2 text-[14px]" onClick={() => remove(l)} aria-label={`Delete ${l.what}`}>Delete</Button>
                </li>
              ))}
            </ul>
            <label htmlFor="summary-text" className="sr-only">Work summary text</label>
            <textarea id="summary-text" readOnly rows={Math.min(8, logs.length + 2)} className={`${areaClass} text-[15px]`} value={summaryText()} />
          </>
        )}
      </section>
    </Screen>
  );
}
