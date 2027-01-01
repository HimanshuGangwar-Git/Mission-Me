import { describe, expect, it } from "vitest";
import { applyMoves, columns, neighbourStage, planMove, reverseMoves, STAGES, type BoardCard } from "@/lib/content/board";
import type { ContentStage } from "@/lib/types";

const card = (id: string, stage: ContentStage, sort_order: number, created_at = "2027-01-01T00:00:00Z"): BoardCard => ({
  id,
  stage,
  sort_order,
  created_at,
});

/** The board as the user sees it: each stage, with its card ids top to bottom. */
function shape(cards: readonly BoardCard[]) {
  const cols = columns(cards);
  return Object.fromEntries(STAGES.map((stage) => [stage, cols[stage].map((c) => c.id)]));
}

/** Every column is numbered 0, 1, 2 ... with no gaps and no repeats. */
function expectContiguous(cards: readonly BoardCard[]) {
  const cols = columns(cards);
  for (const stage of STAGES) {
    cols[stage].forEach((c, index) => expect(c.sort_order, `${stage} position ${index}`).toBe(index));
  }
}

describe("board stages", () => {
  it("moves one stage forward or back, and stops at the ends", () => {
    expect(neighbourStage("idea", 1)).toBe("script");
    expect(neighbourStage("shoot", -1)).toBe("script");
    expect(neighbourStage("idea", -1)).toBeNull();
    expect(neighbourStage("posted", 1)).toBeNull();
    expect(neighbourStage("posted", -1)).toBe("ready");
  });

  it("keeps the stages in the order from the spec", () => {
    expect([...STAGES]).toEqual(["idea", "script", "shoot", "edit", "ready", "posted"]);
  });

  it("orders each column by position, then by creation time, then by id", () => {
    const cards = [
      card("b", "idea", 1),
      card("a", "idea", 1, "2026-12-31T00:00:00Z"),
      card("c", "idea", 0),
      card("d", "script", 0),
    ];
    expect(shape(cards)).toMatchObject({ idea: ["c", "a", "b"], script: ["d"] });
  });
});

describe("moving a card by button", () => {
  it("moves a card to the next stage, at the end of that column", () => {
    const cards = [card("a", "idea", 0), card("b", "idea", 1), card("c", "script", 0)];
    const moves = planMove(cards, "a", "script", columns(cards).script.length);
    expect(shape(applyMoves(cards, moves))).toEqual({
      idea: ["b"],
      script: ["c", "a"],
      shoot: [],
      edit: [],
      ready: [],
      posted: [],
    });
    expectContiguous(applyMoves(cards, moves));
  });

  it("only returns the cards that changed", () => {
    const cards = [card("a", "idea", 0), card("b", "idea", 1), card("c", "script", 0)];
    const moves = planMove(cards, "a", "script", 1);
    expect(moves.map((m) => m.id).sort()).toEqual(["a", "b"]);
  });

  it("does nothing when the card is already in that place", () => {
    const cards = [card("a", "idea", 0), card("b", "idea", 1)];
    expect(planMove(cards, "a", "idea", 0)).toEqual([]);
  });

  it("does nothing for a card that does not exist", () => {
    expect(planMove([card("a", "idea", 0)], "zzz", "script", 0)).toEqual([]);
  });
});

describe("moving a card by drag", () => {
  it("drops a card above another card in the same column", () => {
    const cards = [card("a", "idea", 0), card("b", "idea", 1), card("c", "idea", 2)];
    // Dropped on the top card: it goes to index 0.
    expect(shape(applyMoves(cards, planMove(cards, "c", "idea", 0))).idea).toEqual(["c", "a", "b"]);
  });

  it("drops a card into the middle of another column", () => {
    const cards = [card("a", "idea", 0), card("x", "script", 0), card("y", "script", 1)];
    expect(shape(applyMoves(cards, planMove(cards, "a", "script", 1))).script).toEqual(["x", "a", "y"]);
  });

  it("drops a card on an empty column", () => {
    const cards = [card("a", "idea", 0)];
    expect(shape(applyMoves(cards, planMove(cards, "a", "posted", 0))).posted).toEqual(["a"]);
  });

  it("clamps a drop index that is past the end of the column", () => {
    const cards = [card("a", "idea", 0), card("x", "script", 0)];
    expect(shape(applyMoves(cards, planMove(cards, "a", "script", 99))).script).toEqual(["x", "a"]);
  });

  it("clamps a negative drop index to the top", () => {
    const cards = [card("a", "idea", 0), card("x", "script", 0)];
    expect(shape(applyMoves(cards, planMove(cards, "a", "script", -4))).script).toEqual(["a", "x"]);
  });
});

describe("drag and button agree, and undo", () => {
  it("a button move is the same as a drag to the end of the column", () => {
    const cards = [card("a", "idea", 0), card("b", "idea", 1), card("x", "script", 0), card("y", "script", 1)];
    const byButton = planMove(cards, "b", "script", columns(cards).script.length);
    const byDrag = planMove(cards, "b", "script", 2);
    expect(byDrag).toEqual(byButton);
  });

  it("reversing a move puts every card back where it was", () => {
    const cards = [card("a", "idea", 0), card("b", "idea", 1), card("x", "script", 0)];
    const moves = planMove(cards, "a", "script", 0);
    const moved = applyMoves(cards, moves);
    const restored = applyMoves(moved, reverseMoves(cards, moves));
    expect(shape(restored)).toEqual(shape(cards));
    expect(restored.map((c) => [c.id, c.stage, c.sort_order])).toEqual(cards.map((c) => [c.id, c.stage, c.sort_order]));
  });
});

describe("columns stay tidy through many moves", () => {
  it("keeps every card in exactly one column, numbered from 0, after 300 drags and button moves", () => {
    // A fixed pseudo-random sequence, so a failure can be repeated exactly.
    let seed = 20270101;
    const next = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };

    // Each card starts at its real position in its column, so the starting board is tidy too.
    let cards: BoardCard[] = Array.from({ length: 12 }, (_, i) =>
      card(`card-${i}`, STAGES[i % STAGES.length] ?? "idea", Math.floor(i / STAGES.length), `2027-01-0${(i % 9) + 1}T00:00:00Z`),
    );
    expectContiguous(cards);

    for (let step = 0; step < 300; step += 1) {
      const id = `card-${next(12)}`;
      const toStage = STAGES[next(STAGES.length)] ?? "idea";
      const toIndex = next(6);
      cards = applyMoves(cards, planMove(cards, id, toStage, toIndex));
      expect(cards.map((c) => c.id).sort()).toEqual(Array.from({ length: 12 }, (_, i) => `card-${i}`).sort());
      expectContiguous(cards);
    }
  });
});
