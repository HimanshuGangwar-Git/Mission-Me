// The "Sky": the sky's mood follows the real time of day, and each completed
// mission lights a star at a position generated from the date and the day's results.

import { seededRandom, hashString } from "./rng";
import type { Star } from "./types";

export type SkyPhase = "dawn" | "day" | "dusk" | "night";

/** Phase from minutes after midnight in the user's timezone. */
export function skyPhase(minutes: number): SkyPhase {
  if (minutes >= 5 * 60 && minutes < 8 * 60) return "dawn";
  if (minutes >= 8 * 60 && minutes < 17 * 60) return "day";
  if (minutes >= 17 * 60 && minutes < 19 * 60 + 30) return "dusk";
  return "night";
}

/** Star positions in a 0..1 box, generated from a seed. Same seed, same stars. */
export function starField(seed: string, count: number): Star[] {
  const rand = seededRandom(hashString(seed));
  const stars: Star[] = [];
  for (let i = 0; i < count; i++) {
    stars.push({
      x: 0.08 + rand() * 0.84,
      y: 0.1 + rand() * 0.6,
      size: 1.5 + rand() * 2.5,
    });
  }
  return stars;
}

/**
 * The constellation saved at the debrief. Stars are placed from the date and the
 * day's results, then sorted left to right so lines join neighbours.
 */
export function buildConstellation(dateKey: string, completedMissions: number, doneHabits: number, doneTasks: number): Star[] {
  const count = Math.min(12, Math.max(1, completedMissions + Math.ceil(doneHabits / 2) + Math.ceil(doneTasks / 3)));
  const seed = `${dateKey}|${completedMissions}|${doneHabits}|${doneTasks}`;
  return starField(seed, count).sort((a, b) => a.x - b.x);
}
