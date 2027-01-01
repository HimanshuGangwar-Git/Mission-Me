"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button, EmptyBlock, ErrorBlock, Field, Loading, ProgressBar, Sheet, inputClass, useUndo } from "@/components/ui";
import { useLoad } from "@/components/useLoad";
import { addLearningNote, loadLearning, loadLearningItem, loadLearningNotes, saveLearningItem, setLearningNoteDeleted, updateLearningItem, type LearningInput } from "@/lib/db/learning";
import { describeError, explainError } from "@/lib/errors";
import {
  DEFAULT_UNIT,
  KIND_LABEL,
  LEARNING_LIMITS,
  STATUS_LABEL,
  finishedOn,
  groupLearning,
  learningCounts,
  progressPercent,
  progressText,
  quickStep,
  startedOn,
  validateProgress,
} from "@/lib/learning";
import { formatDate, isDateKey } from "@/lib/time";
import { isModuleOn, todayFor } from "@/lib/today";
import type { LearningItemRow, LearningKind, LearningNoteRow, LearningStatus } from "@/lib/types";

const KINDS: LearningKind[] = ["book", "course", "skill", "other"];
const STATUSES: LearningStatus[] = ["planned", "in_progress", "done"];

// ---------- Form ----------

type Draft = {
  title: string;
  kind: LearningKind;
  provider: string;
  status: LearningStatus;
  current: string;
  total: string;
  unit: string;
  targetDate: string;
};

function draftFrom(item: LearningItemRow | null): Draft {
  return {
    title: item?.title ?? "",
    kind: item?.kind ?? "book",
    provider: item?.provider ?? "",
    status: item?.status ?? "planned",
    current: String(item?.progress_current ?? 0),
    total: item?.progress_total === null || item?.progress_total === undefined ? "" : String(item.progress_total),
    unit: item?.unit ?? "",
    targetDate: item?.target_date ?? "",
  };
}

/** Checks a draft and turns it into a row to save. The first problem found is returned as the error. */
function toInput(draft: Draft, existing: LearningItemRow | null, today: string): { ok: true; value: LearningInput } | { ok: false; error: string } {
  const title = draft.title.trim();
  if (!title) return { ok: false, error: "Give it a name, like “Atomic Habits” or “Python course”." };
  if (title.length > LEARNING_LIMITS.title) return { ok: false, error: `The name is ${LEARNING_LIMITS.title} characters at most.` };
  const current = draft.current.trim() === "" ? 0 : Number(draft.current);
  const total = draft.total.trim() === "" ? null : Number(draft.total);
  if (!Number.isFinite(current) || (total !== null && !Number.isFinite(total))) return { ok: false, error: "Progress is a number, like 120." };
  const problem = validateProgress(current, total);
  if (problem) return { ok: false, error: problem };
  if (draft.targetDate && !isDateKey(draft.targetDate)) return { ok: false, error: "Pick a target date from the calendar." };
  const unit = draft.unit.trim().slice(0, LEARNING_LIMITS.unit) || DEFAULT_UNIT[draft.kind];
  return {
    ok: true,
    value: {
      id: existing?.id,
      title,
      kind: draft.kind,
      provider: draft.provider.trim().slice(0, LEARNING_LIMITS.provider),
      status: draft.status,
      progress_current: current,
      progress_total: total,
      unit,
      target_date: draft.targetDate || null,
      started_on: startedOn(draft.status, existing?.started_on ?? null, today),
      finished_on: finishedOn(draft.status, existing?.finished_on ?? null, today),
    },
  };
}

function LearningForm({ item, onSaved }: { item: LearningItemRow | null; onSaved: () => void }) {
  const app = useApp();
  const undo = useUndo();
  const today = todayFor(app.profile);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(item));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
  }

  async function submit() {
    const checked = toInput(draft, item, today);
    if (!checked.ok) return setError(checked.error);
    setSaving(true);
    setError(null);
    try {
      await saveLearningItem(app.db, app.userId, checked.value);
      app.bumpData();
      undo.feedback("Saved");
      onSaved();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Field label="Name" error={error && error.includes("name") ? error : null}>
        {(p) => <input {...p} value={draft.title} onChange={(e) => set("title", e.target.value)} maxLength={LEARNING_LIMITS.title} className={inputClass} placeholder="Atomic Habits" />}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Type">
          {(p) => (
            <select
              {...p}
              value={draft.kind}
              onChange={(e) => {
                const kind = e.target.value as LearningKind;
                setDraft((d) => ({ ...d, kind, unit: d.unit === DEFAULT_UNIT[d.kind] ? "" : d.unit }));
              }}
              className={inputClass}
            >
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Status">
          {(p) => (
            <select {...p} value={draft.status} onChange={(e) => set("status", e.target.value as LearningStatus)} className={inputClass}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <Field label="Provider or author" hint="Optional. For example a publisher, a teacher or a platform.">
        {(p) => <input {...p} value={draft.provider} onChange={(e) => set("provider", e.target.value)} maxLength={LEARNING_LIMITS.provider} className={inputClass} />}
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Done so far" error={error && error.includes("Progress") ? error : null}>
          {(p) => <input {...p} inputMode="numeric" value={draft.current} onChange={(e) => set("current", e.target.value)} className={`${inputClass} tabular`} />}
        </Field>
        <Field label="Out of" hint="Leave empty if there is no total.">
          {(p) => <input {...p} inputMode="numeric" value={draft.total} onChange={(e) => set("total", e.target.value)} className={`${inputClass} tabular`} />}
        </Field>
        <Field label="Counting in">
          {(p) => <input {...p} value={draft.unit} onChange={(e) => set("unit", e.target.value)} maxLength={LEARNING_LIMITS.unit} placeholder={DEFAULT_UNIT[draft.kind]} className={inputClass} />}
        </Field>
      </div>
      <Field label="Target date" hint="Optional. When you would like to finish it.">
        {(p) => <input {...p} type="date" value={draft.targetDate} onChange={(e) => set("targetDate", e.target.value)} className={`${inputClass} tabular`} />}
      </Field>
      {error && !error.includes("name") && !error.includes("Progress") ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" block disabled={saving}>
        {saving ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

function LearningSheet({ open, item, onClose }: { open: boolean; item: LearningItemRow | null; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={item ? "Edit details" : "Add to learning"}>
      {open ? <LearningForm key={item?.id ?? "new"} item={item} onSaved={onClose} /> : null}
    </Sheet>
  );
}

// ---------- List ----------

export function LearningList() {
  const app = useApp();
  const undo = useUndo();
  const today = todayFor(app.profile);
  const on = isModuleOn(app.profile, "learning");
  const load = useCallback(() => loadLearning(app.db, app.userId), [app.db, app.userId]);
  const { data: items, error, reload } = useLoad(load, app.dataVersion);
  const [sheet, setSheet] = useState<{ open: boolean; item: LearningItemRow | null }>({ open: false, item: null });
  const [problem, setProblem] = useState<string | null>(null);

  const groups = useMemo(() => (items ? groupLearning(items) : null), [items]);
  const counts = useMemo(() => (items ? learningCounts(items) : null), [items]);
  const archived = useMemo(() => (items ?? []).filter((i) => i.archived), [items]);

  if (!on) {
    return (
      <EmptyBlock
        title="Learning is switched off"
        text="Switch it on in Settings to use it."
        action={
          <Link href="/settings" className="font-semibold underline">
            Open Settings
          </Link>
        }
      />
    );
  }
  if (error) {
    const explained = explainError(error);
    return <ErrorBlock title={explained.title} fix={explained.fix} onRetry={reload} />;
  }
  if (!items || !groups || !counts) return <Loading label="Loading learning…" />;

  async function addProgress(item: LearningItemRow, amount: number) {
    setProblem(null);
    const raw = item.progress_current + amount;
    const next = item.progress_total !== null ? Math.min(raw, item.progress_total) : raw;
    if (next === item.progress_current) return;
    try {
      await updateLearningItem(app.db, item.id, { progress_current: next });
      app.bumpData();
      undo.notify(`${item.title}: ${progressText({ ...item, progress_current: next })}`, async () => {
        await updateLearningItem(app.db, item.id, { progress_current: item.progress_current });
        app.bumpData();
      });
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  async function finish(item: LearningItemRow) {
    setProblem(null);
    try {
      await updateLearningItem(app.db, item.id, {
        status: "done",
        finished_on: finishedOn("done", item.finished_on, today),
        started_on: startedOn("done", item.started_on, today),
      });
      app.bumpData();
      undo.notify(`${item.title} marked finished`, async () => {
        await updateLearningItem(app.db, item.id, { status: item.status, finished_on: item.finished_on });
        app.bumpData();
      });
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Learning</h1>
          <p className="text-[15px] text-muted">
            {counts.inProgress} in progress · {counts.done} finished · {counts.total} in all
          </p>
        </div>
        <Button variant="primary" onClick={() => setSheet({ open: true, item: null })}>
          Add
        </Button>
      </div>

      {problem ? (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      ) : null}

      {counts.total === 0 ? (
        <EmptyBlock
          title="Nothing to learn yet"
          text="Add a book, a course or a skill. Log progress as you go, and finished things appear here too."
          action={
            <Button variant="primary" onClick={() => setSheet({ open: true, item: null })}>
              Add your first one
            </Button>
          }
        />
      ) : null}

      {groups.inProgress.length > 0 ? (
        <Section title="In progress">
          {groups.inProgress.map((item) => (
            <LearningCard key={item.id} item={item} onAdd={() => addProgress(item, 1)} onFinish={() => finish(item)} />
          ))}
        </Section>
      ) : null}

      {groups.planned.length > 0 ? (
        <Section title="Planned">
          {groups.planned.map((item) => (
            <LearningCard key={item.id} item={item} onAdd={() => addProgress(item, 1)} onFinish={() => finish(item)} />
          ))}
        </Section>
      ) : null}

      {groups.done.length > 0 ? (
        <Section title="Finished">
          {groups.done.map((item) => (
            <LearningCard key={item.id} item={item} onAdd={() => addProgress(item, 1)} onFinish={() => finish(item)} />
          ))}
        </Section>
      ) : null}

      {archived.length > 0 ? (
        <Section title={`Archived (${archived.length})`}>
          {archived.map((item) => (
            <li key={item.id}>
              <Link href={`/life/learning/${item.id}`} className="tap flex items-center justify-between gap-3 rounded-2xl bg-surface p-4 text-muted">
                <span>{item.title}</span>
                <span className="text-sm">Open</span>
              </Link>
            </li>
          ))}
        </Section>
      ) : null}

      <LearningSheet open={sheet.open} item={sheet.item} onClose={() => setSheet({ open: false, item: null })} />
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-xl font-semibold">{title}</h2>
      <ul className="flex flex-col gap-3">{children}</ul>
    </section>
  );
}

function LearningCard({ item, onAdd, onFinish }: { item: LearningItemRow; onAdd: () => void; onFinish: () => void }) {
  const percent = progressPercent(item.progress_current, item.progress_total);
  const complete = percent === 100 && item.status !== "done";
  return (
    <li className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
      <div className="flex flex-col gap-1">
        <Link href={`/life/learning/${item.id}`} className="tap font-display text-lg font-semibold underline-offset-4 hover:underline">
          {item.title}
        </Link>
        <p className="text-sm text-muted">
          {KIND_LABEL[item.kind]}
          {item.provider ? ` · ${item.provider}` : ""}
          {item.target_date ? ` · Target ${formatDate(item.target_date)}` : ""}
        </p>
      </div>
      <p className="tabular text-[15px]">{progressText(item)}</p>
      <ProgressBar percent={percent} label={`Progress for ${item.title}`} />
      {complete ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[15px]">All done?</p>
          <Button variant="secondary" onClick={onFinish}>
            Mark finished
          </Button>
        </div>
      ) : null}
      {item.status === "in_progress" && !complete ? (
        <div>
          <Button variant="secondary" onClick={onAdd} aria-label={`${quickStep(item.unit)} for ${item.title}`}>
            {quickStep(item.unit)}
          </Button>
        </div>
      ) : null}
    </li>
  );
}

// ---------- Detail ----------

export function LearningDetail({ id }: { id: string }) {
  const app = useApp();
  const load = useCallback(async () => {
    const [item, notes] = await Promise.all([loadLearningItem(app.db, app.userId, id), loadLearningNotes(app.db, app.userId, id)]);
    return { item, notes };
  }, [app.db, app.userId, id]);
  const { data, error, reload } = useLoad(load, app.dataVersion);

  if (error) {
    const explained = explainError(error);
    return <ErrorBlock title={explained.title} fix={explained.fix} onRetry={reload} />;
  }
  if (!data) return <Loading label="Loading…" />;
  if (!data.item) {
    return (
      <EmptyBlock
        title="This item is not here any more"
        text="It may have been deleted. Your other learning is still on the list."
        action={
          <Link href="/life/learning" className="font-semibold underline">
            Back to Learning
          </Link>
        }
      />
    );
  }
  return <LearningDetailBody item={data.item} notes={data.notes} />;
}

function LearningDetailBody({ item, notes }: { item: LearningItemRow; notes: LearningNoteRow[] }) {
  const app = useApp();
  const undo = useUndo();
  const router = useRouter();
  const today = todayFor(app.profile);
  const [editing, setEditing] = useState(false);
  const [progressDraft, setProgressDraft] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const percent = progressPercent(item.progress_current, item.progress_total);

  async function run(action: () => Promise<void>) {
    setProblem(null);
    try {
      await action();
      app.bumpData();
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  function saveProgress() {
    const value = progressDraft === null || progressDraft.trim() === "" ? 0 : Number(progressDraft);
    const check = validateProgress(value, item.progress_total);
    if (check) return setProblem(check);
    const previous = item.progress_current;
    void run(async () => {
      await updateLearningItem(app.db, item.id, { progress_current: value });
      setProgressDraft(null);
      undo.notify("Progress saved", async () => {
        await updateLearningItem(app.db, item.id, { progress_current: previous });
        app.bumpData();
      });
    });
  }

  function changeStatus(status: LearningStatus) {
    if (status === item.status) return;
    const previous = { status: item.status, started_on: item.started_on, finished_on: item.finished_on };
    void run(async () => {
      await updateLearningItem(app.db, item.id, {
        status,
        started_on: startedOn(status, item.started_on, today),
        finished_on: finishedOn(status, item.finished_on, today),
      });
      undo.notify(`Now ${STATUS_LABEL[status].toLowerCase()}`, async () => {
        await updateLearningItem(app.db, item.id, previous);
        app.bumpData();
      });
    });
  }

  function setArchived(archived: boolean) {
    void run(async () => {
      await updateLearningItem(app.db, item.id, { archived });
      undo.notify(archived ? "Archived" : "Restored", async () => {
        await updateLearningItem(app.db, item.id, { archived: !archived });
        app.bumpData();
      });
    });
  }

  function deleteItem() {
    void run(async () => {
      await updateLearningItem(app.db, item.id, { deleted_at: new Date().toISOString() });
      undo.notify("Deleted", async () => {
        await updateLearningItem(app.db, item.id, { deleted_at: null });
        app.bumpData();
      });
      router.push("/life/learning");
    });
  }

  function addNote() {
    const text = noteDraft.trim();
    if (!text) return setProblem("Write the note first.");
    if (text.length > LEARNING_LIMITS.note) return setProblem(`A note is ${LEARNING_LIMITS.note} characters at most.`);
    void run(async () => {
      await addLearningNote(app.db, app.userId, item.id, text);
      setNoteDraft("");
    });
  }

  function deleteNote(note: LearningNoteRow) {
    void run(async () => {
      await setLearningNoteDeleted(app.db, note.id, true);
      undo.notify("Note deleted", async () => {
        await setLearningNoteDeleted(app.db, note.id, false);
        app.bumpData();
      });
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <Link href="/life/learning" className="tap inline-flex items-center font-medium underline">
        ← Learning
      </Link>
      <header className="flex flex-col gap-2">
        <h1 className="font-display text-3xl font-semibold">{item.title}</h1>
        <p className="text-[15px] text-muted">
          {KIND_LABEL[item.kind]}
          {item.provider ? ` · ${item.provider}` : ""} · {STATUS_LABEL[item.status]}
        </p>
      </header>

      {problem ? (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      ) : null}

      <section aria-labelledby="progress-h" className="flex flex-col gap-4 rounded-2xl bg-surface p-5">
        <h2 id="progress-h" className="font-display text-xl font-semibold">
          Progress
        </h2>
        <p className="tabular text-2xl font-semibold">{progressText(item)}</p>
        <ProgressBar percent={percent} label={`Progress for ${item.title}`} />
        <div className="flex flex-wrap items-end gap-3">
          <Field label={`Where you are now (${item.unit})`}>
            {(p) => (
              <input
                {...p}
                inputMode="numeric"
                value={progressDraft ?? String(item.progress_current)}
                onChange={(e) => setProgressDraft(e.target.value)}
                className={`${inputClass} tabular w-40`}
              />
            )}
          </Field>
          <Button variant="secondary" onClick={saveProgress}>
            Save progress
          </Button>
        </div>
        <div role="group" aria-label="Status" className="flex flex-wrap gap-2">
          {STATUSES.map((s) => (
            <Button key={s} variant={item.status === s ? "primary" : "secondary"} aria-pressed={item.status === s} onClick={() => changeStatus(s)}>
              {STATUS_LABEL[s]}
            </Button>
          ))}
        </div>
        <dl className="grid grid-cols-2 gap-3 text-[15px]">
          <div>
            <dt className="text-muted">Target</dt>
            <dd className="tabular">{item.target_date ? formatDate(item.target_date) : "Not set"}</dd>
          </div>
          <div>
            <dt className="text-muted">Started</dt>
            <dd className="tabular">{item.started_on ? formatDate(item.started_on) : "Not yet"}</dd>
          </div>
          <div>
            <dt className="text-muted">Finished</dt>
            <dd className="tabular">{item.finished_on ? formatDate(item.finished_on) : "Not yet"}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setEditing(true)}>
            Edit details
          </Button>
          <Button variant="ghost" onClick={() => setArchived(!item.archived)}>
            {item.archived ? "Restore to the list" : "Archive"}
          </Button>
        </div>
      </section>

      <section aria-labelledby="notes-h" className="flex flex-col gap-3">
        <h2 id="notes-h" className="font-display text-xl font-semibold">
          Notes
        </h2>
        <div className="flex flex-col gap-2">
          <label htmlFor="note-text" className="sr-only">
            Write a note
          </label>
          <textarea
            id="note-text"
            rows={3}
            maxLength={LEARNING_LIMITS.note}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder="What stuck with you? One idea, one question, one next step."
            className={inputClass}
          />
          <div>
            <Button variant="primary" onClick={addNote}>
              Add note
            </Button>
          </div>
        </div>
        {notes.length === 0 ? (
          <p className="text-[15px] text-muted">No notes yet. Notes stay with this item, so you can find them later.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {notes.map((note) => (
              <li key={note.id} className="flex flex-col gap-2 rounded-xl bg-surface p-4">
                <p className="whitespace-pre-wrap text-[15px]">{note.body}</p>
                <div className="flex items-center justify-between gap-3">
                  <span className="tabular text-sm text-muted">{formatDate(note.created_at.slice(0, 10))}</span>
                  <Button variant="ghost" className="text-danger" onClick={() => deleteNote(note)} aria-label={`Delete note from ${formatDate(note.created_at.slice(0, 10))}`}>
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div>
        <Button variant="ghost" className="text-danger" onClick={deleteItem}>
          Delete this item
        </Button>
      </div>

      <LearningSheet open={editing} item={item} onClose={() => setEditing(false)} />
    </div>
  );
}
