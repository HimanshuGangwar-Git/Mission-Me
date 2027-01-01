"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button, Field, Sheet, inputClass, useUndo } from "@/components/ui";
import { createAccount, updateAccount, type AccountInput } from "@/lib/db/money";
import { ACCOUNT_KIND_LABEL, isLast4 } from "@/lib/finance/labels";
import { parseRupeesToPaise } from "@/lib/money";
import type { AccountKind, AccountRow } from "@/lib/types";

const KINDS: AccountKind[] = ["cash", "bank", "credit_card", "wallet"];
/** The same limit as the database check on opening_balance_paise (₹10 crore, either side). */
const MAX_OPENING_PAISE = 100000000000;

/** Reads a rupee amount that may start with a minus sign, for a card that is already owed. Null when it is not an amount. */
function parseOpeningBalance(text: string): number | null {
  const t = text.trim();
  if (t === "") return 0;
  const negative = t.startsWith("-") || t.startsWith("−");
  const body = negative ? t.slice(1).trim() : t;
  const paise = parseRupeesToPaise(body);
  if (paise === null) return null;
  return negative && paise > 0 ? -paise : paise;
}

/**
 * Add or edit an account. Only the name, the kind and the last 4 digits are stored, never a full number.
 * Mount it only while it is open: it starts from its props each time it mounts.
 */
export function AccountSheet({ onClose, account = null }: { onClose: () => void; account?: AccountRow | null }) {
  const app = useApp();
  const undo = useUndo();
  const [name, setName] = useState(account?.name ?? "");
  const [kind, setKind] = useState<AccountKind>(account?.kind ?? "bank");
  const [last4, setLast4] = useState(account?.last4 ?? "");
  const [opening, setOpening] = useState(account ? String(account.opening_balance_paise / 100) : "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setError(null);
    const trimmedName = name.trim();
    if (trimmedName.length < 1 || trimmedName.length > 60) return setError("Enter a name of 1 to 60 characters.");

    const digits = last4.trim();
    if (digits !== "" && !isLast4(digits)) return setError("Enter exactly the last 4 digits, or leave it empty.");

    const openingPaise = parseOpeningBalance(opening);
    if (openingPaise === null) return setError("Enter the opening balance in rupees, for example 5000. Use a minus sign if a card is already owed.");
    if (Math.abs(openingPaise) > MAX_OPENING_PAISE) return setError("That opening balance is too large.");

    const input: AccountInput = {
      name: trimmedName,
      kind,
      last4: digits === "" ? null : digits,
      opening_balance_paise: openingPaise,
    };

    setSaving(true);
    try {
      if (account) await updateAccount(app.db, account.id, input);
      else await createAccount(app.db, app.userId, input);
      app.bumpData();
      undo.feedback(account ? "Account updated" : "Account added");
      onClose();
    } catch (e) {
      setError(e instanceof Error && e.message ? `${e.message} Nothing was changed. Try again.` : "Could not save the account. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={account ? "Edit account" : "Add account"}
      footer={
        <Button variant="primary" block onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save account"}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Name" hint="For example: HDFC salary account, or Wallet.">
          {(p) => <input {...p} maxLength={60} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>

        <Field label="Kind">
          {(p) => (
            <select {...p} className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as AccountKind)}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {ACCOUNT_KIND_LABEL[k]}
                </option>
              ))}
            </select>
          )}
        </Field>

        <Field label="Last 4 digits (optional)" hint="Only the last 4 digits are kept. Never the full card or account number.">
          {(p) => (
            <input
              {...p}
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              className={`${inputClass} tabular`}
              value={last4}
              onChange={(e) => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
            />
          )}
        </Field>

        <Field
          label="Opening balance (₹)"
          hint={kind === "credit_card" ? "If this card is already owed money, use a minus sign, for example -5000." : "The balance this account had before you started tracking it."}
        >
          {(p) => (
            <input {...p} inputMode="decimal" className={`${inputClass} tabular`} value={opening} onChange={(e) => setOpening(e.target.value)} />
          )}
        </Field>

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </Sheet>
  );
}
