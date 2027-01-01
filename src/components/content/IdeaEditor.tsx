"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button, EmptyBlock, Field, inputClass, areaClass, useUndo } from "@/components/ui";
import { FORMATS, FORMAT_LABELS, planMove, STAGE_LABELS, STAGES } from "@/lib/content/board";
import { draftFromRow, IDEA_LIMITS, lengthHint, parseIdeaDraft, type IdeaDraft, type IdeaField } from "@/lib/content/ideas";
import { liveOnly, stepsForIdea, tasksRemovedWith } from "@/lib/content/view";
import { deleteIdea, restoreIdea, saveMoves, syncPlanTasks, updateIdea } from "@/lib/db/content";
import type { ContentItemRow } from "@/lib/types";
import { CoverField } from "./CoverField";
import type { ContentContext } from "./ContentScreen";
import { StepsPanel, VersionsPanel } from "./IdeaPanels";
import { Panel } from "./Panel";
import { reason } from "./shared";

type TextField = keyof typeof IDEA_LIMITS;

/** One idea: its cover, its details, its production steps, its platform versions, and delete. */
export function IdeaEditor({ ctx, id }: { ctx: ContentContext; id: string }) {
  const item = ctx.data.items.find((row) => row.id === id) ?? null;
  if (!item) {
    return (
      <EmptyBlock
        title="This idea was not found"
        text="It may have been removed. The board lists the ideas that are there."
        action={<BoardButton />}
      />
    );
  }
  if (item.deleted_at !== null) return <DeletedIdea ctx={ctx} item={item} />;
  return <IdeaForm key={item.id} ctx={ctx} item={item} />;
}

function BoardButton() {
  return (
    <Link href="/life/content" className="tap inline-flex items-center rounded-xl bg-accent px-4 font-medium text-on-accent">
      Go to the board
    </Link>
  );
}

function DeletedIdea({ ctx, item }: { ctx: ContentContext; item: ContentItemRow }) {
  const undo = useUndo();
  const [busy, setBusy] = useState(false);

  async function restore() {
    setBusy(true);
    try {
      await restoreIdea(ctx.db, item, tasksRemovedWith(item, ctx.data.steps, ctx.data.tasks));
      ctx.reload();
      undo.feedback(`Restored "${item.name}"`);
    } catch (e) {
      undo.feedback(reason(e, "Could not restore the idea. Try again."));
      setBusy(false);
    }
  }

  return (
    <EmptyBlock
      title="This idea was deleted"
      text={`"${item.name}" is not on the board. Restore it to bring it back with its steps.`}
      action={
        <Button variant="primary" onClick={restore} disabled={busy}>
          {busy ? "Restoring…" : "Restore idea"}
        </Button>
      }
    />
  );
}

function IdeaForm({ ctx, item }: { ctx: ContentContext; item: ContentItemRow }) {
  const undo = useUndo();
  const router = useRouter();
  const [draft, setDraft] = useState<IdeaDraft>(() => draftFromRow(item));
  const [errors, setErrors] = useState<Partial<Record<IdeaField, string>>>({});
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const steps = stepsForIdea(ctx.data.steps, item.id);

  function set<K extends IdeaField>(key: K, value: IdeaDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function hintFor(field: TextField): string {
    return lengthHint(draft[field], IDEA_LIMITS[field]);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const parsed = parseIdeaDraft(draft);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      undo.feedback("Fix the highlighted fields, then save again.");
      return;
    }
    setErrors({});
    const v = parsed.value;
    const stageChanged = v.stage !== item.stage;
    const nameChanged = v.name !== item.name;
    const dateChanged = v.publish_date !== item.publish_date;
    setSaving(true);
    try {
      await updateIdea(ctx.db, item.id, {
        name: v.name,
        format: v.format,
        topic: v.topic,
        publish_date: v.publish_date,
        hook: v.hook,
        script: v.script,
        shot_list: v.shot_list,
        caption: v.caption,
        hashtags: v.hashtags,
        publish_title: v.publish_title,
        description: v.description,
        reference_links: v.reference_links,
      });
      if (stageChanged) {
        // A new stage puts the idea at the bottom of that column, the same as dragging it there.
        const cards = liveOnly(ctx.data.items);
        const bottom = cards.filter((card) => card.stage === v.stage).length;
        await saveMoves(ctx.db, planMove(cards, item.id, v.stage, bottom));
      }
      // Plan tasks follow a new name or a new publish date. Other edits leave them alone.
      const moved =
        nameChanged || dateChanged
          ? await syncPlanTasks(ctx.db, { name: v.name, publish_date: v.publish_date }, steps, ctx.data.tasks, {
              syncTitles: nameChanged,
              syncDates: dateChanged,
            })
          : 0;
      ctx.reload();
      undo.feedback(moved > 0 ? `Saved. ${moved} Plan ${moved === 1 ? "task" : "tasks"} updated to match.` : "Saved");
    } catch (err) {
      undo.feedback(reason(err, "Could not save. Your changes are still here. Try again."));
    } finally {
      setSaving(false);
    }
  }

  async function removeIdea() {
    setRemoving(true);
    try {
      const removedTaskIds = await deleteIdea(ctx.db, item, steps, ctx.data.tasks);
      ctx.reload();
      router.push("/life/content");
      undo.notify(`Deleted "${item.name}"`, async () => {
        try {
          await restoreIdea(ctx.db, item, removedTaskIds);
          ctx.reload();
        } catch (err) {
          ctx.reload();
          undo.feedback(reason(err, "Could not put the idea back. Try again."));
        }
      });
    } catch (err) {
      undo.feedback(reason(err, "Could not delete the idea. Try again."));
      setRemoving(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Panel title="Cover">
        <CoverField key={item.cover_path ?? "none"} ctx={ctx} item={item} />
      </Panel>

      <form onSubmit={save} noValidate aria-label="Idea details" className="flex flex-col gap-5">
        <Panel title="Basics">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" error={errors.name} hint={hintFor("name")}>
              {(p) => <input {...p} className={inputClass} maxLength={IDEA_LIMITS.name} value={draft.name} onChange={(e) => set("name", e.target.value)} />}
            </Field>
            <Field label="Stage" error={errors.stage}>
              {(p) => (
                <select {...p} className={inputClass} value={draft.stage} onChange={(e) => set("stage", e.target.value as IdeaDraft["stage"])}>
                  {STAGES.map((s) => (
                    <option key={s} value={s}>
                      {STAGE_LABELS[s]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Format" error={errors.format}>
              {(p) => (
                <select {...p} className={inputClass} value={draft.format} onChange={(e) => set("format", e.target.value as IdeaDraft["format"])}>
                  {FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {FORMAT_LABELS[f]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Topic" error={errors.topic} hint={hintFor("topic")}>
              {(p) => <input {...p} className={inputClass} maxLength={IDEA_LIMITS.topic} value={draft.topic} onChange={(e) => set("topic", e.target.value)} />}
            </Field>
            <Field label="Publish date" error={errors.publish_date} hint="Steps are dated back from this day. Plan tasks move with it.">
              {(p) => <input {...p} type="date" className={inputClass} value={draft.publish_date} onChange={(e) => set("publish_date", e.target.value)} />}
            </Field>
          </div>
        </Panel>

        <Panel title="Script and shots">
          <TextBlock label="Hook" field="hook" rows={2} error={errors.hook} hint={hintFor("hook")} draft={draft} set={set} />
          <TextBlock label="Script" field="script" rows={8} error={errors.script} hint={hintFor("script")} draft={draft} set={set} />
          <TextBlock label="Shot list" field="shot_list" rows={5} error={errors.shot_list} hint={hintFor("shot_list")} draft={draft} set={set} />
        </Panel>

        <Panel title="Publish copy">
          <TextBlock label="Caption" field="caption" rows={4} error={errors.caption} hint={hintFor("caption")} draft={draft} set={set} />
          <Field label="Hashtags" error={errors.hashtags} hint={hintFor("hashtags")}>
            {(p) => (
              <input {...p} className={inputClass} maxLength={IDEA_LIMITS.hashtags} value={draft.hashtags} onChange={(e) => set("hashtags", e.target.value)} />
            )}
          </Field>
          <Field label="Title" error={errors.publish_title} hint={hintFor("publish_title")}>
            {(p) => (
              <input
                {...p}
                className={inputClass}
                maxLength={IDEA_LIMITS.publish_title}
                value={draft.publish_title}
                onChange={(e) => set("publish_title", e.target.value)}
              />
            )}
          </Field>
          <TextBlock label="Description" field="description" rows={4} error={errors.description} hint={hintFor("description")} draft={draft} set={set} />
          <TextBlock
            label="Reference links"
            field="reference_links"
            rows={3}
            error={errors.reference_links}
            hint={`One link per line. ${hintFor("reference_links")}`}
            draft={draft}
            set={set}
          />
        </Panel>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </form>

      <StepsPanel ctx={ctx} item={item} />
      <VersionsPanel ctx={ctx} item={item} />

      <Panel title="Delete this idea">
        <p className="text-[15px] text-muted">
          The idea leaves the board. Its steps and versions are hidden with it, and Plan tasks made from its steps are removed. Undo brings them
          back for a few seconds.
        </p>
        <div>
          {/* An outline with danger-coloured text reads well in both themes. A filled red button does not. */}
          <button
            type="button"
            onClick={removeIdea}
            disabled={removing}
            className="tap inline-flex items-center justify-center rounded-xl border border-danger px-4 font-medium text-danger hover:bg-danger/10 disabled:opacity-50"
          >
            {removing ? "Deleting…" : "Delete idea"}
          </button>
        </div>
      </Panel>
    </div>
  );
}

/** A long text field with a counter under it. */
function TextBlock({
  label,
  field,
  rows,
  error,
  hint,
  draft,
  set,
}: {
  label: string;
  field: TextField;
  rows: number;
  error?: string;
  hint: string;
  draft: IdeaDraft;
  set: <K extends IdeaField>(key: K, value: IdeaDraft[K]) => void;
}): ReactNode {
  return (
    <Field label={label} error={error} hint={hint}>
      {(p) => (
        <textarea
          {...p}
          rows={rows}
          maxLength={IDEA_LIMITS[field]}
          className={`${areaClass} min-h-[44px] resize-y`}
          value={draft[field]}
          onChange={(e) => set(field, e.target.value)}
        />
      )}
    </Field>
  );
}
