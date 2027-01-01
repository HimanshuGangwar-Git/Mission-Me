"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { AccountSheet } from "@/components/money/AccountSheet";
import { MoneyScreen, type MoneyContext } from "@/components/money/MoneyScreen";
import { TransferSheet } from "@/components/money/TransferSheet";
import { Button, EmptyBlock, useUndo } from "@/components/ui";
import { setTransferDeleted, updateAccount } from "@/lib/db/money";
import { ACCOUNT_KIND_LABEL } from "@/lib/finance/labels";
import type { MoneyData } from "@/lib/finance/view";
import { formatDate } from "@/lib/time";
import type { AccountRow, PotKind, TransferRow } from "@/lib/types";

const RECENT_LIMIT = 25;

function reason(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

/** A readable name for a place money can sit: the account, the goal or the investment. */
function potLabel(data: MoneyData, kind: PotKind, id: string): string {
  if (kind === "account") {
    const account = data.accounts.find((a) => a.id === id);
    if (!account) return "Unknown account";
    return account.last4 ? `${account.name} ••${account.last4}` : account.name;
  }
  if (kind === "goal") return `Goal: ${data.goals.find((g) => g.id === id)?.name ?? "unknown"}`;
  return `Investment: ${data.investments.find((i) => i.id === id)?.name ?? "unknown"}`;
}

function newestTransferFirst(a: TransferRow, b: TransferRow): number {
  if (a.transfer_date !== b.transfer_date) return a.transfer_date < b.transfer_date ? 1 : -1;
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? 1 : -1;
  return 0;
}

function AccountsBody({ ctx }: { ctx: MoneyContext }) {
  const app = useApp();
  const undo = useUndo();
  const [editing, setEditing] = useState<AccountRow | "new" | null>(null);
  const [moving, setMoving] = useState(false);

  const active = ctx.data.accounts.filter((a) => !a.archived);
  const archived = ctx.data.accounts.filter((a) => a.archived);
  const liveTransfers = ctx.data.transfers.filter((t) => t.deleted_at === null).sort(newestTransferFirst);
  const recent = liveTransfers.slice(0, RECENT_LIMIT);

  async function setArchived(a: AccountRow, archive: boolean) {
    try {
      await updateAccount(ctx.db, a.id, { archived: archive });
      app.bumpData();
      undo.notify(archive ? `${a.name} archived` : `${a.name} restored`, async () => {
        try {
          await updateAccount(ctx.db, a.id, { archived: !archive });
          app.bumpData();
        } catch (e) {
          undo.feedback(reason(e, "Could not undo. Try again."));
        }
      });
    } catch (e) {
      undo.feedback(reason(e, "Could not change the account. Try again."));
    }
  }

  async function removeTransfer(t: TransferRow) {
    try {
      await setTransferDeleted(ctx.db, t.id, true);
      app.bumpData();
      undo.notify("Transfer deleted", async () => {
        try {
          await setTransferDeleted(ctx.db, t.id, false);
          app.bumpData();
        } catch (e) {
          undo.feedback(reason(e, "Could not restore the transfer."));
        }
      });
    } catch (e) {
      undo.feedback(reason(e, "Could not delete the transfer. Try again."));
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="accounts-h" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="accounts-h" className="font-display text-xl font-semibold">
            Your accounts
          </h2>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setMoving(true)}>Move money</Button>
            <Button variant="primary" onClick={() => setEditing("new")}>
              Add account
            </Button>
          </div>
        </div>
        <p className="text-sm text-muted">
          Archiving keeps an account&apos;s history and balance. You can restore it at any time.
        </p>

        {active.length === 0 ? (
          <EmptyBlock
            title="Add your first account"
            text="Accounts hold your cash, bank balances, cards and wallets. Each income and expense can then be placed in one."
            action={
              <Button variant="primary" onClick={() => setEditing("new")}>
                Add account
              </Button>
            }
          />
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {active.map((a) => {
              const balance = ctx.view.ledger.accountBalance.get(a.id) ?? 0;
              return (
                <li key={a.id} className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[16px] font-semibold">
                        {a.name}
                        {a.last4 ? <span className="tabular font-normal text-muted"> ••{a.last4}</span> : null}
                      </p>
                      <p className="text-sm text-muted">{ACCOUNT_KIND_LABEL[a.kind]}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-display tabular text-xl font-semibold">{ctx.fmt(balance)}</p>
                      {balance < 0 ? (
                        <p className="text-sm font-semibold text-danger">{a.kind === "credit_card" ? "Owed" : "Below zero"}</p>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" aria-label={`Edit ${a.name}`} onClick={() => setEditing(a)}>
                      Edit
                    </Button>
                    <Button variant="ghost" aria-label={`Archive ${a.name}`} onClick={() => setArchived(a, true)}>
                      Archive
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {archived.length > 0 ? (
          <div className="flex flex-col gap-3">
            <h3 className="font-display text-lg font-semibold">Archived accounts</h3>
            <ul className="flex flex-col gap-2">
              {archived.map((a) => {
                const balance = ctx.view.ledger.accountBalance.get(a.id) ?? 0;
                return (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface p-4">
                    <div className="min-w-0">
                      <p className="truncate text-[16px]">
                        {a.name}
                        {a.last4 ? <span className="tabular text-muted"> ••{a.last4}</span> : null}
                      </p>
                      <p className="tabular text-sm text-muted">
                        {ACCOUNT_KIND_LABEL[a.kind]} · balance {ctx.fmt(balance)}
                      </p>
                    </div>
                    <Button variant="secondary" aria-label={`Restore ${a.name}`} onClick={() => setArchived(a, false)}>
                      Restore
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </section>

      <section aria-labelledby="transfers-h" className="flex flex-col gap-3">
        <h2 id="transfers-h" className="font-display text-xl font-semibold">
          Recent transfers
        </h2>
        <p className="text-sm text-muted">Money moved between your own places. A transfer is never income or expense.</p>
        {recent.length === 0 ? (
          <EmptyBlock
            title="No transfers yet"
            text="Move money into a savings goal, an investment, or another account."
            action={<Button onClick={() => setMoving(true)}>Move money</Button>}
          />
        ) : (
          <>
            <ul className="flex flex-col gap-2">
              {recent.map((t) => {
                const from = potLabel(ctx.data, t.from_kind, t.from_id);
                const to = potLabel(ctx.data, t.to_kind, t.to_id);
                return (
                  <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-surface px-4 py-3">
                    <div className="min-w-[10rem] flex-1">
                      <p className="break-words text-[16px]">
                        {from} to {to}
                      </p>
                      <p className="break-words text-sm text-muted">
                        {formatDate(t.transfer_date)}
                        {t.note ? ` · ${t.note}` : ""}
                      </p>
                    </div>
                    <span className="tabular shrink-0 font-semibold">{ctx.fmt(t.amount_paise)}</span>
                    <Button variant="ghost" className="ml-auto px-2 text-[14px]" aria-label={`Delete transfer from ${from} to ${to}`} onClick={() => removeTransfer(t)}>
                      Delete
                    </Button>
                  </li>
                );
              })}
            </ul>
            {liveTransfers.length > RECENT_LIMIT ? (
              <p className="text-sm text-muted">Showing the latest {RECENT_LIMIT} transfers.</p>
            ) : null}
          </>
        )}
      </section>

      {editing !== null ? (
        <AccountSheet onClose={() => setEditing(null)} account={editing === "new" ? null : editing} />
      ) : null}
      {moving ? <TransferSheet onClose={() => setMoving(false)} data={ctx.data} view={ctx.view} today={ctx.today} /> : null}
    </div>
  );
}

export default function AccountsPage() {
  return <MoneyScreen title="Accounts">{(ctx) => <AccountsBody ctx={ctx} />}</MoneyScreen>;
}
