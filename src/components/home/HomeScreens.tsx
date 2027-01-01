"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button, EmptyBlock, ErrorBlock, Field, Loading, Sheet, inputClass, useUndo } from "@/components/ui";
import { useLoad } from "@/components/useLoad";
import {
  documentFileUrl,
  loadHome,
  saveDocumentWithFile,
  saveHomeItem,
  saveShoppingItem,
  setDocumentDeleted,
  setHomeItemArchived,
  setHomeItemDeleted,
  setShoppingDeleted,
  setShoppingDone,
  updateHomeItem,
  type HomeItemInput,
} from "@/lib/db/home";
import { describeError, explainError } from "@/lib/errors";
import { DOCUMENT_FILE, fileProblem, formatBytes } from "@/lib/files";
import {
  HOME_KIND_LABEL,
  HOME_LIMITS,
  attentionItems,
  choreDonePatch,
  documentState,
  dueWording,
  groupShopping,
  itemDueOn,
  repeatLabel,
  stateLabel,
  travelState,
} from "@/lib/home";
import { formatDate, isDateKey } from "@/lib/time";
import { isModuleOn, todayFor } from "@/lib/today";
import type { DocumentCategory, DocumentRow, HomeItemRow, HomeKind, ShoppingItemRow } from "@/lib/types";

const KINDS: HomeKind[] = ["renewal", "warranty", "chore", "travel"];
const CATEGORIES: Array<{ value: DocumentCategory; label: string }> = [
  { value: "identity", label: "Identity" },
  { value: "insurance", label: "Insurance" },
  { value: "property", label: "Home and property" },
  { value: "vehicle", label: "Vehicle" },
  { value: "finance", label: "Money" },
  { value: "other", label: "Other" },
];
const CATEGORY_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.value, c.label])) as Record<DocumentCategory, string>;

const DATE_LABEL: Record<HomeKind, string> = {
  renewal: "Renews or expires on",
  warranty: "Warranty ends on",
  chore: "Next due on",
  travel: "Starts on",
};

// ---------- Item form ----------

type ItemDraft = { kind: HomeKind; title: string; notes: string; date: string; endDate: string; repeat: string };

function draftFromItem(item: HomeItemRow | null, initialKind: HomeKind): ItemDraft {
  return {
    kind: item?.kind ?? initialKind,
    title: item?.title ?? "",
    notes: item?.notes ?? "",
    date: item?.item_date ?? "",
    endDate: item?.end_date ?? "",
    repeat: item?.repeat_every_days ? String(item.repeat_every_days) : "",
  };
}

function HomeItemForm({ item, initialKind, onDone }: { item: HomeItemRow | null; initialKind: HomeKind; onDone: () => void }) {
  const app = useApp();
  const undo = useUndo();
  const [draft, setDraft] = useState<ItemDraft>(() => draftFromItem(item, initialKind));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function set<K extends keyof ItemDraft>(key: K, value: ItemDraft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
  }

  function check(): { ok: true; value: HomeItemInput } | { ok: false; error: string } {
    const title = draft.title.trim();
    if (!title) return { ok: false, error: "Name it, like “Car insurance” or “Boiler service”." };
    if (title.length > HOME_LIMITS.title) return { ok: false, error: `The name is ${HOME_LIMITS.title} characters at most.` };
    if (draft.date && !isDateKey(draft.date)) return { ok: false, error: "Pick the date from the calendar." };
    if (draft.endDate && !isDateKey(draft.endDate)) return { ok: false, error: "Pick the end date from the calendar." };
    if (draft.kind === "travel" && draft.date && draft.endDate && draft.endDate < draft.date) {
      return { ok: false, error: "The trip ends before it starts. Check the two dates." };
    }
    let repeat: number | null = null;
    if (draft.kind === "chore" && draft.repeat.trim()) {
      const n = Number(draft.repeat);
      if (!Number.isInteger(n) || n < 1 || n > HOME_LIMITS.repeatMax) {
        return { ok: false, error: `Repeat every how many days? Use a whole number from 1 to ${HOME_LIMITS.repeatMax}, or leave it empty for a one-off chore.` };
      }
      repeat = n;
    }
    return {
      ok: true,
      value: {
        id: item?.id,
        kind: draft.kind,
        title,
        notes: draft.notes.trim().slice(0, HOME_LIMITS.notes),
        item_date: draft.date || null,
        end_date: draft.kind === "travel" && draft.endDate ? draft.endDate : null,
        repeat_every_days: repeat,
      },
    };
  }

  async function submit() {
    const checked = check();
    if (!checked.ok) return setError(checked.error);
    setSaving(true);
    setError(null);
    try {
      await saveHomeItem(app.db, app.userId, checked.value);
      app.bumpData();
      undo.feedback("Saved");
      onDone();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setSaving(false);
    }
  }

  async function archive(archived: boolean) {
    if (!item) return;
    try {
      await setHomeItemArchived(app.db, item.id, archived);
      app.bumpData();
      onDone();
    } catch (e) {
      setError(describeError(e));
    }
  }

  async function remove() {
    if (!item) return;
    try {
      await setHomeItemDeleted(app.db, item.id, true);
      app.bumpData();
      undo.notify("Deleted", async () => {
        await setHomeItemDeleted(app.db, item.id, false);
        app.bumpData();
      });
      onDone();
    } catch (e) {
      setError(describeError(e));
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Field label="What is it?">
        {(p) => (
          <select {...p} value={draft.kind} onChange={(e) => set("kind", e.target.value as HomeKind)} className={inputClass}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {HOME_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Name" error={error && error.includes("Name") ? error : null}>
        {(p) => <input {...p} value={draft.title} maxLength={HOME_LIMITS.title} onChange={(e) => set("title", e.target.value)} className={inputClass} />}
      </Field>
      <Field label={DATE_LABEL[draft.kind]} hint={draft.kind === "travel" ? "Optional." : undefined}>
        {(p) => <input {...p} type="date" value={draft.date} onChange={(e) => set("date", e.target.value)} className={`${inputClass} tabular`} />}
      </Field>
      {draft.kind === "travel" ? (
        <Field label="Ends on" hint="Optional. Leave empty for a trip without an end date.">
          {(p) => <input {...p} type="date" value={draft.endDate} onChange={(e) => set("endDate", e.target.value)} className={`${inputClass} tabular`} />}
        </Field>
      ) : null}
      {draft.kind === "chore" ? (
        <Field label="Repeat every (days)" hint="Leave empty for a one-off chore." error={error && error.includes("Repeat") ? error : null}>
          {(p) => <input {...p} inputMode="numeric" value={draft.repeat} onChange={(e) => set("repeat", e.target.value)} className={`${inputClass} tabular`} />}
        </Field>
      ) : null}
      <Field label="Notes">
        {(p) => <textarea {...p} rows={3} value={draft.notes} maxLength={HOME_LIMITS.notes} onChange={(e) => set("notes", e.target.value)} className={inputClass} />}
      </Field>
      {error && !["Name", "Repeat"].some((k) => error.includes(k)) ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" block disabled={saving}>
        {saving ? "Saving…" : "Save"}
      </Button>
      {item ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => archive(!item.archived)}>
            {item.archived ? "Restore to the list" : "Archive"}
          </Button>
          <Button variant="ghost" className="text-danger" onClick={remove}>
            Delete
          </Button>
        </div>
      ) : null}
    </form>
  );
}

function HomeItemSheet({ open, item, initialKind, onClose }: { open: boolean; item: HomeItemRow | null; initialKind: HomeKind; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={item ? "Edit" : "Add to home"}>
      {open ? <HomeItemForm key={item?.id ?? `new-${initialKind}`} item={item} initialKind={initialKind} onDone={onClose} /> : null}
    </Sheet>
  );
}

// ---------- Home ----------

export function HomeScreen() {
  const app = useApp();
  const undo = useUndo();
  const today = todayFor(app.profile);
  const on = isModuleOn(app.profile, "home");
  const load = useCallback(() => loadHome(app.db, app.userId), [app.db, app.userId]);
  const { data, error, reload } = useLoad(load, app.dataVersion);
  const [sheet, setSheet] = useState<{ open: boolean; item: HomeItemRow | null; kind: HomeKind }>({ open: false, item: null, kind: "renewal" });
  const [problem, setProblem] = useState<string | null>(null);
  const [listName, setListName] = useState("Groceries");
  const [shopName, setShopName] = useState("");
  const [shopQty, setShopQty] = useState("");

  const groups = useMemo(() => (data ? groupShopping(data.shopping) : []), [data]);
  const attention = useMemo(() => (data ? attentionItems(data.items, today) : []), [data, today]);
  const renewals = useMemo(() => (data ? data.items.filter((i) => (i.kind === "renewal" || i.kind === "warranty") && !i.archived) : []), [data]);
  const chores = useMemo(() => (data ? data.items.filter((i) => i.kind === "chore" && !i.archived) : []), [data]);
  const trips = useMemo(() => (data ? data.items.filter((i) => i.kind === "travel" && !i.archived) : []), [data]);
  const expiring = useMemo(() => (data ? data.documents.filter((d) => ["overdue", "soon"].includes(documentState(d.expires_on, today))).length : 0), [data, today]);

  if (!on) {
    return (
      <EmptyBlock
        title="Home is switched off"
        text="Switch it on in Settings to use it."
        action={
          <Link href="/settings" className="font-semibold underline">
            Open Settings
          </Link>
        }
      />
    );
  }
  if (error) {
    const explained = explainError(error);
    return <ErrorBlock title={explained.title} fix={explained.fix} onRetry={reload} />;
  }
  if (!data) return <Loading label="Loading home…" />;

  async function run(action: () => Promise<void>) {
    setProblem(null);
    try {
      await action();
      app.bumpData();
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  function markChoreDone(item: HomeItemRow) {
    const previous = { last_done_on: item.last_done_on, done: item.done };
    void run(async () => {
      await updateHomeItem(app.db, item.id, choreDonePatch(item, today));
      undo.notify(`${item.title} done`, async () => {
        await updateHomeItem(app.db, item.id, previous);
        app.bumpData();
      });
    });
  }

  function toggleBought(item: ShoppingItemRow) {
    void run(() => setShoppingDone(app.db, item.id, !item.done));
  }

  function removeShopping(item: ShoppingItemRow) {
    void run(async () => {
      await setShoppingDeleted(app.db, item.id, true);
      undo.notify(`${item.name} removed`, async () => {
        await setShoppingDeleted(app.db, item.id, false);
        app.bumpData();
      });
    });
  }

  function addShopping() {
    const name = shopName.trim();
    if (!name) return setProblem("Write the item first, like “Milk” or “Bread”.");
    const list = listName.trim().slice(0, HOME_LIMITS.listName) || "Groceries";
    const sortOrder = Math.max(0, ...(data?.shopping ?? []).map((s) => s.sort_order)) + 1;
    void run(async () => {
      await saveShoppingItem(app.db, app.userId, {
        list_name: list,
        name: name.slice(0, HOME_LIMITS.shopItem),
        quantity: shopQty.trim().slice(0, HOME_LIMITS.quantity),
        sort_order: sortOrder,
      });
      setShopName("");
      setShopQty("");
    });
  }

  const nothing = data.items.filter((i) => !i.archived).length === 0 && data.shopping.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Home</h1>
          <p className="text-[15px] text-muted">Renewals, warranties, chores, trips and shopping in one place.</p>
        </div>
        <Button variant="primary" onClick={() => setSheet({ open: true, item: null, kind: "renewal" })}>
          Add
        </Button>
      </div>

      {problem ? (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      ) : null}

      {nothing ? (
        <EmptyBlock
          title="Nothing in your home list yet"
          text="Add a renewal date, a warranty, a chore or a trip. Renewals and chores you add here show up under Needs attention when they are close."
          action={
            <Button variant="primary" onClick={() => setSheet({ open: true, item: null, kind: "renewal" })}>
              Add the first one
            </Button>
          }
        />
      ) : null}

      {attention.length > 0 ? (
        <section aria-labelledby="attention-h" className="flex flex-col gap-3 rounded-2xl border border-marigold/50 bg-surface p-5">
          <h2 id="attention-h" className="font-display text-xl font-semibold">
            Needs attention
          </h2>
          <ul className="flex flex-col gap-2">
            {attention.map((item) => {
              return (
                <li key={item.id} className="flex flex-col gap-2 rounded-xl bg-surface-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-col">
                    <span className="font-semibold">{item.title}</span>
                    <span className="text-sm text-muted">
                      {HOME_KIND_LABEL[item.kind]} · {dueWording(itemDueOn(item), today)}
                      {itemDueOn(item) ? ` · ${formatDate(itemDueOn(item) as string)}` : ""}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    {item.kind === "chore" ? (
                      <Button variant="primary" onClick={() => markChoreDone(item)}>
                        Mark done
                      </Button>
                    ) : null}
                    <Button variant="secondary" onClick={() => setSheet({ open: true, item, kind: item.kind })}>
                      Edit
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {renewals.length > 0 ? (
        <section aria-labelledby="renew-h" className="flex flex-col gap-3">
          <h2 id="renew-h" className="font-display text-xl font-semibold">
            Renewals and warranties
          </h2>
          <ul className="flex flex-col gap-2">
            {renewals.map((item) => {
              const date = itemDueOn(item);
              return (
                <li key={item.id}>
                  <button onClick={() => setSheet({ open: true, item, kind: item.kind })} className="tap flex w-full items-center justify-between gap-3 rounded-2xl bg-surface p-4 text-left">
                    <span className="font-semibold">{item.title}</span>
                    <span className="text-right text-sm text-muted">
                      {HOME_KIND_LABEL[item.kind]}
                      {date ? ` · ${formatDate(date)}` : " · no date"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {chores.length > 0 ? (
        <section aria-labelledby="chores-h" className="flex flex-col gap-3">
          <h2 id="chores-h" className="font-display text-xl font-semibold">
            Chores
          </h2>
          <ul className="flex flex-col gap-2">
            {chores.map((item) => {
              const date = itemDueOn(item);
              return (
                <li key={item.id} className="flex flex-col gap-2 rounded-2xl bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
                  <button onClick={() => setSheet({ open: true, item, kind: item.kind })} className="tap flex flex-col text-left">
                    <span className="font-semibold">{item.title}</span>
                    <span className="text-sm text-muted">
                      {dueWording(date, today)}
                      {date ? ` · ${formatDate(date)}` : ""} · {repeatLabel(item.repeat_every_days)}
                    </span>
                  </button>
                  <Button variant="secondary" onClick={() => markChoreDone(item)} aria-label={`Mark done: ${item.title}`}>
                    Mark done
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {trips.length > 0 ? (
        <section aria-labelledby="trips-h" className="flex flex-col gap-3">
          <h2 id="trips-h" className="font-display text-xl font-semibold">
            Travel
          </h2>
          <ul className="flex flex-col gap-2">
            {trips.map((item) => {
              const state = travelState(item.item_date, item.end_date, today);
              const label = { undated: "No dates yet", upcoming: "Coming up", now: "On now", past: "Finished" }[state];
              return (
                <li key={item.id}>
                  <button onClick={() => setSheet({ open: true, item, kind: item.kind })} className="tap flex w-full items-center justify-between gap-3 rounded-2xl bg-surface p-4 text-left">
                    <span className="font-semibold">{item.title}</span>
                    <span className="text-right text-sm text-muted">
                      {label}
                      {item.item_date ? ` · ${formatDate(item.item_date)}` : ""}
                      {item.end_date ? ` to ${formatDate(item.end_date)}` : ""}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="shop-h" className="flex flex-col gap-4">
        <h2 id="shop-h" className="font-display text-xl font-semibold">
          Shopping
        </h2>
        {groups.length === 0 ? (
          <p className="text-[15px] text-muted">Nothing on a list yet. Add the first thing you need below.</p>
        ) : null}
        {groups.map((group) => (
          <div key={group.listName} className="flex flex-col gap-2 rounded-2xl bg-surface p-4">
            <h3 className="font-display text-lg font-semibold">{group.listName}</h3>
            {group.open.length === 0 ? <p className="text-sm text-muted">Everything on this list is bought.</p> : null}
            <ul className="flex flex-col gap-1">
              {group.open.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2">
                  <label className="tap flex flex-1 cursor-pointer items-center gap-3">
                    <input type="checkbox" checked={false} onChange={() => toggleBought(item)} className="h-5 w-5 accent-[var(--marigold)]" />
                    <span>
                      {item.name}
                      {item.quantity ? <span className="text-muted"> · {item.quantity}</span> : null}
                    </span>
                  </label>
                  <Button variant="ghost" className="text-danger" onClick={() => removeShopping(item)} aria-label={`Remove ${item.name} from ${group.listName}`}>
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
            {group.done.length > 0 ? (
              <details className="pt-1">
                <summary className="tap cursor-pointer text-sm text-muted">Bought ({group.done.length})</summary>
                <ul className="mt-1 flex flex-col gap-1">
                  {group.done.map((item) => (
                    <li key={item.id} className="flex items-center justify-between gap-2">
                      <label className="tap flex flex-1 cursor-pointer items-center gap-3 text-muted">
                        <input type="checkbox" checked onChange={() => toggleBought(item)} className="h-5 w-5 accent-[var(--marigold)]" />
                        <span className="line-through">{item.name}</span>
                      </label>
                      <Button variant="ghost" className="text-danger" onClick={() => removeShopping(item)} aria-label={`Remove ${item.name} from ${group.listName}`}>
                        Remove
                      </Button>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        ))}
        <form
          className="grid gap-2 rounded-2xl bg-surface p-4 sm:grid-cols-[1fr_1fr_1fr_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            addShopping();
          }}
        >
          <div className="flex flex-col gap-1 sm:col-span-1">
            <label htmlFor="shop-name" className="text-sm text-muted">
              Item
            </label>
            <input id="shop-name" value={shopName} maxLength={HOME_LIMITS.shopItem} onChange={(e) => setShopName(e.target.value)} placeholder="Milk" className={inputClass} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="shop-qty" className="text-sm text-muted">
              Quantity (optional)
            </label>
            <input id="shop-qty" value={shopQty} maxLength={HOME_LIMITS.quantity} onChange={(e) => setShopQty(e.target.value)} placeholder="2 litres" className={inputClass} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="shop-list" className="text-sm text-muted">
              List
            </label>
            <input id="shop-list" value={listName} maxLength={HOME_LIMITS.listName} onChange={(e) => setListName(e.target.value)} className={inputClass} />
          </div>
          <div className="flex items-end">
            <Button type="submit" variant="primary" className="w-full sm:w-auto">
              Add to list
            </Button>
          </div>
        </form>
      </section>

      <section aria-labelledby="docs-h" className="flex flex-col gap-2">
        <h2 id="docs-h" className="font-display text-xl font-semibold">
          Documents
        </h2>
        <Link href="/life/home/documents" className="tap flex items-center justify-between gap-3 rounded-2xl bg-surface p-4">
          <span className="font-semibold">
            {data.documents.length} document{data.documents.length === 1 ? "" : "s"}
          </span>
          <span className="text-sm text-muted">{expiring > 0 ? `${expiring} expiring soon` : "Open"}</span>
        </Link>
      </section>

      <HomeItemSheet open={sheet.open} item={sheet.item} initialKind={sheet.kind} onClose={() => setSheet({ open: false, item: null, kind: "renewal" })} />
    </div>
  );
}

// ---------- Documents ----------

type DocDraft = { title: string; category: DocumentCategory; expires: string; home: string; notes: string };

function DocumentForm({ doc, items, onDone }: { doc: DocumentRow | null; items: HomeItemRow[]; onDone: () => void }) {
  const app = useApp();
  const [draft, setDraft] = useState<DocDraft>(() => ({
    title: doc?.title ?? "",
    category: doc?.category ?? "identity",
    expires: doc?.expires_on ?? "",
    home: doc?.home_item_id ?? "",
    notes: doc?.notes ?? "",
  }));
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function set<K extends keyof DocDraft>(key: K, value: DocDraft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
  }

  async function submit() {
    const title = draft.title.trim();
    if (!title) return setError("Give the document a name, like “Passport” or “Car insurance 2027”.");
    if (title.length > 160) return setError("The name is 160 characters at most.");
    if (draft.expires && !isDateKey(draft.expires)) return setError("Pick the expiry date from the calendar.");
    if (file) {
      const problem = fileProblem(file, DOCUMENT_FILE);
      if (problem) return setError(problem);
    }
    setSaving(true);
    setError(null);
    try {
      await saveDocumentWithFile(
        app.db,
        app.userId,
        {
          id: doc?.id,
          title,
          category: draft.category,
          expires_on: draft.expires || null,
          notes: draft.notes.trim().slice(0, 2000),
          home_item_id: draft.home || null,
        },
        file,
      );
      app.bumpData();
      onDone();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Field label="Name" error={error && error.includes("name") ? error : null}>
        {(p) => <input {...p} value={draft.title} maxLength={160} onChange={(e) => set("title", e.target.value)} className={inputClass} />}
      </Field>
      <Field label="Category">
        {(p) => (
          <select {...p} value={draft.category} onChange={(e) => set("category", e.target.value as DocumentCategory)} className={inputClass}>
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Expires on" hint="Optional. You will see it under Needs attention before it runs out.">
        {(p) => <input {...p} type="date" value={draft.expires} onChange={(e) => set("expires", e.target.value)} className={`${inputClass} tabular`} />}
      </Field>
      <Field label="Linked to" hint="Optional. Pick a renewal, warranty or trip this document belongs to.">
        {(p) => (
          <select {...p} value={draft.home} onChange={(e) => set("home", e.target.value)} className={inputClass}>
            <option value="">Nothing</option>
            {items
              .filter((i) => !i.archived)
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.title}
                </option>
              ))}
          </select>
        )}
      </Field>
      <div className="flex flex-col gap-2">
        <label htmlFor="doc-file" className="text-[15px] font-medium">
          File
        </label>
        <input
          id="doc-file"
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          onChange={(e) => setFile(e.currentTarget.files?.[0] ?? null)}
          className="tap w-full text-[15px] file:mr-3 file:h-11 file:rounded-xl file:border-0 file:bg-surface-2 file:px-4 file:font-medium file:text-fg"
        />
        <p className="text-sm text-muted">
          {doc?.file_name ? `Current file: ${doc.file_name}. Choose a file only to replace it. ` : ""}PDF, JPEG, PNG or WebP, up to 10 MB. Files are private to you.
        </p>
      </div>
      <Field label="Notes">
        {(p) => <textarea {...p} rows={2} value={draft.notes} maxLength={2000} onChange={(e) => set("notes", e.target.value)} className={inputClass} />}
      </Field>
      {error && !error.includes("name") ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" block disabled={saving}>
        {saving ? "Saving…" : "Save document"}
      </Button>
    </form>
  );
}

export function DocumentsScreen() {
  const app = useApp();
  const undo = useUndo();
  const today = todayFor(app.profile);
  const on = isModuleOn(app.profile, "home");
  const load = useCallback(() => loadHome(app.db, app.userId), [app.db, app.userId]);
  const { data, error, reload } = useLoad(load, app.dataVersion);
  const [sheet, setSheet] = useState<{ open: boolean; doc: DocumentRow | null }>({ open: false, doc: null });
  const [problem, setProblem] = useState<string | null>(null);

  const documents = useMemo(() => {
    if (!data) return [];
    return [...data.documents].sort((a, b) => (a.expires_on ?? "9999").localeCompare(b.expires_on ?? "9999"));
  }, [data]);

  if (!on) {
    return (
      <EmptyBlock
        title="Home is switched off"
        text="Switch it on in Settings to use documents."
        action={
          <Link href="/settings" className="font-semibold underline">
            Open Settings
          </Link>
        }
      />
    );
  }
  if (error) {
    const explained = explainError(error);
    return <ErrorBlock title={explained.title} fix={explained.fix} onRetry={reload} />;
  }
  if (!data) return <Loading label="Loading documents…" />;

  async function openFile(doc: DocumentRow) {
    if (!doc.file_path) return;
    setProblem(null);
    // A blank tab opens straight away, so the browser allows it. The private link is set once it is ready.
    const tab = window.open("about:blank", "_blank");
    try {
      const url = await documentFileUrl(app.db, doc.file_path);
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      } else {
        setProblem("Your browser blocked the new tab. Allow pop-ups for this site, then try again.");
      }
    } catch (e) {
      tab?.close();
      setProblem(describeError(e));
    }
  }

  async function remove(doc: DocumentRow) {
    setProblem(null);
    try {
      await setDocumentDeleted(app.db, doc.id, true);
      app.bumpData();
      undo.notify(`${doc.title} deleted`, async () => {
        await setDocumentDeleted(app.db, doc.id, false);
        app.bumpData();
      });
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Link href="/life/home" className="tap inline-flex items-center font-medium underline">
        ← Home
      </Link>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Documents</h1>
          <p className="text-[15px] text-muted">Keep the papers you look for in a hurry. Files are private, and you open them through a short link.</p>
        </div>
        <Button variant="primary" onClick={() => setSheet({ open: true, doc: null })}>
          Add
        </Button>
      </div>

      {problem ? (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      ) : null}

      {documents.length === 0 ? (
        <EmptyBlock
          title="No documents yet"
          text="Add a passport, an insurance policy or a car paper. You can add just the details if you do not have the file."
          action={
            <Button variant="primary" onClick={() => setSheet({ open: true, doc: null })}>
              Add a document
            </Button>
          }
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {documents.map((doc) => {
            const state = documentState(doc.expires_on, today);
            return (
              <li key={doc.id} className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
                <div className="flex flex-col gap-1">
                  <span className="font-display text-lg font-semibold">{doc.title}</span>
                  <span className="text-sm text-muted">
                    {CATEGORY_LABEL[doc.category]}
                    {doc.expires_on ? ` · ${stateLabel(state)} ${formatDate(doc.expires_on)}` : " · No expiry date"}
                  </span>
                  {doc.file_name ? (
                    <span className="text-sm text-muted">
                      {doc.file_name}
                      {doc.file_size ? ` · ${formatBytes(doc.file_size)}` : ""}
                    </span>
                  ) : (
                    <span className="text-sm text-muted">Details only, no file</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {doc.file_path ? (
                    <Button variant="secondary" onClick={() => openFile(doc)}>
                      Open file
                    </Button>
                  ) : null}
                  <Button variant="secondary" onClick={() => setSheet({ open: true, doc })}>
                    Edit
                  </Button>
                  <Button variant="ghost" className="text-danger" onClick={() => remove(doc)}>
                    Delete
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Sheet open={sheet.open} onClose={() => setSheet({ open: false, doc: null })} title={sheet.doc ? "Edit document" : "Add a document"}>
        {sheet.open ? <DocumentForm key={sheet.doc?.id ?? "new"} doc={sheet.doc} items={data.items} onDone={() => setSheet({ open: false, doc: null })} /> : null}
      </Sheet>
    </div>
  );
}
