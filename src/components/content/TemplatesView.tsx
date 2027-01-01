"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, EmptyBlock, Field, inputClass, Sheet, useUndo } from "@/components/ui";
import { FORMATS, FORMAT_LABELS } from "@/lib/content/board";
import { IDEA_LIMITS } from "@/lib/content/ideas";
import { parseStepInput, parseTemplate, STEP_TITLE_MAX, stepsFromTemplate, storedSteps, TEMPLATE_MAX_STEPS } from "@/lib/content/templates";
import { liveOnly } from "@/lib/content/view";
import { newId } from "@/lib/db/data";
import { addStep, createIdea, deleteTemplate, restoreTemplate, saveTemplate } from "@/lib/db/content";
import type { ContentFormat, ContentTemplateRow } from "@/lib/types";
import type { ContentContext } from "./ContentScreen";
import { Panel } from "./Panel";
import { plural, reason } from "./shared";

type StepRow = { title: string; lead_days: string };

export function TemplatesView({ ctx }: { ctx: ContentContext }) {
  const undo = useUndo();
  const templates = liveOnly(ctx.data.templates).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const [editing, setEditing] = useState<ContentTemplateRow | "new" | null>(null);
  const [starting, setStarting] = useState<ContentTemplateRow | null>(null);

  async function remove(template: ContentTemplateRow) {
    try {
      await deleteTemplate(ctx.db, template.id);
      ctx.reload();
      undo.notify(`Deleted "${template.name}"`, async () => {
        try {
          await restoreTemplate(ctx.db, template.id);
          ctx.reload();
        } catch (err) {
          undo.feedback(reason(err, "Could not put the template back."));
        }
      });
    } catch (err) {
      undo.feedback(reason(err, "Could not delete the template. Try again."));
    }
  }

  const newButton = (
    <Button variant="primary" onClick={() => setEditing("new")}>
      New template
    </Button>
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-[15px] text-muted">
          A template is a checklist for one kind of post, with a default format and topic. Start an idea from it and its steps are ready to go.
        </p>
        {templates.length > 0 ? newButton : null}
      </div>

      {templates.length === 0 ? (
        <EmptyBlock
          title="No templates yet"
          text="Write the steps you repeat for each post, such as script, shoot, edit and post. Then start any idea from them."
          action={newButton}
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {templates.map((template) => {
            const steps = storedSteps(template.steps);
            return (
              <li key={template.id}>
                <Panel title={template.name} action={<span className="text-sm text-muted">{FORMAT_LABELS[template.format]}</span>} className="h-full">
                  <p className="text-[15px] text-muted">
                    {template.topic ? `Topic: ${template.topic}` : "No topic"} · {plural(steps.length, "step", "steps")}
                  </p>
                  {steps.length > 0 ? (
                    <ol className="flex flex-col gap-1.5 text-[15px]">
                      {steps.map((step, i) => (
                        <li key={`${i}-${step.title}`} className="flex flex-wrap justify-between gap-x-3">
                          <span className="min-w-0 break-words">
                            {i + 1}. {step.title}
                          </span>
                          <span className="shrink-0 text-sm text-muted">
                            {step.lead_days === 0 ? "On publish day" : `${step.lead_days} ${step.lead_days === 1 ? "day" : "days"} before`}
                          </span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-[15px] text-muted">No steps yet. Edit the template to add them.</p>
                  )}
                  <div className="mt-auto flex flex-wrap gap-2">
                    <Button variant="primary" onClick={() => setStarting(template)}>
                      Use template
                    </Button>
                    <Button variant="ghost" aria-label={`Edit ${template.name}`} onClick={() => setEditing(template)}>
                      Edit
                    </Button>
                    <Button variant="ghost" aria-label={`Delete ${template.name}`} onClick={() => remove(template)}>
                      Delete
                    </Button>
                  </div>
                </Panel>
              </li>
            );
          })}
        </ul>
      )}

      {editing ? <TemplateSheet ctx={ctx} template={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
      {starting ? <StartFromTemplateSheet ctx={ctx} template={starting} onClose={() => setStarting(null)} /> : null}
    </div>
  );
}

function TemplateSheet({ ctx, template, onClose }: { ctx: ContentContext; template: ContentTemplateRow | null; onClose: () => void }) {
  const undo = useUndo();
  const [name, setName] = useState(template?.name ?? "");
  const [format, setFormat] = useState<ContentFormat>(template?.format ?? "reel");
  const [topic, setTopic] = useState(template?.topic ?? "");
  const [rows, setRows] = useState<StepRow[]>(() =>
    storedSteps(template?.steps ?? []).map((step) => ({ title: step.title, lead_days: String(step.lead_days) })),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function updateRow(index: number, patch: Partial<StepRow>) {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const built: Array<{ title: string; lead_days: number }> = [];
    for (const row of rows) {
      // A row left completely blank is skipped, so an extra empty line never blocks saving.
      if (row.title.trim() === "" && row.lead_days.trim() === "") continue;
      const parsed = parseStepInput(row.title, row.lead_days);
      if (!parsed.ok) {
        setError(parsed.message);
        return;
      }
      built.push({ title: parsed.title, lead_days: parsed.lead_days });
    }
    const checked = parseTemplate({ name, format, topic, steps: built });
    if (!checked.ok) {
      setError(checked.message);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await saveTemplate(ctx.db, ctx.userId, checked.value, template?.id);
      onClose();
      ctx.reload();
      undo.feedback(template ? "Template saved" : "Template added");
    } catch (err) {
      undo.feedback(reason(err, "Could not save the template. Try again."));
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={template ? "Edit template" : "New template"}
      footer={
        <>
          <Button type="submit" form="template-form" variant="primary" block disabled={busy}>
            {busy ? "Saving…" : "Save template"}
          </Button>
          <Button variant="ghost" block onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <form id="template-form" noValidate className="flex flex-col gap-5" onSubmit={save}>
        {error ? (
          <p role="alert" className="rounded-xl bg-surface-2 p-3 text-[15px] text-danger">
            {error}
          </p>
        ) : null}
        <Field label="Template name">
          {(p) => <input {...p} className={inputClass} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Format">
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
          <Field label="Topic" hint="Optional. Copied to ideas made from this template.">
            {(p) => <input {...p} className={inputClass} maxLength={80} value={topic} onChange={(e) => setTopic(e.target.value)} />}
          </Field>
        </div>

        <fieldset className="flex flex-col gap-3">
          <legend className="text-[15px] font-medium">Steps, in order</legend>
          {rows.length === 0 ? <p className="text-sm text-muted">No steps yet. Add the first one.</p> : null}
          {rows.map((row, index) => (
            <div key={index} className="grid gap-2 rounded-xl bg-surface-2/60 p-3 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="text-[15px] font-medium">Step {index + 1}</span>
                <input
                  className={inputClass}
                  maxLength={STEP_TITLE_MAX}
                  value={row.title}
                  onChange={(e) => updateRow(index, { title: e.target.value })}
                  placeholder="For example, Write the script"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="text-[15px] font-medium">Days before</span>
                <input inputMode="numeric" className={inputClass} value={row.lead_days} onChange={(e) => updateRow(index, { lead_days: e.target.value })} />
              </label>
              <Button variant="ghost" aria-label={`Remove step ${index + 1}`} onClick={() => setRows((current) => current.filter((_, i) => i !== index))}>
                Remove
              </Button>
            </div>
          ))}
          <Button
            variant="secondary"
            className="w-fit"
            disabled={rows.length >= TEMPLATE_MAX_STEPS}
            onClick={() => setRows((current) => [...current, { title: "", lead_days: "0" }])}
          >
            Add step
          </Button>
          <p className="text-sm text-muted">
            &quot;Days before&quot; counts back from the publish date. 0 means the publish day. Up to {TEMPLATE_MAX_STEPS} steps, and each title up to{" "}
            {STEP_TITLE_MAX} characters.
          </p>
        </fieldset>
      </form>
    </Sheet>
  );
}

function StartFromTemplateSheet({ ctx, template, onClose }: { ctx: ContentContext; template: ContentTemplateRow; onClose: () => void }) {
  const undo = useUndo();
  const router = useRouter();
  const [name, setName] = useState(template.name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function start(e: FormEvent) {
    e.preventDefault();
    const text = name.trim();
    if (text === "") {
      setError("Give the idea a name.");
      return;
    }
    if (text.length > IDEA_LIMITS.name) {
      setError(`Keep the name to ${IDEA_LIMITS.name} characters or fewer.`);
      return;
    }
    setError(null);
    setBusy(true);
    const id = newId();
    const top = Math.max(-1, ...ctx.data.items.filter((i) => i.deleted_at === null && i.stage === "idea").map((i) => i.sort_order)) + 1;
    try {
      await createIdea(
        ctx.db,
        ctx.userId,
        { name: text, format: template.format, stage: "idea", topic: template.topic, publish_date: null, sort_order: top, template_id: template.id },
        id,
      );
    } catch (err) {
      undo.feedback(reason(err, "Could not start the idea. Try again."));
      setBusy(false);
      return;
    }

    // Each step is added on its own, so one failed step does not stop the rest.
    let failed = 0;
    for (const step of stepsFromTemplate(storedSteps(template.steps))) {
      try {
        await addStep(ctx.db, ctx.userId, { id, name: text, publish_date: null }, step);
      } catch {
        failed += 1;
      }
    }
    onClose();
    ctx.reload();
    router.push(`/life/content/${id}`);
    undo.feedback(
      failed === 0
        ? `Started "${text}" from ${template.name}`
        : `${plural(failed, "step", "steps")} could not be added. Add ${failed === 1 ? "it" : "them"} on the idea page.`,
    );
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="Start an idea"
      footer={
        <>
          <Button type="submit" form="start-template-form" variant="primary" block disabled={busy}>
            {busy ? "Starting…" : "Start idea"}
          </Button>
          <Button variant="ghost" block onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <form id="start-template-form" noValidate className="flex flex-col gap-4" onSubmit={start}>
        <p className="text-[15px] text-muted">
          {plural(storedSteps(template.steps).length, "step", "steps")} from {template.name} will be added. They are dated once the idea has a publish
          date.
        </p>
        <Field label="Idea name" error={error}>
          {(p) => <input {...p} className={inputClass} maxLength={IDEA_LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
      </form>
    </Sheet>
  );
}
