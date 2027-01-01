// Checks before a transfer is saved. A transfer moves money between two places you own.
// It is never income or expense.

import type { PotKind } from "../types";

export type PotRef = { kind: PotKind; id: string };

/**
 * Returns the message to show, or null when the transfer is allowed.
 * `fromHeldPaise` is the money held in the source goal or investment. Those cannot give out more than they hold.
 * Accounts are not limited: a card or an overdraft can go below zero.
 */
export function validateTransfer(input: {
  from: PotRef | null;
  to: PotRef | null;
  amountPaise: number;
  date: string;
  today: string;
  fromHeldPaise?: number;
}): string | null {
  if (!input.from) return "Choose where the money comes from.";
  if (!input.to) return "Choose where the money goes.";
  if (input.from.kind === input.to.kind && input.from.id === input.to.id) return "Choose two different places.";
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) return "Enter an amount above zero.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return "Enter a valid date.";
  if (input.date > input.today) return "That date is in the future.";
  if (input.fromHeldPaise !== undefined && input.amountPaise > input.fromHeldPaise) {
    if (input.from.kind === "goal") return "That goal does not have that much saved.";
    if (input.from.kind === "investment") return "That investment does not have that much put in.";
  }
  return null;
}
