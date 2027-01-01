// The content board: the stages an idea moves through, and the rules for moving cards. Pure.
// Dragging a card and pressing its move button both call planMove, so they always give the same result.

import type { ContentFormat, ContentStage } from "../types";

export const STAGES = ["idea", "script", "shoot", "edit", "ready", "posted"] as const satisfies readonly ContentStage[];

export const STAGE_LABELS: Record<ContentStage, string> = {
  idea: "Idea",
  script: "Script",
  shoot: "Shoot",
  edit: "Edit",
  ready: "Ready",
  posted: "Posted",
};

export const FORMATS = ["reel", "post", "story", "short", "long_video"] as const satisfies readonly ContentFormat[];

export const FORMAT_LABELS: Record<ContentFormat, string> = {
  reel: "Reel",
  post: "Post",
  story: "Story",
  short: "Short",
  long_video: "Long video",
};

export type BoardCard = { id: string; stage: ContentStage; sort_order: number; created_at: string };

/** One card's new stage and position. */
export type CardMove = { id: string; stage: ContentStage; sort_order: number };

/** The stage before or after this one, or null at either end of the board. */
export function neighbourStage(stage: ContentStage, direction: -1 | 1): ContentStage | null {
  const next = STAGES.indexOf(stage) + direction;
  if (next < 0 || next >= STAGES.length) return null;
  return STAGES[next] ?? null;
}

function byBoardOrder(a: BoardCard, b: BoardCard): number {
  return a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
}

/** The cards in each stage, in board order. Ties are broken by creation time, then id, so the order never jumps. */
export function columns<T extends BoardCard>(cards: readonly T[]): Record<ContentStage, T[]> {
  const out: Record<ContentStage, T[]> = { idea: [], script: [], shoot: [], edit: [], ready: [], posted: [] };
  for (const card of cards) out[card.stage].push(card);
  for (const stage of STAGES) out[stage].sort(byBoardOrder);
  return out;
}

/**
 * Plans one move: a card goes to a stage, at an index (0 is the top of the column).
 * Returns only the cards whose stage or position changed. Every column it touches is renumbered from 0.
 */
export function planMove<T extends BoardCard>(cards: readonly T[], id: string, toStage: ContentStage, toIndex: number): CardMove[] {
  const moving = cards.find((card) => card.id === id);
  if (!moving) return [];
  const cols = columns(cards);
  const fromStage = moving.stage;
  const source = cols[fromStage].filter((card) => card.id !== id);
  const target = fromStage === toStage ? source : [...cols[toStage]];
  const at = Math.max(0, Math.min(Math.trunc(toIndex), target.length));
  target.splice(at, 0, moving);

  const moves: CardMove[] = [];
  const renumber = (list: readonly T[], stage: ContentStage) => {
    list.forEach((card, index) => {
      if (card.stage !== stage || card.sort_order !== index) moves.push({ id: card.id, stage, sort_order: index });
    });
  };
  if (fromStage !== toStage) renumber(source, fromStage);
  renumber(target, toStage);
  return moves;
}

/**
 * Where a dragged card lands in a column: the number of cards whose middle is above the pointer.
 * `midpoints` are the vertical middles of the other cards in the column, from top to bottom.
 */
export function dropIndexFor(midpoints: readonly number[], pointerY: number): number {
  let index = 0;
  for (const middle of midpoints) if (pointerY > middle) index += 1;
  return index;
}

/** The cards with these moves applied. Used to update the screen at once, before the save finishes. */
export function applyMoves<T extends BoardCard>(cards: readonly T[], moves: readonly CardMove[]): T[] {
  const byId = new Map(moves.map((move) => [move.id, move]));
  return cards.map((card) => {
    const move = byId.get(card.id);
    return move ? { ...card, stage: move.stage, sort_order: move.sort_order } : card;
  });
}

/** The moves that put every changed card back where it was before. Used by Undo. */
export function reverseMoves<T extends BoardCard>(before: readonly T[], moves: readonly CardMove[]): CardMove[] {
  const byId = new Map(before.map((card) => [card.id, card]));
  const out: CardMove[] = [];
  for (const move of moves) {
    const old = byId.get(move.id);
    if (old) out.push({ id: old.id, stage: old.stage, sort_order: old.sort_order });
  }
  return out;
}
