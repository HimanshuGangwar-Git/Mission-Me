import type { BudgetState } from "@/lib/finance/planning";

/**
 * The words for a budget's state, used on the Overview and on the Budgets screen. Always text, so a warning
 * never depends on colour alone. "Over budget" is only said when spending is above the limit.
 */
export function budgetWords(
  figures: { state: BudgetState; percent: number; leftPaise: number },
  fmt: (paise: number) => string,
): string {
  if (figures.state === "warn100") {
    // Exactly at the limit is not over it, so say so rather than "Over budget by ₹0".
    return figures.leftPaise < 0
      ? `Over budget by ${fmt(-figures.leftPaise)}`
      : `${figures.percent}% used. You have reached the limit.`;
  }
  if (figures.state === "warn80") return `${figures.percent}% used. You are close to the limit.`;
  return `${figures.percent}% used`;
}
