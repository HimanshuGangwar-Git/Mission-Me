"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Button, EmptyBlock, Field, inputClass, areaClass, Sheet, useUndo } from "@/components/ui";
import { FORMATS, FORMAT_LABELS } from "@/lib/content/board";
import { IDEA_LIMITS } from "@/lib/content/ideas";
import { engagementRate, type Group, parseCount, summarisePerformance } from "@/lib/content/performance";
import { liveOnly, performanceRows, toPerformancePost, versionsForIdea } from "@/lib/content/view";
import { deletePerformance, restorePerformance, savePerformance } from "@/lib/db/content";
import { isDateKey } from "@/lib/time";
import type { ContentFormat, ContentPerformanceRow } from "@/lib/types";
import type { ContentContext } from "./ContentScreen";
import { Panel } from "./Panel";
import { countText, dayLabel, plural, rateText, reason } from "./shared";

function signed(n: number): string {
  if (n > 0) return `+${countText(n)}`;
  if (n < 0) return `−${countText(-n)}`;
  return "0";
}

export function PerformanceView({ ctx }: { ctx: ContentContext }) {
  const undo = useUndo();
  const rows = useMemo(() => performanceRows(ctx.data.performance), [ctx.data.performance]);
  const summary = useMemo(() => summarisePerformance(rows.map(toPerformancePost)), [rows]);
  const [sheet, setSheet] = useState<ContentPerformanceRow | "new" | null>(null);
  const logButton = (
    <Button variant="primary" onClick={() => setSheet("new")}>
      Log a post
    </Button>
  );

  async function remove(row: ContentPerformanceRow) {
    try {
      await deletePerformance(ctx.db, row.id);
      ctx.reload();
      undo.notify("Post removed from the log", async () => {
        try {
          await restorePerformance(ctx.db, row.id);
          ctx.reload();
        } catch (err) {
          undo.feedback(reason(err, "Could not put the post back."));
        }
      });
    } catch (err) {
      undo.feedback(reason(err, "Could not remove the post. Try again."));
    }
  }

  if (rows.length === 0) {
    return (
      <>
        <EmptyBlock
          title="No posts logged yet"
          text="After you post, enter the numbers here. With a few posts, this shows your best topics and formats."
          action={logButton}
        />
        {sheet ? <PerformanceSheet ctx={ctx} row={null} onClose={() => setSheet(null)} /> : null}
      </>
    );
  }

  const totals = summary.totals;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15px] text-muted">
          Engagement is likes, comments and saves. The rate is engagement for every 100 views.
        </p>
        {logButton}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Posts logged" value={countText(summary.posts)} />
        <Stat label="Views" value={countText(totals.views)} />
        <Stat label="Engagement rate" value={rateText(summary.rate)} />
        <Stat label="Followers gained" value={signed(totals.followers)} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <RankPanel title="Best topics" ranked={summary.topics.ranked} note={summary.topics.note} kind="topic" />
        <RankPanel title="Best formats" ranked={summary.formats.ranked} note={summary.formats.note} kind="format" />
      </div>

      <Panel title="Logged posts">
        <ul className="flex flex-col gap-2">
          {rows.map((row) => {
            const engagements = row.likes + row.comments + row.saves;
            return (
              <li key={row.id} className="flex flex-col gap-2 rounded-xl bg-surface-2/60 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <p className="min-w-0 break-words text-[16px] font-medium">{row.topic || "No topic"}</p>
                  <p className="text-sm text-muted">{dayLabel(row.posted_on)}</p>
                </div>
                <p className="tabular text-sm text-muted">
                  {FORMAT_LABELS[row.format]} · {countText(row.views)} views · {countText(engagements)} engagements · {rateText(engagementRate(row.views, engagements))} ·{" "}
                  {signed(row.followers_gained)} followers
                </p>
                {row.note ? <p className="break-words text-sm">{row.note}</p> : null}
                <div className="flex flex-wrap gap-1">
                  <Button variant="ghost" className="px-2 text-[14px]" aria-label={`Edit the post on ${dayLabel(row.posted_on)}`} onClick={() => setSheet(row)}>
                    Edit
                  </Button>
                  <Button variant="ghost" className="px-2 text-[14px]" aria-label={`Remove the post on ${dayLabel(row.posted_on)}`} onClick={() => remove(row)}>
                    Remove
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </Panel>

      {sheet ? <PerformanceSheet ctx={ctx} row={sheet === "new" ? null : sheet} onClose={() => setSheet(null)} /> : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-surface p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="font-display tabular mt-1 break-words text-2xl font-semibold">{value}</p>
    </div>
  );
}

/** The best topics or formats, best first. With too little data, the reason is said in plain words. */
function RankPanel({ title, ranked, note, kind }: { title: string; ranked: Group[]; note: string | null; kind: "topic" | "format" }) {
  return (
    <Panel title={title}>
      {ranked.length === 0 ? (
        <p className="text-[15px] text-muted">{note ?? `No ${kind}s logged yet.`}</p>
      ) : (
        <>
          <ol className="flex flex-col gap-2">
            {ranked.map((group, i) => (
              <li key={group.key} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span className="min-w-0 break-words text-[16px]">
                  {i + 1}. {kind === "format" ? FORMAT_LABELS[group.key as ContentFormat] ?? group.key : group.key}
                </span>
                <span className="tabular shrink-0 text-sm text-muted">
                  {rateText(group.rate)} · {plural(group.posts, "post", "posts")}
                </span>
              </li>
            ))}
          </ol>
          {note ? <p className="text-sm text-muted">{note}</p> : null}
        </>
      )}
    </Panel>
  );
}

function PerformanceSheet({ ctx, row, onClose }: { ctx: ContentContext; row: ContentPerformanceRow | null; onClose: () => void }) {
  const undo = useUndo();
  const ideas = liveOnly(ctx.data.items).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const [itemId, setItemId] = useState(row?.item_id ?? "");
  const [versionId, setVersionId] = useState(row?.version_id ?? "");
  const [format, setFormat] = useState<ContentFormat>(row?.format ?? "reel");
  const [topic, setTopic] = useState(row?.topic ?? "");
  const [postedOn, setPostedOn] = useState(row?.posted_on ?? ctx.today);
  const [views, setViews] = useState(row ? String(row.views) : "");
  const [likes, setLikes] = useState(row ? String(row.likes) : "");
  const [comments, setComments] = useState(row ? String(row.comments) : "");
  const [saves, setSaves] = useState(row ? String(row.saves) : "");
  const [followers, setFollowers] = useState(row ? String(row.followers_gained) : "");
  const [note, setNote] = useState(row?.note ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const versions = itemId ? versionsForIdea(ctx.data.versions, itemId) : [];

  /** Picking an idea copies its format and topic, which can still be changed. */
  function pickIdea(id: string) {
    setItemId(id);
    setVersionId("");
    const idea = ideas.find((i) => i.id === id);
    if (idea) {
      setFormat(idea.format);
      setTopic(idea.topic);
    }
  }

  function pickVersion(id: string) {
    setVersionId(id);
    const version = versions.find((v) => v.id === id);
    if (version) setFormat(version.format);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const nViews = parseCount(views);
    const nLikes = parseCount(likes);
    const nComments = parseCount(comments);
    const nSaves = parseCount(saves);
    const nFollowers = parseCount(followers, { allowNegative: true });
    const next: Record<string, string> = {};
    if (nViews === null) next.views = "Enter the views as a whole number. Type 0 if there are none.";
    if (nLikes === null) next.likes = "Enter the likes as a whole number. Type 0 if there are none.";
    if (nComments === null) next.comments = "Enter the comments as a whole number. Type 0 if there are none.";
    if (nSaves === null) next.saves = "Enter the saves as a whole number. Type 0 if there are none.";
    if (nFollowers === null) next.followers = "Enter the followers gained as a whole number. Use a minus sign if you lost some.";
    if (!isDateKey(postedOn)) next.postedOn = "Pick the day the post went up.";
    if (topic.trim().length > IDEA_LIMITS.topic) next.topic = `Keep the topic to ${IDEA_LIMITS.topic} characters or fewer.`;
    if (note.trim().length > 300) next.note = "Keep the note to 300 characters or fewer.";
    if (
      Object.keys(next).length > 0 ||
      nViews === null ||
      nLikes === null ||
      nComments === null ||
      nSaves === null ||
      nFollowers === null
    ) {
      setErrors(next);
      undo.feedback("Fix the highlighted fields, then save again.");
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await savePerformance(
        ctx.db,
        ctx.userId,
        {
          item_id: itemId || null,
          version_id: versionId || null,
          format,
          topic: topic.trim(),
          posted_on: postedOn,
          views: nViews,
          likes: nLikes,
          comments: nComments,
          saves: nSaves,
          followers_gained: nFollowers,
          note: note.trim(),
        },
        row?.id,
      );
      onClose();
      ctx.reload();
      undo.feedback(row ? "Post updated" : "Post logged");
    } catch (err) {
      undo.feedback(reason(err, "Could not save the post. Your numbers are still here. Try again."));
      setBusy(false);
    }
  }

  const countField = (label: string, value: string, set: (v: string) => void, key: string, hint?: string) => (
    <Field label={label} error={errors[key]} hint={errors[key] ? undefined : hint}>
      {(p) => <input {...p} inputMode="numeric" className={inputClass} value={value} onChange={(e) => set(e.target.value)} />}
    </Field>
  );

  return (
    <Sheet
      open
      onClose={onClose}
      title={row ? "Edit post" : "Log a post"}
      footer={
        <>
          <Button type="submit" form="performance-form" variant="primary" block disabled={busy}>
            {busy ? "Saving…" : "Save post"}
          </Button>
          <Button variant="ghost" block onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <form id="performance-form" noValidate className="flex flex-col gap-4" onSubmit={save}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Idea (optional)" hint="Links the numbers to the idea on the board.">
            {(p) => (
              <select {...p} className={inputClass} value={itemId} onChange={(e) => pickIdea(e.target.value)}>
                <option value="">Not linked to an idea</option>
                {ideas.map((idea) => (
                  <option key={idea.id} value={idea.id}>
                    {idea.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {versions.length > 0 ? (
            <Field label="Platform version (optional)">
              {(p) => (
                <select {...p} className={inputClass} value={versionId} onChange={(e) => pickVersion(e.target.value)}>
                  <option value="">The whole idea</option>
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {FORMAT_LABELS[v.format]}
                      {v.publish_date ? ` · ${dayLabel(v.publish_date)}` : ""}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : null}
        </div>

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
          <Field label="Posted on" error={errors.postedOn}>
            {(p) => <input {...p} type="date" className={inputClass} value={postedOn} onChange={(e) => setPostedOn(e.target.value)} />}
          </Field>
        </div>

        <Field label="Topic" error={errors.topic} hint="Used to find your best topics. Leave it blank to skip.">
          {(p) => <input {...p} className={inputClass} maxLength={IDEA_LIMITS.topic} value={topic} onChange={(e) => setTopic(e.target.value)} />}
        </Field>

        <div className="grid grid-cols-2 gap-4">
          {countField("Views", views, setViews, "views", "Type 0 if none.")}
          {countField("Followers gained", followers, setFollowers, "followers", "Type 0 if none. Can be negative.")}
          {countField("Likes", likes, setLikes, "likes", "Type 0 if none.")}
          {countField("Comments", comments, setComments, "comments", "Type 0 if none.")}
          {countField("Saves", saves, setSaves, "saves", "Type 0 if none.")}
        </div>

        <Field label="Note (optional)" error={errors.note}>
          {(p) => (
            <textarea {...p} rows={2} maxLength={300} className={`${areaClass} min-h-[44px]`} value={note} onChange={(e) => setNote(e.target.value)} />
          )}
        </Field>
      </form>
    </Sheet>
  );
}
