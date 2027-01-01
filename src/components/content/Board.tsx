"use client";

import Link from "next/link";
import { useMemo, useState, type DragEvent, type ReactNode } from "react";
import { Button, EmptyBlock, Field, inputClass, Sheet, useUndo } from "@/components/ui";
import {
  applyMoves,
  columns,
  dropIndexFor,
  FORMATS,
  FORMAT_LABELS,
  neighbourStage,
  planMove,
  reverseMoves,
  STAGE_LABELS,
  STAGES,
  type CardMove,
} from "@/lib/content/board";
import { emptyIdeaDraft, IDEA_LIMITS, parseIdeaDraft, type IdeaDraft } from "@/lib/content/ideas";
import { buildSocialDeskPayload, downloadExportTarget } from "@/lib/content/socialDesk";
import { stepProgress, stepsForIdea, versionsForIdea, liveOnly } from "@/lib/content/view";
import { createIdea, saveMoves } from "@/lib/db/content";
import type { ContentItemRow, ContentStage } from "@/lib/types";
import type { ContentContext } from "./ContentScreen";
import { dayLabel, reason } from "./shared";

type Hover = { stage: ContentStage; index: number };

/**
 * The content board. Cards move by dragging (on a computer) or by their arrow buttons (everywhere).
 * Both use planMove, so they always put a card in the same place.
 */
export function Board({ ctx }: { ctx: ContentContext }) {
  const undo = useUndo();
  const cards = useMemo(() => liveOnly(ctx.data.items), [ctx.data.items]);
  const cols = useMemo(() => columns(cards), [cards]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const nextSortOrder = Math.max(-1, ...cols.idea.map((card) => card.sort_order)) + 1;

  /** Shows the new positions at once, then saves. If the save fails, the cards go back and the user is told why. */
  async function place(moves: CardMove[], message: string) {
    if (moves.length === 0) return;
    const before = cards;
    ctx.update((data) => ({ ...data, items: applyMoves(data.items, moves) }));
    try {
      await saveMoves(ctx.db, moves);
      undo.notify(message, async () => {
        const back = reverseMoves(before, moves);
        ctx.update((data) => ({ ...data, items: applyMoves(data.items, back) }));
        try {
          await saveMoves(ctx.db, back);
        } catch (e) {
          ctx.reload();
          undo.feedback(reason(e, "Could not undo the move. The board has been reloaded."));
        }
      });
    } catch (e) {
      ctx.update((data) => ({ ...data, items: applyMoves(data.items, reverseMoves(before, moves)) }));
      undo.feedback(reason(e, "Could not move the idea. Try again."));
    }
  }

  function moveTo(item: ContentItemRow, stage: ContentStage, index: number) {
    const moves = planMove(cards, item.id, stage, index);
    void place(moves, `Moved "${item.name}" to ${STAGE_LABELS[stage]}`);
  }

  /** Where a card dropped at this pointer height lands in this column. The dragged card is not counted. */
  function indexAt(pointerY: number, column: HTMLElement): number {
    const middles = Array.from(column.querySelectorAll<HTMLElement>("[data-card-id]"))
      .filter((el) => el.dataset.cardId !== dragId)
      .map((el) => {
        const box = el.getBoundingClientRect();
        return box.top + box.height / 2;
      });
    return dropIndexFor(middles, pointerY);
  }

  function onDragStart(e: DragEvent<HTMLLIElement>, id: string) {
    e.dataTransfer.effectAllowed = "move";
    // Firefox only starts a drag when some data is set.
    e.dataTransfer.setData("text/plain", id);
    setDragId(id);
  }

  function onDragEnd() {
    setDragId(null);
    setHover(null);
  }

  function onColumnDragOver(e: DragEvent<HTMLUListElement>, stage: ContentStage) {
    if (!dragId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const index = indexAt(e.clientY, e.currentTarget);
    setHover((prev) => (prev && prev.stage === stage && prev.index === index ? prev : { stage, index }));
  }

  function onColumnDragLeave(e: DragEvent<HTMLUListElement>) {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHover(null);
  }

  function onColumnDrop(e: DragEvent<HTMLUListElement>, stage: ContentStage) {
    if (!dragId) return;
    e.preventDefault();
    const item = cards.find((card) => card.id === dragId);
    const index = indexAt(e.clientY, e.currentTarget);
    setDragId(null);
    setHover(null);
    if (item) moveTo(item, stage, index);
  }

  async function exportPlan() {
    const result = await downloadExportTarget.send(buildSocialDeskPayload(ctx.data.items, ctx.data.versions, new Date().toISOString()));
    undo.feedback(result.message);
  }

  if (cards.length === 0) {
    return (
      <>
        <EmptyBlock
          title="No ideas on the board yet"
          text="Add your first idea. It starts in Idea, and you move it along as it gets made."
          action={
            <Button variant="primary" onClick={() => setNewOpen(true)}>
              New idea
            </Button>
          }
        />
        {newOpen ? <NewIdeaSheet ctx={ctx} sortOrder={nextSortOrder} onClose={() => setNewOpen(false)} /> : null}
      </>
    );
  }

  function renderColumn(stage: ContentStage): ReactNode {
    const list = cols[stage];
    const marker = <li key="drop-marker" aria-hidden className="h-1 shrink-0 rounded-full bg-marigold" />;
    // Where the drop line goes, counted among the cards that are not being dragged. -1 when nothing is hovered here.
    const markAt = hover && hover.stage === stage && dragId !== null ? hover.index : -1;
    const out: ReactNode[] = [];
    let seen = 0;
    let markerPlaced = false;
    for (const card of list) {
      if (markAt >= 0 && !markerPlaced && card.id !== dragId && seen === markAt) {
        out.push(marker);
        markerPlaced = true;
      }
      if (card.id !== dragId) seen += 1;
      out.push(
        <IdeaCard
          key={card.id}
          item={card}
          stepsDone={stepProgress(stepsForIdea(ctx.data.steps, card.id), card, ctx.data.tasks)}
          versionCount={versionsForIdea(ctx.data.versions, card.id).length}
          prev={neighbourStage(stage, -1)}
          next={neighbourStage(stage, 1)}
          dragging={card.id === dragId}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onMove={(target) => moveTo(card, target, cols[target].length)}
        />,
      );
    }
    if (markAt >= 0 && !markerPlaced) out.push(marker);
    if (out.length === 0) {
      out.push(
        <li key="empty" className="px-2 py-6 text-center text-sm text-muted">
          Nothing here yet
        </li>,
      );
    }
    return out;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15px] text-muted">Drag a card to another stage, or use its arrow buttons.<span className="xl:hidden"> Scroll sideways to see every stage.</span></p>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={exportPlan}>
            Download for Social Desk
          </Button>
          <Button variant="primary" onClick={() => setNewOpen(true)}>
            New idea
          </Button>
        </div>
      </div>

      <div className="flex snap-x gap-3 overflow-x-auto pb-3 xl:grid xl:grid-cols-6 xl:overflow-visible">
        {STAGES.map((stage) => (
          <section key={stage} aria-labelledby={`stage-${stage}`} className="flex w-56 shrink-0 snap-start flex-col gap-2 xl:w-auto xl:min-w-0">
            <div className="flex items-center justify-between gap-2 px-1">
              <h2 id={`stage-${stage}`} className="font-display text-lg font-semibold">
                {STAGE_LABELS[stage]}
              </h2>
              <span className="tabular text-sm text-muted">{cols[stage].length}</span>
            </div>
            <ul
              onDragOver={(e) => onColumnDragOver(e, stage)}
              onDragLeave={onColumnDragLeave}
              onDrop={(e) => onColumnDrop(e, stage)}
              className={`flex min-h-[10rem] flex-col gap-2 rounded-2xl p-2 transition-colors ${
                hover?.stage === stage && dragId ? "bg-marigold/10 ring-1 ring-marigold/50" : "bg-surface-2/60"
              }`}
            >
              {renderColumn(stage)}
            </ul>
          </section>
        ))}
      </div>

      {newOpen ? <NewIdeaSheet ctx={ctx} sortOrder={nextSortOrder} onClose={() => setNewOpen(false)} /> : null}
    </div>
  );
}

function IdeaCard({
  item,
  stepsDone,
  versionCount,
  prev,
  next,
  dragging,
  onDragStart,
  onDragEnd,
  onMove,
}: {
  item: ContentItemRow;
  stepsDone: { done: number; total: number };
  versionCount: number;
  prev: ContentStage | null;
  next: ContentStage | null;
  dragging: boolean;
  onDragStart: (e: DragEvent<HTMLLIElement>, id: string) => void;
  onDragEnd: () => void;
  onMove: (stage: ContentStage) => void;
}) {
  return (
    <li
      data-card-id={item.id}
      draggable
      onDragStart={(e) => onDragStart(e, item.id)}
      onDragEnd={onDragEnd}
      className={`flex shrink-0 cursor-grab flex-col gap-2 rounded-2xl bg-surface p-3 shadow-sm active:cursor-grabbing ${dragging ? "opacity-40" : ""}`}
    >
      <Link href={`/life/content/${item.id}`} draggable={false} className="break-words font-medium underline-offset-2 hover:underline">
        {item.name}
      </Link>
      <p className="flex flex-wrap gap-x-1.5 text-sm text-muted">
        <span>{FORMAT_LABELS[item.format]}</span>
        <span aria-hidden>·</span>
        <span>{item.publish_date ? dayLabel(item.publish_date) : "No date yet"}</span>
        {stepsDone.total > 0 ? (
          <>
            <span aria-hidden>·</span>
            <span>
              {stepsDone.done} of {stepsDone.total} steps
            </span>
          </>
        ) : null}
        {versionCount > 0 ? (
          <>
            <span aria-hidden>·</span>
            <span>
              {versionCount} {versionCount === 1 ? "version" : "versions"}
            </span>
          </>
        ) : null}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-1">
        {prev ? (
          <Button variant="ghost" className="whitespace-nowrap px-2 text-[14px]" aria-label={`Move ${item.name} back to ${STAGE_LABELS[prev]}`} onClick={() => onMove(prev)}>
            ← {STAGE_LABELS[prev]}
          </Button>
        ) : (
          <span />
        )}
        {next ? (
          <Button variant="ghost" className="whitespace-nowrap px-2 text-[14px]" aria-label={`Move ${item.name} on to ${STAGE_LABELS[next]}`} onClick={() => onMove(next)}>
            {STAGE_LABELS[next]} →
          </Button>
        ) : null}
      </div>
    </li>
  );
}

function NewIdeaSheet({ ctx, sortOrder, onClose }: { ctx: ContentContext; sortOrder: number; onClose: () => void }) {
  const undo = useUndo();
  const [draft, setDraft] = useState<IdeaDraft>(() => emptyIdeaDraft());
  const [errors, setErrors] = useState<Partial<Record<keyof IdeaDraft, string>>>({});
  const [busy, setBusy] = useState(false);

  function set<K extends keyof IdeaDraft>(key: K, value: IdeaDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    const parsed = parseIdeaDraft(draft);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await createIdea(ctx.db, ctx.userId, {
        name: parsed.value.name,
        format: parsed.value.format,
        stage: "idea",
        topic: parsed.value.topic,
        publish_date: parsed.value.publish_date,
        sort_order: sortOrder,
      });
      onClose();
      ctx.reload();
      undo.feedback(`Added "${parsed.value.name}" to Idea`);
    } catch (e) {
      undo.feedback(reason(e, "Could not add the idea. Try again."));
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="New idea"
      footer={
        <>
          <Button type="submit" form="new-idea-form" variant="primary" block disabled={busy}>
            {busy ? "Adding…" : "Add idea"}
          </Button>
          <Button variant="ghost" block onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <form
        id="new-idea-form"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Name" error={errors.name} hint="What the idea is about, in a few words.">
          {(p) => (
            <input {...p} className={inputClass} maxLength={IDEA_LIMITS.name} value={draft.name} onChange={(e) => set("name", e.target.value)} />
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
        <Field label="Topic" error={errors.topic} hint="Optional. Used to find your best topics later.">
          {(p) => (
            <input {...p} className={inputClass} maxLength={IDEA_LIMITS.topic} value={draft.topic} onChange={(e) => set("topic", e.target.value)} />
          )}
        </Field>
        <Field label="Publish date" error={errors.publish_date} hint="Optional. Production steps are counted back from this date.">
          {(p) => (
            <input {...p} type="date" className={inputClass} value={draft.publish_date} onChange={(e) => set("publish_date", e.target.value)} />
          )}
        </Field>
      </form>
    </Sheet>
  );
}
