"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button, Field, inputClass, Sheet, useUndo } from "@/components/ui";
import { FORMATS, FORMAT_LABELS } from "@/lib/content/board";
import { parseStepInput } from "@/lib/content/templates";
import { stepsForIdea, versionsForIdea, viewOfStep } from "@/lib/content/view";
import {
  addStep,
  addStepToPlan,
  addVersion,
  deleteStep,
  deleteVersion,
  restoreStep,
  restoreVersion,
  setStepDone,
  updateStep,
  updateVersion,
} from "@/lib/db/content";
import { isDateKey } from "@/lib/time";
import type { ContentFormat, ContentItemRow, ContentStepRow, ContentVersionRow } from "@/lib/types";
import type { ContentContext } from "./ContentScreen";
import { Panel } from "./Panel";
import { dayLabel, reason } from "./shared";

/** Plain words for where a step is dated, and whether it is in Plan. */
function dueWords(inPlan: boolean, date: string | null, hasPublishDate: boolean): string {
  if (inPlan) return date ? `In Plan · ${dayLabel(date)}` : "In Plan · no date yet";
  if (date) return `Due ${dayLabel(date)}`;
  return hasPublishDate ? "No due date" : "Set a publish date to date this step";
}

export function StepsPanel({ ctx, item }: { ctx: ContentContext; item: ContentItemRow }) {
  const undo = useUndo();
  const steps = stepsForIdea(ctx.data.steps, item.id);
  const [title, setTitle] = useState("");
  const [lead, setLead] = useState("0");
  const [formError, setFormError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [editing, setEditing] = useState<ContentStepRow | null>(null);

  /** Runs one change, then reads the rows again. Returns false, and says why, when it fails. */
  async function act(key: string, work: () => Promise<unknown>, failure: string): Promise<boolean> {
    setBusyKey(key);
    try {
      await work();
      ctx.reload();
      return true;
    } catch (e) {
      undo.feedback(reason(e, failure));
      return false;
    } finally {
      setBusyKey(null);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = parseStepInput(title, lead);
    if (!parsed.ok) {
      setFormError(parsed.message);
      return;
    }
    setFormError(null);
    const saved = await act(
      "new",
      () => addStep(ctx.db, ctx.userId, item, { title: parsed.title, lead_days: parsed.lead_days, sort_order: steps.length }),
      "Could not add the step. Try again.",
    );
    if (saved) {
      setTitle("");
      setLead("0");
    }
  }

  async function remove(step: ContentStepRow) {
    try {
      const removedTaskId = await deleteStep(ctx.db, step, ctx.data.tasks);
      ctx.reload();
      undo.notify(`Removed "${step.title}"`, async () => {
        try {
          await restoreStep(ctx.db, step, removedTaskId);
          ctx.reload();
        } catch (err) {
          ctx.reload();
          undo.feedback(reason(err, "Could not put the step back."));
        }
      });
    } catch (err) {
      undo.feedback(reason(err, "Could not remove the step. Try again."));
    }
  }

  return (
    <Panel
      title="Production steps"
      action={
        <Link href="/plan" className="tap inline-flex items-center font-medium underline">
          Open Plan
        </Link>
      }
    >
      <p className="text-[15px] text-muted">
        Each step becomes a task in Plan, due before the publish date. Tick a step off here or in Plan. It is the same task.
      </p>

      {steps.length === 0 ? (
        <p className="text-[15px] text-muted">No steps yet. Add the first one below, such as Write the script.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {steps.map((step) => {
            const view = viewOfStep(step, item, ctx.data.tasks);
            const busy = busyKey === step.id;
            return (
              <li key={step.id} className="flex flex-col gap-2 rounded-xl bg-surface-2/60 p-3">
                <div className="flex items-start gap-2">
                  <label className="tap -ml-2 flex shrink-0 cursor-pointer items-center justify-center rounded-lg">
                    <input
                      type="checkbox"
                      className="h-5 w-5 cursor-pointer accent-content"
                      checked={view.done}
                      disabled={busy}
                      aria-label={`Done: ${step.title}`}
                      onChange={(e) => act(step.id, () => setStepDone(ctx.db, step, e.target.checked, ctx.data.tasks), "Could not update the step.")}
                    />
                  </label>
                  <div className="min-w-0 flex-1">
                    <p className={`break-words text-[16px] ${view.done ? "text-muted line-through" : ""}`}>{step.title}</p>
                    <p className="text-sm text-muted">{dueWords(view.inPlan, view.plannedDate, item.publish_date !== null)}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1 pl-7">
                  {view.inPlan ? null : (
                    <Button
                      variant="ghost"
                      className="px-2 text-[14px]"
                      disabled={busy}
                      onClick={() => act(step.id, () => addStepToPlan(ctx.db, ctx.userId, item, step), "Could not add the step to Plan. Try again.")}
                    >
                      Add to Plan
                    </Button>
                  )}
                  <Button variant="ghost" className="px-2 text-[14px]" aria-label={`Edit ${step.title}`} onClick={() => setEditing(step)}>
                    Edit
                  </Button>
                  <Button variant="ghost" className="px-2 text-[14px]" aria-label={`Remove ${step.title}`} onClick={() => remove(step)}>
                    Remove
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <form onSubmit={submit} noValidate className="flex flex-col gap-3 border-t border-line pt-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
          <Field label="New step" error={formError} hint="For example, Shoot the B-roll.">
            {(p) => <input {...p} className={inputClass} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />}
          </Field>
          <Field label="Days before publishing" hint="0 means the publish day.">
            {(p) => <input {...p} inputMode="numeric" className={inputClass} value={lead} onChange={(e) => setLead(e.target.value)} />}
          </Field>
        </div>
        <Button type="submit" variant="primary" className="w-fit" disabled={busyKey === "new"}>
          {busyKey === "new" ? "Adding…" : "Add step"}
        </Button>
      </form>

      {editing ? <EditStepSheet ctx={ctx} item={item} step={editing} onClose={() => setEditing(null)} /> : null}
    </Panel>
  );
}

function EditStepSheet({ ctx, item, step, onClose }: { ctx: ContentContext; item: ContentItemRow; step: ContentStepRow; onClose: () => void }) {
  const undo = useUndo();
  const [title, setTitle] = useState(step.title);
  const [lead, setLead] = useState(String(step.lead_days));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    const parsed = parseStepInput(title, lead);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await updateStep(ctx.db, item, step, { title: parsed.title, lead_days: parsed.lead_days }, ctx.data.tasks);
      onClose();
      ctx.reload();
      undo.feedback("Step saved");
    } catch (err) {
      undo.feedback(reason(err, "Could not save the step. Try again."));
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="Edit step"
      footer={
        <>
          <Button type="submit" form="edit-step-form" variant="primary" block disabled={busy}>
            {busy ? "Saving…" : "Save step"}
          </Button>
          <Button variant="ghost" block onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <form id="edit-step-form" noValidate className="flex flex-col gap-4" onSubmit={save}>
        <Field label="Step" error={error}>
          {(p) => <input {...p} className={inputClass} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />}
        </Field>
        <Field label="Days before publishing" hint="0 means the publish day. Up to 60. The Plan task moves with this.">
          {(p) => <input {...p} inputMode="numeric" className={inputClass} value={lead} onChange={(e) => setLead(e.target.value)} />}
        </Field>
      </form>
    </Sheet>
  );
}

export function VersionsPanel({ ctx, item }: { ctx: ContentContext; item: ContentItemRow }) {
  const undo = useUndo();
  const versions = versionsForIdea(ctx.data.versions, item.id);
  const [format, setFormat] = useState<ContentFormat>(() => FORMATS.find((f) => f !== item.format) ?? item.format);
  const [date, setDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function add(e: FormEvent) {
    e.preventDefault();
    const chosen = date.trim();
    if (chosen !== "" && !isDateKey(chosen)) {
      setError("Pick a real date, or leave it empty.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await addVersion(ctx.db, ctx.userId, item.id, { format, publish_date: chosen === "" ? null : chosen });
      setDate("");
      ctx.reload();
      undo.feedback(`Added a ${FORMAT_LABELS[format]} version`);
    } catch (err) {
      undo.feedback(reason(err, "Could not add the version. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function change(version: ContentVersionRow, patch: Partial<Pick<ContentVersionRow, "format" | "publish_date" | "status" | "posted_on">>) {
    try {
      await updateVersion(ctx.db, version.id, patch);
      ctx.reload();
    } catch (err) {
      undo.feedback(reason(err, "Could not save that change. Try again."));
    }
  }

  async function remove(version: ContentVersionRow) {
    try {
      await deleteVersion(ctx.db, version.id);
      ctx.reload();
      undo.notify(`Removed the ${FORMAT_LABELS[version.format]} version`, async () => {
        try {
          await restoreVersion(ctx.db, version.id);
          ctx.reload();
        } catch (err) {
          undo.feedback(reason(err, "Could not put the version back."));
        }
      });
    } catch (err) {
      undo.feedback(reason(err, "Could not remove the version. Try again."));
    }
  }

  return (
    <Panel title="Platform versions">
      <p className="text-[15px] text-muted">
        The same idea on another platform, such as a Short or a Post. Each version can have its own publish date.
      </p>

      {versions.length === 0 ? (
        <p className="text-[15px] text-muted">No other versions yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {versions.map((version) => (
            <li key={version.id} className="flex flex-col gap-2 rounded-xl bg-surface-2/60 p-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  aria-label={`Format of the ${FORMAT_LABELS[version.format]} version`}
                  className={inputClass}
                  value={version.format}
                  onChange={(e) => change(version, { format: e.target.value as ContentFormat })}
                >
                  {FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {FORMAT_LABELS[f]}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  aria-label={`Publish date of the ${FORMAT_LABELS[version.format]} version`}
                  className={inputClass}
                  value={version.publish_date ?? ""}
                  onChange={(e) => change(version, { publish_date: e.target.value === "" ? null : e.target.value })}
                />
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <span className="px-1 text-[15px] text-muted">
                  {version.status === "posted" ? `Posted ${version.posted_on ? dayLabel(version.posted_on) : ""}`.trim() : "Planned"}
                </span>
                {version.status === "posted" ? (
                  <Button variant="ghost" className="px-2 text-[14px]" onClick={() => change(version, { status: "planned", posted_on: null })}>
                    Mark as planned
                  </Button>
                ) : (
                  <Button variant="ghost" className="px-2 text-[14px]" onClick={() => change(version, { status: "posted", posted_on: ctx.today })}>
                    Mark as posted
                  </Button>
                )}
                <Button variant="ghost" className="px-2 text-[14px]" onClick={() => remove(version)}>
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={add} noValidate className="flex flex-col gap-3 border-t border-line pt-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Format of the new version">
            {(p) => (
              <select {...p} className={inputClass} value={format} onChange={(e) => setFormat(e.target.value as ContentFormat)}>
                {FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {FORMAT_LABELS[f]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Publish date" error={error} hint="Optional.">
            {(p) => <input {...p} type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />}
          </Field>
        </div>
        <Button type="submit" variant="primary" className="w-fit" disabled={busy}>
          {busy ? "Adding…" : "Add version"}
        </Button>
      </form>
    </Panel>
  );
}
