// Duplicate detection and the import plan for bank CSV rows. Pure.
//
// Each row gets a fingerprint from its account, date, direction, amount, description and running balance
// (when the statement has one). If two rows are identical on the same day, the second gets a counter (#2),
// so a real repeat purchase still imports. Importing the same file again produces the same fingerprints,
// so nothing is created twice. The fingerprint is stored in the database under a unique constraint as well.

import type { CsvRow } from "./csv";

/** Upper case, single spaces, no edges. "UPI/ Swiggy  " and "upi/swiggy" are the same description. */
export function normalizeDescription(text: string): string {
  return text.toUpperCase().replace(/\s+/g, " ").trim();
}

/** A deterministic 64-bit-style hash in hex, built from two 32-bit FNV-1a passes. Not for security. */
export function hashKey(key: string): string {
  return fnv1a(key, 0x811c9dc5).toString(16).padStart(8, "0") + fnv1a(key, 0x9e3779b9).toString(16).padStart(8, "0");
}

function fnv1a(text: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export type FingerprintedRow = { row: CsvRow; fingerprint: string };

/** Fingerprints for every row that can be read. Skipped rows still count, so the fingerprints never depend on your choices. */
export function fingerprintRows(rows: CsvRow[], accountId: string): FingerprintedRow[] {
  const counts = new Map<string, number>();
  const out: FingerprintedRow[] = [];
  for (const row of rows) {
    if (row.error !== null || row.date === null || row.direction === null) continue;
    const base = [accountId, row.date, row.direction, row.amountPaise, normalizeDescription(row.description), row.balancePaise ?? ""].join("|");
    const occurrence = (counts.get(base) ?? 0) + 1;
    counts.set(base, occurrence);
    out.push({ row, fingerprint: `v1:${hashKey(`${base}#${occurrence}`)}` });
  }
  return out;
}

export type PlannedRow = {
  line: number;
  date: string;
  description: string;
  kind: "expense" | "income";
  amountPaise: number;
  category: string;
  fingerprint: string;
};

export type ImportPlan = {
  /** New rows to insert. */
  rows: PlannedRow[];
  /** Rows that were already imported before, so they are not created again. */
  duplicates: number;
  /** Rows you chose to skip, transfer-like rows, and rows with zero amount. */
  skipped: number;
  /** Rows that could not be read. They are listed with their error. */
  errors: CsvRow[];
  /** Lines read, not counting the header. */
  total: number;
};

/** Transfer-like rows start as skipped. Everything else starts as imported. */
export function defaultDecision(row: CsvRow): "import" | "skip" {
  return row.transferLike ? "skip" : "import";
}

export function planImport(input: {
  rows: CsvRow[];
  accountId: string;
  /** Fingerprints already stored for this user. */
  existing: ReadonlySet<string>;
  /** Your choice for a line. A line without a choice uses the default. */
  decisions?: ReadonlyMap<number, "import" | "skip">;
  /** The category to suggest for a description. */
  categoryFor: (description: string) => string;
}): ImportPlan {
  const byLine = new Map<number, string>();
  for (const f of fingerprintRows(input.rows, input.accountId)) byLine.set(f.row.line, f.fingerprint);

  const plan: ImportPlan = { rows: [], duplicates: 0, skipped: 0, errors: [], total: input.rows.length };
  for (const row of input.rows) {
    if (row.error !== null || row.date === null || row.direction === null) {
      plan.errors.push(row);
      continue;
    }
    const decision = input.decisions?.get(row.line) ?? defaultDecision(row);
    if (decision === "skip" || row.amountPaise === 0) {
      plan.skipped += 1;
      continue;
    }
    const fingerprint = byLine.get(row.line);
    if (fingerprint === undefined) throw new Error("A readable row has no fingerprint");
    if (input.existing.has(fingerprint)) {
      plan.duplicates += 1;
      continue;
    }
    const kind = row.direction === "out" ? "expense" : "income";
    plan.rows.push({
      line: row.line,
      date: row.date,
      description: row.description,
      kind,
      amountPaise: row.amountPaise,
      category: kind === "income" ? "Income" : input.categoryFor(row.description),
      fingerprint,
    });
  }
  return plan;
}
