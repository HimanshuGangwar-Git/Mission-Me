// Data access for the Content module. Every call is checked by Row Level Security in Postgres,
// so these calls can only ever read or write the signed-in user's rows.

import { COVER_BUCKET, coverPath } from "../content/covers";
import type { CardMove } from "../content/board";
import { dueDateFor, newTaskFor, taskPatchesFor, taskTitleFor, type TaskPatch } from "../content/steps";
import type { TemplateDraft } from "../content/templates";
import type { PerformanceInput } from "../content/performance";
import type {
  ContentFormat,
  ContentItemRow,
  ContentPerformanceRow,
  ContentSettingsRow,
  ContentStage,
  ContentStepRow,
  ContentTemplateRow,
  ContentVersionRow,
  TaskRow,
} from "../types";
import { createTask, DataError, newId, restoreTask, softDeleteTask, unwrap, updateTask, type Db, type Result } from "./data";

const PAGE_SIZE = 1000;

/** Reads every row of a table, one page at a time, so no row is silently cut off. */
async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<unknown>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const got = unwrap((await page(from, from + PAGE_SIZE - 1)) as Result<T[]>);
    rows.push(...got);
    if (got.length < PAGE_SIZE) return rows;
  }
}

export type ContentData = {
  items: ContentItemRow[];
  versions: ContentVersionRow[];
  steps: ContentStepRow[];
  templates: ContentTemplateRow[];
  performance: ContentPerformanceRow[];
  settings: ContentSettingsRow | null;
  /** The Plan tasks that steps point at. Deleted tasks are included, so the screen can say so. */
  tasks: Map<string, TaskRow>;
};

/** Every content row for the user. Deleted rows are included, so Undo and the screens can use them. */
export async function loadContentData(db: Db, userId: string): Promise<ContentData> {
  const table = (name: string) => (from: number, to: number) =>
    db
      .from(name)
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to);

  const [items, versions, steps, templates, performance, settingsRes] = await Promise.all([
    fetchAll<ContentItemRow>(table("content_items")),
    fetchAll<ContentVersionRow>(table("content_versions")),
    fetchAll<ContentStepRow>(table("content_steps")),
    fetchAll<ContentTemplateRow>(table("content_templates")),
    fetchAll<ContentPerformanceRow>(table("content_performance")),
    db.from("content_settings").select("*").eq("user_id", userId),
  ]);

  const settingsRows = unwrap(settingsRes as Result<ContentSettingsRow[]>);

  const taskIds = [...new Set(steps.map((step) => step.task_id).filter((id): id is string => id !== null))];
  const tasks = new Map<string, TaskRow>();
  for (let i = 0; i < taskIds.length; i += 200) {
    const res = await db.from("tasks").select("*").eq("user_id", userId).in("id", taskIds.slice(i, i + 200));
    for (const row of unwrap(res as Result<TaskRow[]>)) tasks.set(row.id, row);
  }

  return { items, versions, steps, templates, performance, settings: settingsRows[0] ?? null, tasks };
}

// ---------- Ideas on the board ----------

export type NewIdea = {
  name: string;
  format: ContentFormat;
  stage?: ContentStage;
  sort_order: number;
  topic?: string;
  publish_date?: string | null;
  template_id?: string | null;
};

export async function createIdea(db: Db, userId: string, input: NewIdea, id: string = newId()): Promise<void> {
  const res = await db.from("content_items").insert({
    id,
    user_id: userId,
    name: input.name,
    format: input.format,
    stage: input.stage ?? "idea",
    sort_order: input.sort_order,
    topic: input.topic ?? "",
    publish_date: input.publish_date ?? null,
    template_id: input.template_id ?? null,
  });
  unwrap(res as Result<unknown>);
}

export type IdeaPatch = Partial<
  Pick<
    ContentItemRow,
    | "name"
    | "stage"
    | "sort_order"
    | "format"
    | "topic"
    | "publish_date"
    | "hook"
    | "script"
    | "shot_list"
    | "caption"
    | "hashtags"
    | "publish_title"
    | "description"
    | "reference_links"
    | "cover_path"
  >
>;

export async function updateIdea(db: Db, id: string, patch: IdeaPatch): Promise<void> {
  const res = await db.from("content_items").update(patch).eq("id", id);
  unwrap(res as Result<unknown>);
}

/** Saves the stage and position of every card that moved. */
export async function saveMoves(db: Db, moves: readonly CardMove[]): Promise<void> {
  const results = await Promise.all(
    moves.map((move) => db.from("content_items").update({ stage: move.stage, sort_order: move.sort_order }).eq("id", move.id)),
  );
  for (const res of results) unwrap(res as Result<unknown>);
}

/**
 * Deletes an idea. Its live step tasks are removed from Plan too, with the same timestamp as the idea,
 * so they can be found again later (see tasksRemovedWith). Returns the ids of the tasks it removed.
 * Undo gives exactly those back, and leaves alone any task that was already removed from Plan before.
 */
export async function deleteIdea(
  db: Db,
  item: ContentItemRow,
  steps: readonly ContentStepRow[],
  tasks: ReadonlyMap<string, TaskRow>,
): Promise<string[]> {
  const stamp = new Date().toISOString();
  const removed: string[] = [];
  for (const step of steps) {
    if (step.deleted_at !== null || !step.task_id) continue;
    const task = tasks.get(step.task_id);
    if (!task || task.deleted_at !== null) continue;
    await updateTask(db, task.id, { deleted_at: stamp });
    removed.push(task.id);
  }
  const res = await db.from("content_items").update({ deleted_at: stamp }).eq("id", item.id);
  unwrap(res as Result<unknown>);
  return removed;
}

export async function restoreIdea(db: Db, item: ContentItemRow, removedTaskIds: readonly string[]): Promise<void> {
  for (const id of removedTaskIds) await restoreTask(db, id);
  const res = await db.from("content_items").update({ deleted_at: null }).eq("id", item.id);
  unwrap(res as Result<unknown>);
}

/** Brings the Plan tasks of an idea's steps into line with its name, publish date and step titles or lead times. */
export async function syncPlanTasks(
  db: Db,
  idea: Pick<ContentItemRow, "name" | "publish_date">,
  steps: readonly ContentStepRow[],
  tasks: ReadonlyMap<string, TaskRow>,
  options: { syncTitles: boolean; syncDates: boolean },
): Promise<number> {
  const patches: TaskPatch[] = taskPatchesFor(idea, steps, tasks, options);
  await Promise.all(
    patches.map((patch) => {
      const { taskId, ...fields } = patch;
      return updateTask(db, taskId, fields);
    }),
  );
  return patches.length;
}

// ---------- Platform versions ----------

export async function addVersion(
  db: Db,
  userId: string,
  itemId: string,
  input: { format: ContentFormat; publish_date: string | null },
  id: string = newId(),
): Promise<void> {
  const res = await db.from("content_versions").insert({
    id,
    user_id: userId,
    item_id: itemId,
    format: input.format,
    publish_date: input.publish_date,
  });
  unwrap(res as Result<unknown>);
}

export async function updateVersion(
  db: Db,
  id: string,
  patch: Partial<Pick<ContentVersionRow, "format" | "publish_date" | "status" | "posted_on">>,
): Promise<void> {
  const res = await db.from("content_versions").update(patch).eq("id", id);
  unwrap(res as Result<unknown>);
}

export async function deleteVersion(db: Db, id: string): Promise<void> {
  const res = await db.from("content_versions").update({ deleted_at: new Date().toISOString() }).eq("id", id);
  unwrap(res as Result<unknown>);
}

export async function restoreVersion(db: Db, id: string): Promise<void> {
  const res = await db.from("content_versions").update({ deleted_at: null }).eq("id", id);
  unwrap(res as Result<unknown>);
}

// ---------- Production steps (each one is also a Plan task) ----------

/** The parts of an idea that steps and their Plan tasks need. */
export type IdeaForSteps = Pick<ContentItemRow, "id" | "name" | "publish_date">;

/** Adds a step and its Plan task. The task is dated from the idea's publish date. */
export async function addStep(
  db: Db,
  userId: string,
  idea: IdeaForSteps,
  input: { title: string; lead_days: number; sort_order: number },
  id: string = newId(),
): Promise<void> {
  const inserted = await db.from("content_steps").insert({
    id,
    user_id: userId,
    item_id: idea.id,
    title: input.title,
    lead_days: input.lead_days,
    sort_order: input.sort_order,
  });
  unwrap(inserted as Result<unknown>);
  await attachPlanTask(db, userId, idea, { id, title: input.title, lead_days: input.lead_days, done: false });
}

/** Makes a Plan task for a step that has none, for example after its task was removed from Plan. */
export async function addStepToPlan(db: Db, userId: string, idea: IdeaForSteps, step: ContentStepRow): Promise<void> {
  await attachPlanTask(db, userId, idea, { id: step.id, title: step.title, lead_days: step.lead_days, done: step.done });
}

async function attachPlanTask(
  db: Db,
  userId: string,
  idea: Pick<ContentItemRow, "name" | "publish_date">,
  step: { id: string; title: string; lead_days: number; done: boolean },
): Promise<void> {
  const task = await createTask(db, userId, newTaskFor(idea.name, step.title, idea.publish_date, step.lead_days));
  if (step.done) await updateTask(db, task.id, { status: "done", completed_at: new Date().toISOString() });
  const linked = await db.from("content_steps").update({ task_id: task.id }).eq("id", step.id);
  unwrap(linked as Result<unknown>);
}

/**
 * Changes a step's title or lead time. The Plan task follows: its title, and its date when the lead time changed.
 */
export async function updateStep(
  db: Db,
  idea: Pick<ContentItemRow, "name" | "publish_date">,
  step: ContentStepRow,
  patch: { title?: string; lead_days?: number },
  tasks: ReadonlyMap<string, TaskRow>,
): Promise<void> {
  const saved = await db.from("content_steps").update(patch).eq("id", step.id);
  unwrap(saved as Result<unknown>);
  const task = step.task_id ? tasks.get(step.task_id) : undefined;
  if (!task || task.deleted_at !== null) return;
  const fields: Partial<TaskRow> = {};
  if (patch.title !== undefined) fields.title = taskTitleFor(idea.name, patch.title);
  if (patch.lead_days !== undefined) fields.planned_date = dueDateFor(idea.publish_date, patch.lead_days);
  if (Object.keys(fields).length > 0) await updateTask(db, task.id, fields);
}

/**
 * Marks a step done or not. While the step has a Plan task, the task is updated too, so Plan shows the same state.
 */
export async function setStepDone(db: Db, step: ContentStepRow, done: boolean, tasks: ReadonlyMap<string, TaskRow>): Promise<void> {
  const saved = await db.from("content_steps").update({ done }).eq("id", step.id);
  unwrap(saved as Result<unknown>);
  const task = step.task_id ? tasks.get(step.task_id) : undefined;
  if (!task || task.deleted_at !== null) return;
  await updateTask(db, task.id, done ? { status: "done", completed_at: new Date().toISOString() } : { status: "open", completed_at: null });
}

/**
 * Removes a step and its live Plan task. Returns the id of the task it removed, or null, so Undo can restore exactly that.
 */
export async function deleteStep(db: Db, step: ContentStepRow, tasks: ReadonlyMap<string, TaskRow>): Promise<string | null> {
  const task = step.task_id ? tasks.get(step.task_id) : undefined;
  const removedTaskId = task && task.deleted_at === null ? task.id : null;
  if (removedTaskId) await softDeleteTask(db, removedTaskId);
  const saved = await db.from("content_steps").update({ deleted_at: new Date().toISOString() }).eq("id", step.id);
  unwrap(saved as Result<unknown>);
  return removedTaskId;
}

export async function restoreStep(db: Db, step: ContentStepRow, removedTaskId: string | null): Promise<void> {
  if (removedTaskId) await restoreTask(db, removedTaskId);
  const saved = await db.from("content_steps").update({ deleted_at: null }).eq("id", step.id);
  unwrap(saved as Result<unknown>);
}

// ---------- Templates ----------

export async function saveTemplate(db: Db, userId: string, draft: TemplateDraft, id: string = newId()): Promise<void> {
  const res = await db.from("content_templates").upsert({
    id,
    user_id: userId,
    name: draft.name,
    format: draft.format,
    topic: draft.topic,
    steps: draft.steps,
    deleted_at: null,
  });
  unwrap(res as Result<unknown>);
}

export async function deleteTemplate(db: Db, id: string): Promise<void> {
  const res = await db.from("content_templates").update({ deleted_at: new Date().toISOString() }).eq("id", id);
  unwrap(res as Result<unknown>);
}

export async function restoreTemplate(db: Db, id: string): Promise<void> {
  const res = await db.from("content_templates").update({ deleted_at: null }).eq("id", id);
  unwrap(res as Result<unknown>);
}

// ---------- Performance log ----------

export async function savePerformance(db: Db, userId: string, input: PerformanceInput, id: string = newId()): Promise<void> {
  const res = await db.from("content_performance").upsert({
    id,
    user_id: userId,
    item_id: input.item_id,
    version_id: input.version_id,
    format: input.format,
    topic: input.topic,
    posted_on: input.posted_on,
    views: input.views,
    likes: input.likes,
    comments: input.comments,
    saves: input.saves,
    followers_gained: input.followers_gained,
    note: input.note,
    deleted_at: null,
  });
  unwrap(res as Result<unknown>);
}

export async function deletePerformance(db: Db, id: string): Promise<void> {
  const res = await db.from("content_performance").update({ deleted_at: new Date().toISOString() }).eq("id", id);
  unwrap(res as Result<unknown>);
}

export async function restorePerformance(db: Db, id: string): Promise<void> {
  const res = await db.from("content_performance").update({ deleted_at: null }).eq("id", id);
  unwrap(res as Result<unknown>);
}

// ---------- Weekly target ----------

export async function saveWeeklyTarget(db: Db, userId: string, postsPerWeek: number): Promise<void> {
  const res = await db.from("content_settings").upsert({ user_id: userId, posts_per_week: postsPerWeek }, { onConflict: "user_id" });
  unwrap(res as Result<unknown>);
}

// ---------- Cover photos (private bucket, signed links) ----------

export async function uploadCover(db: Db, userId: string, ideaId: string, file: File): Promise<string> {
  const path = coverPath(userId, ideaId, file.type, newId());
  const { error } = await db.storage.from(COVER_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new DataError(error.message, "server");
  return path;
}

/** A short-lived link to a private cover. It works for five minutes. */
export async function coverUrl(db: Db, path: string): Promise<string> {
  const { data, error } = await db.storage.from(COVER_BUCKET).createSignedUrl(path, 300);
  if (error || !data) throw new DataError(error?.message ?? "Could not open the picture.", "server");
  return data.signedUrl;
}

export async function removeCover(db: Db, path: string): Promise<void> {
  const { error } = await db.storage.from(COVER_BUCKET).remove([path]);
  if (error) throw new DataError(error.message, "server");
}
