import { describe, expect, it } from "vitest";
import { awakeMinutes, planLoad, type PlanTask } from "@/lib/planLoad";

const at = (h: number, m = 0) => h * 60 + m;

const task = (id: string, estimatedMinutes: number | null, isMission = false): PlanTask => ({
  id,
  estimatedMinutes,
  isMission,
});

describe("awake time", () => {
  it("is the time from wake-up to sleep", () => {
    expect(awakeMinutes(at(7), at(23))).toBe(960);
  });

  it("crosses midnight when sleep is earlier than wake-up", () => {
    expect(awakeMinutes(at(22), at(6))).toBe(480);
  });
});

describe("overload warning", () => {
  it("does not warn when the plan fits the awake time", () => {
    const load = planLoad(at(7), at(23), [task("a", 120), task("b", 60)]);
    expect(load.capacityMinutes).toBe(960);
    expect(load.plannedMinutes).toBe(180);
    expect(load.overMinutes).toBe(0);
    expect(load.suggestMove).toEqual([]);
  });

  it("warns by how much the plan is over", () => {
    const load = planLoad(at(7), at(9), [task("a", 90), task("b", 60)]);
    // 120 awake minutes, 150 planned
    expect(load.overMinutes).toBe(30);
  });

  it("suggests the biggest ordinary tasks to move first, and keeps missions", () => {
    const tasks = [task("mission", 200, true), task("small", 30), task("big", 90), task("medium", 60)];
    const load = planLoad(at(7), at(9), tasks); // 120 awake, 380 planned, 260 over
    expect(load.suggestMove).toEqual(["big", "medium", "small", "mission"]);
  });

  it("suggests the fewest moves that bring the plan within the day", () => {
    const tasks = [task("a", 100), task("b", 50), task("c", 20)];
    const load = planLoad(at(7), at(9), tasks); // 120 awake, 170 planned, 50 over
    expect(load.suggestMove).toEqual(["a"]);
  });

  it("counts tasks without an estimate as zero and says how many there are", () => {
    const load = planLoad(at(7), at(9), [task("a", null), task("b", 60)]);
    expect(load.plannedMinutes).toBe(60);
    expect(load.unestimated).toBe(1);
    expect(load.overMinutes).toBe(0);
  });
});
