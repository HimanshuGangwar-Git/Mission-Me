// Data access for the Money module. Every call is checked by Row Level Security in Postgres,
// so these calls can only ever read or write the signed-in user's rows.

import { RECEIPT_BUCKET, receiptPath } from "../finance/receipts";
import type { PotRef } from "../finance/transfers";
import type { MoneyData } from "../finance/view";
import type {
  AccountKind,
  AccountRow,
  BudgetRow,
  InvestmentRow,
  LoanPaymentRow,
  LoanRow,
  MoneyEntryRow,
  ObligationRow,
  SavingsGoalRow,
  TransferRow,
} from "../types";
import { DataError, newId, unwrap, type Db, type Result } from "./data";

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

/** Every money row for the user. Deleted rows are included where the rules need them. */
export async function loadMoneyData(db: Db, userId: string): Promise<MoneyData> {
  const table = (name: string) => (from: number, to: number) =>
    db
      .from(name)
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to);

  const [accounts, entries, transfers, budgets, obligations, goals, investments, loans, loanPayments] = await Promise.all([
    fetchAll<AccountRow>(table("accounts")),
    fetchAll<MoneyEntryRow>(table("money_entries")),
    fetchAll<TransferRow>(table("transfers")),
    fetchAll<BudgetRow>(table("budgets")),
    fetchAll<ObligationRow>(table("obligations")),
    fetchAll<SavingsGoalRow>(table("savings_goals")),
    fetchAll<InvestmentRow>(table("investments")),
    fetchAll<LoanRow>(table("loans")),
    fetchAll<LoanPaymentRow>(table("loan_payments")),
  ]);
  return { accounts, entries, transfers, budgets, obligations, goals, investments, loans, loanPayments };
}

// ---------- Accounts ----------

export type AccountInput = { name: string; kind: AccountKind; last4: string | null; opening_balance_paise: number };

export async function createAccount(db: Db, userId: string, input: AccountInput, id: string = newId()): Promise<void> {
  const res = await db.from("accounts").insert({ id, user_id: userId, ...input });
  unwrap(res as Result<unknown>);
}

/** Accounts are archived rather than deleted, so their balance and history stay correct. */
export async function updateAccount(db: Db, id: string, patch: Partial<AccountInput & { archived: boolean; sort_order: number }>): Promise<void> {
  const res = await db.from("accounts").update(patch).eq("id", id);
  unwrap(res as Result<unknown>);
}

// ---------- Transfers ----------

export type TransferInput = { from: PotRef; to: PotRef; amount_paise: number; transfer_date: string; note: string };

export async function createTransfer(db: Db, userId: string, input: TransferInput, id: string = newId()): Promise<void> {
  const res = await db.from("transfers").insert({
    id,
    user_id: userId,
    from_kind: input.from.kind,
    from_id: input.from.id,
    to_kind: input.to.kind,
    to_id: input.to.id,
    amount_paise: input.amount_paise,
    transfer_date: input.transfer_date,
    note: input.note,
  });
  unwrap(res as Result<unknown>);
}

export async function setTransferDeleted(db: Db, id: string, deleted: boolean): Promise<void> {
  const res = await db.from("transfers").update({ deleted_at: deleted ? new Date().toISOString() : null }).eq("id", id);
  unwrap(res as Result<unknown>);
}

// ---------- Budgets ----------

/** One budget per category. Saving again changes the amount. */
export async function saveBudget(db: Db, userId: string, category: string, amountPaise: number): Promise<void> {
  const res = await db.from("budgets").upsert({ user_id: userId, category, amount_paise: amountPaise }, { onConflict: "user_id,category" });
  unwrap(res as Result<unknown>);
}

/** Budgets are removed for real. Undo puts the same row back with restoreBudget. */
export async function deleteBudget(db: Db, id: string): Promise<void> {
  const res = await db.from("budgets").delete().eq("id", id);
  unwrap(res as Result<unknown>);
}

export async function restoreBudget(db: Db, userId: string, row: BudgetRow & { category: string }): Promise<void> {
  const res = await db.from("budgets").insert({ id: row.id, user_id: userId, category: row.category, amount_paise: row.amount_paise });
  unwrap(res as Result<unknown>);
}

// ---------- Bills, EMIs and subscriptions ----------

export type ObligationInput = Omit<ObligationRow, "id" | "created_at" | "updated_at">;

export async function createObligation(db: Db, userId: string, input: ObligationInput, id: string = newId()): Promise<void> {
  const res = await db.from("obligations").insert({ id, user_id: userId, ...input });
  unwrap(res as Result<unknown>);
}

export async function updateObligation(db: Db, id: string, patch: Partial<ObligationInput>): Promise<void> {
  const res = await db.from("obligations").update(patch).eq("id", id);
  unwrap(res as Result<unknown>);
}

// ---------- Savings goals ----------

export type GoalInput = Omit<SavingsGoalRow, "id" | "created_at" | "updated_at">;

export async function createGoal(db: Db, userId: string, input: GoalInput, id: string = newId()): Promise<void> {
  const res = await db.from("savings_goals").insert({ id, user_id: userId, ...input });
  unwrap(res as Result<unknown>);
}

export async function updateGoal(db: Db, id: string, patch: Partial<GoalInput>): Promise<void> {
  const res = await db.from("savings_goals").update(patch).eq("id", id);
  unwrap(res as Result<unknown>);
}

// ---------- Investments ----------

export type InvestmentInput = Omit<InvestmentRow, "id" | "created_at" | "updated_at">;

export async function createInvestment(db: Db, userId: string, input: InvestmentInput, id: string = newId()): Promise<void> {
  const res = await db.from("investments").insert({ id, user_id: userId, ...input });
  unwrap(res as Result<unknown>);
}

export async function updateInvestment(db: Db, id: string, patch: Partial<InvestmentInput>): Promise<void> {
  const res = await db.from("investments").update(patch).eq("id", id);
  unwrap(res as Result<unknown>);
}

// ---------- Lent and borrowed ----------

export type LoanInput = {
  direction: LoanRow["direction"];
  person: string;
  principal_paise: number;
  start_date: string;
  account_id: string;
  note: string;
};

export async function createLoan(db: Db, userId: string, input: LoanInput, id: string = newId()): Promise<void> {
  const res = await db.from("loans").insert({ id, user_id: userId, ...input });
  unwrap(res as Result<unknown>);
}

export async function setLoanDeleted(db: Db, id: string, deleted: boolean): Promise<void> {
  const res = await db.from("loans").update({ deleted_at: deleted ? new Date().toISOString() : null }).eq("id", id);
  unwrap(res as Result<unknown>);
}

export type LoanPaymentInput = { loan_id: string; account_id: string; amount_paise: number; payment_date: string; note: string };

export async function createLoanPayment(db: Db, userId: string, input: LoanPaymentInput, id: string = newId()): Promise<void> {
  const res = await db.from("loan_payments").insert({ id, user_id: userId, ...input });
  unwrap(res as Result<unknown>);
}

export async function setLoanPaymentDeleted(db: Db, id: string, deleted: boolean): Promise<void> {
  const res = await db.from("loan_payments").update({ deleted_at: deleted ? new Date().toISOString() : null }).eq("id", id);
  unwrap(res as Result<unknown>);
}

// ---------- Money rows: account and receipts ----------

/** Puts rows that have no account into one account. Used to fix entries logged before accounts existed. */
export async function assignAccount(db: Db, ids: string[], accountId: string): Promise<void> {
  if (ids.length === 0) return;
  const res = await db.from("money_entries").update({ account_id: accountId }).in("id", ids);
  unwrap(res as Result<unknown>);
}

/** Uploads a receipt photo to the private bucket and returns its path. The path is what gets stored on the row. */
export async function uploadReceipt(db: Db, userId: string, entryId: string, file: File): Promise<string> {
  const path = receiptPath(userId, entryId, file.type, newId());
  const { error } = await db.storage.from(RECEIPT_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new DataError(error.message, "server");
  return path;
}

/** A link that opens the photo for five minutes. The link itself is never stored. */
export async function receiptUrl(db: Db, path: string): Promise<string> {
  const { data, error } = await db.storage.from(RECEIPT_BUCKET).createSignedUrl(path, 300);
  if (error || !data) throw new DataError(error?.message ?? "Could not open the photo.", "server");
  return data.signedUrl;
}

export async function removeReceipt(db: Db, path: string): Promise<void> {
  const { error } = await db.storage.from(RECEIPT_BUCKET).remove([path]);
  if (error) throw new DataError(error.message, "server");
}

// ---------- Bank CSV import ----------

export type ImportedRow = {
  entry_date: string;
  kind: "expense" | "income";
  amount_paise: number;
  category: string;
  note: string;
  account_id: string;
  import_batch_id: string;
  import_fingerprint: string;
};

export async function createImportBatch(
  db: Db,
  userId: string,
  input: { account_id: string; file_name: string; row_count: number; skipped_count: number },
  id: string = newId(),
): Promise<void> {
  const res = await db.from("import_batches").insert({ id, user_id: userId, ...input, imported_count: 0 });
  unwrap(res as Result<unknown>);
}

export async function setImportBatchCounts(db: Db, id: string, importedCount: number, skippedCount: number): Promise<void> {
  const res = await db.from("import_batches").update({ imported_count: importedCount, skipped_count: skippedCount }).eq("id", id);
  unwrap(res as Result<unknown>);
}

/**
 * Saves imported rows. A row whose fingerprint already exists is ignored by the database, so
 * importing the same file twice never creates a second copy. Returns how many rows were created.
 */
export async function insertImportedRows(db: Db, userId: string, rows: ImportedRow[]): Promise<number> {
  let created = 0;
  const CHUNK = 500;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK).map((row) => ({ id: newId(), user_id: userId, ...row }));
    const res = await db
      .from("money_entries")
      .upsert(chunk, { onConflict: "user_id,import_fingerprint", ignoreDuplicates: true })
      .select("id");
    created += unwrap(res as Result<Array<{ id: string }>>).length;
  }
  return created;
}
