"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button, EmptyBlock, ErrorBlock, Field, Loading, Sheet, inputClass, useUndo } from "@/components/ui";
import { useLoad } from "@/components/useLoad";
import { loadPeople, loadPerson, logCatchUp, savePerson, updatePerson, type PersonInput } from "@/lib/db/people";
import { describeError, explainError } from "@/lib/errors";
import { PEOPLE_LIMITS, birthdayLabel, birthdaysWithin, catchUpDue, catchUpStatus, cleanGiftIdea, peopleByName, turningAge, validBirthday } from "@/lib/people";
import { formatDate } from "@/lib/time";
import { isModuleOn, todayFor } from "@/lib/today";
import type { PersonRow } from "@/lib/types";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// ---------- Form ----------

type Draft = { name: string; relationship: string; month: string; day: string; year: string; catchUp: string; notes: string };

function draftFrom(person: PersonRow | null): Draft {
  return {
    name: person?.name ?? "",
    relationship: person?.relationship ?? "",
    month: person?.birth_month ? String(person.birth_month) : "",
    day: person?.birth_day ? String(person.birth_day) : "",
    year: person?.birth_year ? String(person.birth_year) : "",
    catchUp: person?.catch_up_days ? String(person.catch_up_days) : "",
    notes: person?.notes ?? "",
  };
}

function whole(text: string, min: number, max: number): number | null | "bad" {
  const t = text.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isInteger(n) && n >= min && n <= max ? n : "bad";
}

function toInput(draft: Draft, person: PersonRow | null): { ok: true; value: PersonInput } | { ok: false; error: string } {
  const name = draft.name.trim();
  if (!name) return { ok: false, error: "Add their name. A first name is enough." };
  if (name.length > PEOPLE_LIMITS.name) return { ok: false, error: `The name is ${PEOPLE_LIMITS.name} characters at most.` };
  const month = whole(draft.month, 1, 12);
  const day = whole(draft.day, 1, 31);
  const year = whole(draft.year, 1900, 2100);
  const catchUp = whole(draft.catchUp, 1, 365);
  if (month === "bad") return { ok: false, error: "The birthday month is a number from 1 to 12." };
  if (day === "bad") return { ok: false, error: "The birthday day is a number from 1 to 31." };
  if (year === "bad") return { ok: false, error: "The birth year is a year between 1900 and 2100, or empty." };
  if (catchUp === "bad") return { ok: false, error: "Catch up every how many days? Use a number from 1 to 365, or leave it empty." };
  const birthdayProblem = validBirthday(month, day);
  if (birthdayProblem) return { ok: false, error: birthdayProblem };
  return {
    ok: true,
    value: {
      id: person?.id,
      name,
      relationship: draft.relationship.trim().slice(0, PEOPLE_LIMITS.relationship),
      birth_month: month,
      birth_day: day,
      birth_year: year,
      catch_up_days: catchUp,
      notes: draft.notes.trim().slice(0, PEOPLE_LIMITS.notes),
      gift_ideas: person?.gift_ideas ?? [],
    },
  };
}

function PersonForm({ person, onSaved }: { person: PersonRow | null; onSaved: () => void }) {
  const app = useApp();
  const undo = useUndo();
  const [draft, setDraft] = useState<Draft>(() => draftFrom(person));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
  }

  async function submit() {
    const checked = toInput(draft, person);
    if (!checked.ok) return setError(checked.error);
    setSaving(true);
    setError(null);
    try {
      await savePerson(app.db, app.userId, checked.value);
      app.bumpData();
      undo.feedback("Saved");
      onSaved();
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
        {(p) => <input {...p} value={draft.name} maxLength={PEOPLE_LIMITS.name} onChange={(e) => set("name", e.target.value)} className={inputClass} />}
      </Field>
      <Field label="Who they are" hint="For example friend, sister, colleague.">
        {(p) => <input {...p} value={draft.relationship} maxLength={PEOPLE_LIMITS.relationship} onChange={(e) => set("relationship", e.target.value)} className={inputClass} />}
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-[15px] font-medium">Birthday (optional)</legend>
        <div className="grid grid-cols-[1.4fr_1fr_1.2fr] gap-2">
          <label className="flex flex-col gap-1 text-sm text-muted">
            Month
            <select value={draft.month} onChange={(e) => set("month", e.target.value)} className={`${inputClass} text-fg`}>
              <option value="">Not set</option>
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm text-muted">
            Day
            <input inputMode="numeric" value={draft.day} onChange={(e) => set("day", e.target.value)} className={`${inputClass} tabular text-fg`} />
          </label>
          <label className="flex flex-col gap-1 text-sm text-muted">
            Year
            <input inputMode="numeric" value={draft.year} onChange={(e) => set("year", e.target.value)} placeholder="Optional" className={`${inputClass} tabular text-fg`} />
          </label>
        </div>
        {error && error.includes("birthday") ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </fieldset>
      <Field label="Catch up every (days)" hint="Leave empty for no reminder. For example 30 means once a month." error={error && error.includes("Catch up") ? error : null}>
        {(p) => <input {...p} inputMode="numeric" value={draft.catchUp} onChange={(e) => set("catchUp", e.target.value)} className={`${inputClass} tabular`} />}
      </Field>
      <Field label="Notes">
        {(p) => <textarea {...p} rows={3} value={draft.notes} maxLength={PEOPLE_LIMITS.notes} onChange={(e) => set("notes", e.target.value)} className={inputClass} />}
      </Field>
      {error && !["name", "birthday", "Catch up"].some((k) => error.includes(k)) ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" block disabled={saving}>
        {saving ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

function PersonSheet({ open, person, onClose }: { open: boolean; person: PersonRow | null; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={person ? "Edit details" : "Add someone"}>
      {open ? <PersonForm key={person?.id ?? "new"} person={person} onSaved={onClose} /> : null}
    </Sheet>
  );
}

// ---------- List ----------

export function PeopleList() {
  const app = useApp();
  const undo = useUndo();
  const today = todayFor(app.profile);
  const on = isModuleOn(app.profile, "people");
  const load = useCallback(() => loadPeople(app.db, app.userId), [app.db, app.userId]);
  const { data: people, error, reload } = useLoad(load, app.dataVersion);
  const [sheet, setSheet] = useState<{ open: boolean; person: PersonRow | null }>({ open: false, person: null });
  const [problem, setProblem] = useState<string | null>(null);

  const active = useMemo(() => (people ?? []).filter((p) => !p.archived), [people]);
  const archived = useMemo(() => (people ?? []).filter((p) => p.archived), [people]);
  const due = useMemo(() => catchUpDue(active, today), [active, today]);
  const soon = useMemo(() => birthdaysWithin(active, today, 30), [active, today]);
  const everyone = useMemo(() => peopleByName(active), [active]);

  if (!on) {
    return (
      <EmptyBlock
        title="People is switched off"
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
  if (!people) return <Loading label="Loading people…" />;

  async function logToday(person: PersonRow) {
    setProblem(null);
    const previous = person.last_contact_on;
    try {
      await logCatchUp(app.db, person.id, today);
      app.bumpData();
      undo.notify(`Caught up with ${person.name}`, async () => {
        await updatePerson(app.db, person.id, { last_contact_on: previous });
        app.bumpData();
      });
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">People</h1>
          <p className="text-[15px] text-muted">Birthdays and the people you want to keep in touch with.</p>
        </div>
        <Button variant="primary" onClick={() => setSheet({ open: true, person: null })}>
          Add
        </Button>
      </div>

      {problem ? (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      ) : null}

      {active.length === 0 ? (
        <EmptyBlock
          title="No one here yet"
          text="Add the people you care about. You will see their birthdays and when it is time to catch up."
          action={
            <Button variant="primary" onClick={() => setSheet({ open: true, person: null })}>
              Add someone
            </Button>
          }
        />
      ) : null}

      {due.length > 0 ? (
        <section aria-labelledby="due-h" className="flex flex-col gap-3">
          <h2 id="due-h" className="font-display text-xl font-semibold">
            Time to catch up
          </h2>
          <ul className="flex flex-col gap-3">
            {due.map((person) => {
              const status = catchUpStatus(person, today);
              return (
                <li key={person.id} className="flex flex-col gap-3 rounded-2xl bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-col gap-1">
                    <Link href={`/life/people/${person.id}`} className="tap font-semibold underline-offset-4 hover:underline">
                      {person.name}
                    </Link>
                    <p className="text-sm text-muted">
                      {status.state === "due" && status.daysLate > 0 ? `Due ${status.daysLate} day${status.daysLate === 1 ? "" : "s"} ago` : null}
                      {status.state === "due" && status.daysLate === 0 ? "Due today" : null}
                      {status.state === "never" ? "Not caught up with yet" : null}
                    </p>
                  </div>
                  <Button variant="secondary" onClick={() => logToday(person)}>
                    Log catch-up today
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {soon.length > 0 ? (
        <section aria-labelledby="soon-h" className="flex flex-col gap-3">
          <h2 id="soon-h" className="font-display text-xl font-semibold">
            Birthdays in the next 30 days
          </h2>
          <ul className="flex flex-col gap-2">
            {soon.map(({ person, date, daysUntil }) => {
              const age = turningAge(person, date);
              return (
                <li key={person.id}>
                  <Link href={`/life/people/${person.id}`} className="tap flex items-center justify-between gap-3 rounded-2xl bg-surface p-4">
                    <span className="font-semibold">{person.name}</span>
                    <span className="text-right text-sm text-muted">
                      {formatDate(date)}
                      {age !== null ? ` · turns ${age}` : ""} · {daysUntil === 0 ? "today" : `in ${daysUntil} day${daysUntil === 1 ? "" : "s"}`}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {everyone.length > 0 ? (
        <section aria-labelledby="everyone-h" className="flex flex-col gap-3">
          <h2 id="everyone-h" className="font-display text-xl font-semibold">
            Everyone
          </h2>
          <ul className="flex flex-col gap-2">
            {everyone.map((person) => (
              <li key={person.id}>
                <Link href={`/life/people/${person.id}`} className="tap flex flex-col gap-0.5 rounded-2xl bg-surface p-4">
                  <span className="font-semibold">{person.name}</span>
                  <span className="text-sm text-muted">
                    {[person.relationship, birthdayLabel(person.birth_month, person.birth_day)].filter(Boolean).join(" · ") || "No details yet"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {archived.length > 0 ? (
        <section aria-labelledby="archived-h" className="flex flex-col gap-3">
          <h2 id="archived-h" className="font-display text-xl font-semibold">
            Archived ({archived.length})
          </h2>
          <ul className="flex flex-col gap-2">
            {archived.map((person) => (
              <li key={person.id}>
                <Link href={`/life/people/${person.id}`} className="tap flex rounded-2xl bg-surface p-4 text-muted">
                  {person.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <PersonSheet open={sheet.open} person={sheet.person} onClose={() => setSheet({ open: false, person: null })} />
    </div>
  );
}

// ---------- Detail ----------

export function PersonDetail({ id }: { id: string }) {
  const app = useApp();
  const load = useCallback(async () => ({ person: await loadPerson(app.db, app.userId, id) }), [app.db, app.userId, id]);
  const { data, error, reload } = useLoad(load, app.dataVersion);

  if (error) {
    const explained = explainError(error);
    return <ErrorBlock title={explained.title} fix={explained.fix} onRetry={reload} />;
  }
  if (!data) return <Loading label="Loading…" />;
  if (!data.person) {
    return (
      <EmptyBlock
        title="This person is not here any more"
        text="They may have been deleted. Everyone else is still on the list."
        action={
          <Link href="/life/people" className="font-semibold underline">
            Back to People
          </Link>
        }
      />
    );
  }
  return <PersonDetailBody person={data.person} />;
}

function PersonDetailBody({ person }: { person: PersonRow }) {
  const app = useApp();
  const undo = useUndo();
  const router = useRouter();
  const today = todayFor(app.profile);
  const [editing, setEditing] = useState(false);
  const [ideaDraft, setIdeaDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const status = catchUpStatus(person, today);
  const birthday = birthdayLabel(person.birth_month, person.birth_day);

  async function run(action: () => Promise<void>) {
    setProblem(null);
    try {
      await action();
      app.bumpData();
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  function catchUpNow() {
    const previous = person.last_contact_on;
    void run(async () => {
      await logCatchUp(app.db, person.id, today);
      undo.notify(`Caught up with ${person.name}`, async () => {
        await updatePerson(app.db, person.id, { last_contact_on: previous });
        app.bumpData();
      });
    });
  }

  function addIdea() {
    const idea = cleanGiftIdea(ideaDraft);
    if (!idea) return setProblem("Write the idea first.");
    if (person.gift_ideas.length >= PEOPLE_LIMITS.gifts) return setProblem(`Keep up to ${PEOPLE_LIMITS.gifts} ideas. Remove one to add another.`);
    void run(async () => {
      await updatePerson(app.db, person.id, { gift_ideas: [...person.gift_ideas, idea] });
      setIdeaDraft("");
    });
  }

  function removeIdea(index: number) {
    const previous = person.gift_ideas;
    void run(async () => {
      await updatePerson(app.db, person.id, { gift_ideas: previous.filter((_, i) => i !== index) });
      undo.notify("Idea removed", async () => {
        await updatePerson(app.db, person.id, { gift_ideas: previous });
        app.bumpData();
      });
    });
  }

  function setArchived(archived: boolean) {
    void run(async () => {
      await updatePerson(app.db, person.id, { archived });
      undo.notify(archived ? "Archived" : "Restored", async () => {
        await updatePerson(app.db, person.id, { archived: !archived });
        app.bumpData();
      });
    });
  }

  function deletePerson() {
    void run(async () => {
      await updatePerson(app.db, person.id, { deleted_at: new Date().toISOString() });
      undo.notify("Deleted", async () => {
        await updatePerson(app.db, person.id, { deleted_at: null });
        app.bumpData();
      });
      router.push("/life/people");
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <Link href="/life/people" className="tap inline-flex items-center font-medium underline">
        ← People
      </Link>
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-3xl font-semibold">{person.name}</h1>
        <p className="text-[15px] text-muted">
          {[person.relationship, birthday ? `Birthday ${birthday}${person.birth_year ? ` ${person.birth_year}` : ""}` : null].filter(Boolean).join(" · ") || "No details yet"}
        </p>
      </header>

      {problem ? (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      ) : null}

      <section aria-labelledby="catch-h" className="flex flex-col gap-3 rounded-2xl bg-surface p-5">
        <h2 id="catch-h" className="font-display text-xl font-semibold">
          Catching up
        </h2>
        <p className="text-[15px]">
          {person.last_contact_on ? `Last caught up on ${formatDate(person.last_contact_on)}.` : "Not caught up with yet."}
          {person.catch_up_days ? ` Every ${person.catch_up_days} days.` : " No reminder set."}
        </p>
        {status.state === "due" ? (
          <p className="text-[15px] text-danger">{status.daysLate > 0 ? `Due ${status.daysLate} day${status.daysLate === 1 ? "" : "s"} ago.` : "Due today."}</p>
        ) : null}
        {status.state === "later" ? <p className="text-[15px] text-muted">Next one due {formatDate(status.dueOn)}.</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={catchUpNow}>
            Log catch-up today
          </Button>
          <Button variant="secondary" onClick={() => setEditing(true)}>
            Edit details
          </Button>
        </div>
      </section>

      <section aria-labelledby="ideas-h" className="flex flex-col gap-3">
        <h2 id="ideas-h" className="font-display text-xl font-semibold">
          Gift ideas
        </h2>
        {person.gift_ideas.length === 0 ? (
          <p className="text-[15px] text-muted">Nothing yet. Add ideas as they come to you, so they are ready when the day comes.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {person.gift_ideas.map((idea, i) => (
              <li key={`${idea}-${i}`} className="flex items-center justify-between gap-3 rounded-xl bg-surface p-3">
                <span className="text-[15px]">{idea}</span>
                <Button variant="ghost" className="text-danger" onClick={() => removeIdea(i)} aria-label={`Remove idea: ${idea}`}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <label htmlFor="idea-text" className="sr-only">
            New gift idea
          </label>
          <input id="idea-text" value={ideaDraft} maxLength={PEOPLE_LIMITS.gift} onChange={(e) => setIdeaDraft(e.target.value)} placeholder="A book, a plant, a walk" className={`${inputClass} flex-1`} />
          <Button variant="secondary" onClick={addIdea}>
            Add idea
          </Button>
        </div>
      </section>

      {person.notes ? (
        <section aria-labelledby="notes-h" className="flex flex-col gap-2 rounded-2xl bg-surface p-5">
          <h2 id="notes-h" className="font-display text-xl font-semibold">
            Notes
          </h2>
          <p className="whitespace-pre-wrap text-[15px]">{person.notes}</p>
        </section>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" onClick={() => setArchived(!person.archived)}>
          {person.archived ? "Restore to the list" : "Archive"}
        </Button>
        <Button variant="ghost" className="text-danger" onClick={deletePerson}>
          Delete this person
        </Button>
      </div>

      <PersonSheet open={editing} person={person} onClose={() => setEditing(false)} />
    </div>
  );
}
