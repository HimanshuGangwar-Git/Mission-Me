"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Button, EmptyBlock, ErrorBlock, Field, Loading, Sheet, inputClass, useUndo } from "@/components/ui";
import { useLoad } from "@/components/useLoad";
import {
  loadAppointments,
  loadMedicines,
  saveAppointment,
  saveMedicine,
  setAppointmentDeleted,
  setMedicineArchived,
  type AppointmentInput,
  type MedicineInput,
} from "@/lib/db/health";
import { describeError, explainError } from "@/lib/errors";
import { appointmentLocal, parseDoseTimes } from "@/lib/health/model";
import { APP_TIMEZONE, formatDate, isDateKey, localToUtcIso } from "@/lib/time";
import { isModuleOn, todayFor } from "@/lib/today";
import type { HealthAppointmentRow, HealthMedicineRow } from "@/lib/types";

const TITLE_MAX = 120;
const PLACE_MAX = 200;
const NOTES_MAX = 1000;

/** "08:00:00" from the database as "08:00". */
const shortTime = (t: string) => t.slice(0, 5);

function OffNotice({ what }: { what: string }) {
  return (
    <EmptyBlock
      title={`${what} is switched off`}
      text="Switch Health on in Settings to use it."
      action={
        <Link href="/settings" className="font-semibold underline">
          Open Settings
        </Link>
      }
    />
  );
}

// ---------- Medicines ----------

type MedicineDraft = { name: string; dose: string; times: string; notes: string };

function MedicineForm({ medicine, onDone }: { medicine: HealthMedicineRow | null; onDone: () => void }) {
  const app = useApp();
  const [draft, setDraft] = useState<MedicineDraft>(() => ({
    name: medicine?.name ?? "",
    dose: medicine?.dose ?? "",
    times: medicine ? medicine.times.map(shortTime).join(", ") : "",
    notes: medicine?.notes ?? "",
  }));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function set<K extends keyof MedicineDraft>(key: K, value: MedicineDraft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
  }

  async function submit() {
    const name = draft.name.trim();
    if (!name) return setError("Name the medicine, like “Vitamin D”.");
    if (name.length > TITLE_MAX) return setError(`The name is ${TITLE_MAX} characters at most.`);
    const times = parseDoseTimes(draft.times);
    if (!times.ok) return setError(times.error);
    const input: MedicineInput = { id: medicine?.id, name, dose: draft.dose.trim().slice(0, 80), times: times.value, notes: draft.notes.trim().slice(0, 500) };
    setSaving(true);
    setError(null);
    try {
      await saveMedicine(app.db, app.userId, input);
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
      <Field label="Medicine" error={error && error.includes("name") ? error : null}>
        {(p) => <input {...p} value={draft.name} maxLength={TITLE_MAX} onChange={(e) => set("name", e.target.value)} className={inputClass} />}
      </Field>
      <Field label="Dose" hint="Optional. For example 1 tablet or 5 ml.">
        {(p) => <input {...p} value={draft.dose} maxLength={80} onChange={(e) => set("dose", e.target.value)} className={inputClass} />}
      </Field>
      <Field label="Times each day" hint="Write them separated by commas, like 08:00, 20:00. Leave empty if it is not on a schedule." error={error && error.includes("time") ? error : null}>
        {(p) => <input {...p} value={draft.times} onChange={(e) => set("times", e.target.value)} placeholder="08:00, 20:00" className={`${inputClass} tabular`} />}
      </Field>
      <Field label="Notes">
        {(p) => <textarea {...p} rows={2} value={draft.notes} maxLength={500} onChange={(e) => set("notes", e.target.value)} className={inputClass} />}
      </Field>
      {error && !error.includes("name") && !error.includes("time") ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" block disabled={saving}>
        {saving ? "Saving…" : "Save medicine"}
      </Button>
    </form>
  );
}

export function MedicinesScreen() {
  const app = useApp();
  const undo = useUndo();
  const on = isModuleOn(app.profile, "health");
  const load = useCallback(() => loadMedicines(app.db, app.userId), [app.db, app.userId]);
  const { data, error, reload } = useLoad(load, app.dataVersion);
  const [sheet, setSheet] = useState<{ open: boolean; medicine: HealthMedicineRow | null }>({ open: false, medicine: null });
  const [problem, setProblem] = useState<string | null>(null);

  if (!on) return <OffNotice what="Health" />;
  if (error) {
    const explained = explainError(error);
    return <ErrorBlock title={explained.title} fix={explained.fix} onRetry={reload} />;
  }
  if (!data) return <Loading label="Loading medicines…" />;

  const active = data.filter((m) => !m.archived);
  const archived = data.filter((m) => m.archived);

  async function setArchived(medicine: HealthMedicineRow, archive: boolean) {
    setProblem(null);
    try {
      await setMedicineArchived(app.db, medicine.id, archive);
      app.bumpData();
      undo.notify(archive ? `${medicine.name} archived` : `${medicine.name} restored`, async () => {
        await setMedicineArchived(app.db, medicine.id, !archive);
        app.bumpData();
      });
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Link href="/life/health" className="tap inline-flex items-center font-medium underline">
        ← Health
      </Link>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Medicines</h1>
          <p className="text-[15px] text-muted">Reminders are not sent yet. Tick each dose on the Health page when you take it.</p>
        </div>
        <Button variant="primary" onClick={() => setSheet({ open: true, medicine: null })}>
          Add
        </Button>
      </div>
      <p className="text-sm text-muted">This app does not give medical advice. Follow your doctor&apos;s or pharmacist&apos;s instructions.</p>

      {problem ? (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      ) : null}

      {active.length === 0 ? (
        <EmptyBlock
          title="No medicines yet"
          text="Add what you take, with the times. Then tick each dose on the Health page."
          action={
            <Button variant="primary" onClick={() => setSheet({ open: true, medicine: null })}>
              Add a medicine
            </Button>
          }
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {active.map((m) => (
            <li key={m.id} className="flex flex-col gap-2 rounded-2xl bg-surface p-4">
              <div className="flex flex-col gap-1">
                <span className="font-display text-lg font-semibold">{m.name}</span>
                <span className="text-sm text-muted">
                  {[m.dose, m.times.length ? m.times.map(shortTime).join(" · ") : "No set times"].filter(Boolean).join(" · ")}
                </span>
                {m.notes ? <span className="text-[15px]">{m.notes}</span> : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => setSheet({ open: true, medicine: m })}>
                  Edit
                </Button>
                <Button variant="ghost" onClick={() => setArchived(m, true)}>
                  Archive
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {archived.length > 0 ? (
        <section aria-labelledby="archived-meds" className="flex flex-col gap-2">
          <h2 id="archived-meds" className="font-display text-xl font-semibold">
            Archived
          </h2>
          <ul className="flex flex-col gap-2">
            {archived.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 rounded-2xl bg-surface p-4 text-muted">
                <span>{m.name}</span>
                <Button variant="ghost" onClick={() => setArchived(m, false)}>
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <Sheet open={sheet.open} onClose={() => setSheet({ open: false, medicine: null })} title={sheet.medicine ? "Edit medicine" : "Add a medicine"}>
        {sheet.open ? <MedicineForm key={sheet.medicine?.id ?? "new"} medicine={sheet.medicine} onDone={() => setSheet({ open: false, medicine: null })} /> : null}
      </Sheet>
    </div>
  );
}

// ---------- Appointments ----------

type AppointmentDraft = { title: string; date: string; time: string; place: string; notes: string };

function draftFromAppointment(a: HealthAppointmentRow | null, today: string): AppointmentDraft {
  if (!a) return { title: "", date: today, time: "10:00", place: "", notes: "" };
  const local = appointmentLocal(a.starts_at, APP_TIMEZONE);
  return { title: a.title, date: local.date, time: local.time, place: a.place, notes: a.notes };
}

function AppointmentForm({ appointment, today, onDone }: { appointment: HealthAppointmentRow | null; today: string; onDone: () => void }) {
  const app = useApp();
  const [draft, setDraft] = useState<AppointmentDraft>(() => draftFromAppointment(appointment, today));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function set<K extends keyof AppointmentDraft>(key: K, value: AppointmentDraft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
  }

  async function submit() {
    const title = draft.title.trim();
    if (!title) return setError("Name the appointment, like “Dentist check-up”.");
    if (title.length > TITLE_MAX) return setError(`The name is ${TITLE_MAX} characters at most.`);
    if (!isDateKey(draft.date)) return setError("Pick the date from the calendar.");
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time)) return setError("Pick the time, like 10:30.");
    const input: AppointmentInput = {
      id: appointment?.id,
      title,
      starts_at: localToUtcIso(draft.date, draft.time),
      place: draft.place.trim().slice(0, PLACE_MAX),
      notes: draft.notes.trim().slice(0, NOTES_MAX),
      done: appointment?.done ?? false,
    };
    setSaving(true);
    setError(null);
    try {
      await saveAppointment(app.db, app.userId, input);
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
      <Field label="What is it?" error={error && error.includes("Name") ? error : null}>
        {(p) => <input {...p} value={draft.title} maxLength={TITLE_MAX} onChange={(e) => set("title", e.target.value)} className={inputClass} />}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date" error={error && error.includes("date") ? error : null}>
          {(p) => <input {...p} type="date" value={draft.date} onChange={(e) => set("date", e.target.value)} className={`${inputClass} tabular`} />}
        </Field>
        <Field label="Time" error={error && error.includes("time") ? error : null}>
          {(p) => <input {...p} type="time" value={draft.time} onChange={(e) => set("time", e.target.value)} className={`${inputClass} tabular`} />}
        </Field>
      </div>
      <p className="text-sm text-muted">Times are in India time (Asia/Kolkata).</p>
      <Field label="Where" hint="Optional.">
        {(p) => <input {...p} value={draft.place} maxLength={PLACE_MAX} onChange={(e) => set("place", e.target.value)} className={inputClass} />}
      </Field>
      <Field label="Notes">
        {(p) => <textarea {...p} rows={2} value={draft.notes} maxLength={NOTES_MAX} onChange={(e) => set("notes", e.target.value)} className={inputClass} />}
      </Field>
      {error && !["Name", "date", "time"].some((k) => error.includes(k)) ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" block disabled={saving}>
        {saving ? "Saving…" : "Save appointment"}
      </Button>
    </form>
  );
}

export function AppointmentsScreen() {
  const app = useApp();
  const undo = useUndo();
  const today = todayFor(app.profile);
  const on = isModuleOn(app.profile, "health");
  const load = useCallback(() => loadAppointments(app.db, app.userId), [app.db, app.userId]);
  const { data, error, reload } = useLoad(load, app.dataVersion);
  const [sheet, setSheet] = useState<{ open: boolean; appointment: HealthAppointmentRow | null }>({ open: false, appointment: null });
  const [problem, setProblem] = useState<string | null>(null);

  const { upcoming, past } = useMemo(() => {
    const rows = data ?? [];
    const withDate = rows.map((a) => ({ a, date: appointmentLocal(a.starts_at, APP_TIMEZONE).date }));
    return {
      upcoming: withDate
        .filter((x) => !x.a.done && x.date >= today)
        .sort((x, y) => x.a.starts_at.localeCompare(y.a.starts_at))
        .map((x) => x.a),
      past: withDate
        .filter((x) => x.a.done || x.date < today)
        .sort((x, y) => y.a.starts_at.localeCompare(x.a.starts_at))
        .map((x) => x.a),
    };
  }, [data, today]);

  if (!on) return <OffNotice what="Health" />;
  if (error) {
    const explained = explainError(error);
    return <ErrorBlock title={explained.title} fix={explained.fix} onRetry={reload} />;
  }
  if (!data) return <Loading label="Loading appointments…" />;

  async function toggleDone(a: HealthAppointmentRow) {
    setProblem(null);
    try {
      await saveAppointment(app.db, app.userId, { id: a.id, title: a.title, starts_at: a.starts_at, place: a.place, notes: a.notes, done: !a.done });
      app.bumpData();
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  async function remove(a: HealthAppointmentRow) {
    setProblem(null);
    try {
      await setAppointmentDeleted(app.db, a.id, true);
      app.bumpData();
      undo.notify(`${a.title} deleted`, async () => {
        await setAppointmentDeleted(app.db, a.id, false);
        app.bumpData();
      });
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  function row(a: HealthAppointmentRow) {
    const local = appointmentLocal(a.starts_at, APP_TIMEZONE);
    return (
      <li key={a.id} className="flex flex-col gap-2 rounded-2xl bg-surface p-4">
        <div className="flex flex-col gap-1">
          <span className={`font-display text-lg font-semibold ${a.done ? "text-muted line-through" : ""}`}>{a.title}</span>
          <span className="tabular text-sm text-muted">
            {formatDate(local.date)} at {local.time}
            {a.place ? ` · ${a.place}` : ""}
            {a.done ? " · Done" : ""}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => toggleDone(a)}>
            {a.done ? "Reopen" : "Mark done"}
          </Button>
          <Button variant="ghost" onClick={() => setSheet({ open: true, appointment: a })}>
            Edit
          </Button>
          <Button variant="ghost" className="text-danger" onClick={() => remove(a)}>
            Delete
          </Button>
        </div>
      </li>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Link href="/life/health" className="tap inline-flex items-center font-medium underline">
        ← Health
      </Link>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Appointments</h1>
          <p className="text-[15px] text-muted">Doctor, dentist, tests and check-ups. Times are in India time.</p>
        </div>
        <Button variant="primary" onClick={() => setSheet({ open: true, appointment: null })}>
          Add
        </Button>
      </div>

      {problem ? (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      ) : null}

      {upcoming.length === 0 && past.length === 0 ? (
        <EmptyBlock
          title="No appointments yet"
          text="Add the next one, and it will show on the Health page."
          action={
            <Button variant="primary" onClick={() => setSheet({ open: true, appointment: null })}>
              Add an appointment
            </Button>
          }
        />
      ) : null}

      {upcoming.length > 0 ? (
        <section aria-labelledby="upcoming-h" className="flex flex-col gap-3">
          <h2 id="upcoming-h" className="font-display text-xl font-semibold">
            Coming up
          </h2>
          <ul className="flex flex-col gap-3">{upcoming.map(row)}</ul>
        </section>
      ) : null}

      {past.length > 0 ? (
        <section aria-labelledby="past-h" className="flex flex-col gap-3">
          <h2 id="past-h" className="font-display text-xl font-semibold">
            Past and done
          </h2>
          <ul className="flex flex-col gap-3">{past.slice(0, 50).map(row)}</ul>
        </section>
      ) : null}

      <Sheet open={sheet.open} onClose={() => setSheet({ open: false, appointment: null })} title={sheet.appointment ? "Edit appointment" : "Add an appointment"}>
        {sheet.open ? (
          <AppointmentForm key={sheet.appointment?.id ?? "new"} appointment={sheet.appointment} today={today} onDone={() => setSheet({ open: false, appointment: null })} />
        ) : null}
      </Sheet>
    </div>
  );
}
