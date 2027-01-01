"use client";

// The sheets the calendar opens: the event form, the choice of which events a change applies to, and the "More" sheet
// (holidays, export and import). Each one checks nothing that the calendar's own logic does not check again.

import { useRef, useState, type ChangeEvent } from "react";
import { Button, Field, Sheet, areaClass, inputClass } from "@/components/ui";
import { Icon } from "@/components/icons";
import { REMINDER_OPTIONS, REPEAT_OPTIONS, REPEAT_UNIT, validateDraft, type Draft, type DraftField, type EventValue, type RepeatChoice } from "@/lib/calendarForm";
import type { Scope } from "@/lib/calendarWrites";
import { HOLIDAY_SOURCE, HOLIDAY_YEARS } from "@/lib/holidays";

// Monday first, as the weekday numbers in a repeat are (0 = Monday).
const WEEKDAYS = [
  { short: "Mon", long: "Monday" },
  { short: "Tue", long: "Tuesday" },
  { short: "Wed", long: "Wednesday" },
  { short: "Thu", long: "Thursday" },
  { short: "Fri", long: "Friday" },
  { short: "Sat", long: "Saturday" },
  { short: "Sun", long: "Sunday" },
];

// ---------- The event form ----------

export type EventSheetProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  /** The form's starting values. The sheet is re-opened with a new key, so these are read once. */
  draft: Draft;
  /** The person's life areas, from Settings. */
  lifeAreas: readonly string[];
  tz: string;
  saving: boolean;
  /** A failed save, in words, shown above the buttons. */
  saveError: string | null;
  onSave: (value: EventValue) => void;
  /** Present for an existing event. */
  onDelete?: () => void;
};

export function EventSheet(props: EventSheetProps) {
  const { open, onClose, title, lifeAreas, tz, saving, saveError, onSave, onDelete } = props;
  const [form, setForm] = useState<Draft>(props.draft);
  const [problem, setProblem] = useState<{ field: DraftField; error: string } | null>(null);
  const errorFor = (field: DraftField) => (problem?.field === field ? problem.error : null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  function save() {
    const result = validateDraft(form, tz);
    if (!result.ok) {
      setProblem({ field: result.field, error: result.error });
      return;
    }
    setProblem(null);
    onSave(result.value);
  }

  const repeating = form.repeatKind !== "none";
  const unit = repeating && form.repeatKind !== "none" ? REPEAT_UNIT[form.repeatKind] : null;

  function toggleWeekday(day: number) {
    set("repeatWeekdays", form.repeatWeekdays.includes(day) ? form.repeatWeekdays.filter((d) => d !== day) : [...form.repeatWeekdays, day]);
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <div className="flex flex-col gap-2">
          {saveError ? (
            <p role="alert" className="text-[15px] text-danger">
              {saveError}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            {onDelete ? (
              <Button variant="danger" className="ml-auto" onClick={onDelete} disabled={saving}>
                <Icon name="trash" />
                Delete
              </Button>
            ) : null}
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <Field label="Name" error={errorFor("title")}>
          {(p) => <input {...p} className={inputClass} value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="For example Dentist" autoComplete="off" />}
        </Field>

        <label className="flex min-h-12 items-center justify-between gap-3">
          <span className="text-[16px] font-medium">All day</span>
          <input type="checkbox" role="switch" className="h-6 w-6 accent-work" checked={form.allDay} onChange={(e) => set("allDay", e.target.checked)} />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Start date" error={errorFor("startDate")}>
            {(p) => <input {...p} type="date" className={inputClass} value={form.startDate} onChange={(e) => set("startDate", e.target.value)} />}
          </Field>
          {form.allDay ? null : (
            <Field label="Start time" error={errorFor("startTime")}>
              {(p) => <input {...p} type="time" className={inputClass} value={form.startTime} onChange={(e) => set("startTime", e.target.value)} />}
            </Field>
          )}
          <Field label="End date" error={errorFor("endDate")}>
            {(p) => <input {...p} type="date" className={inputClass} value={form.endDate} onChange={(e) => set("endDate", e.target.value)} />}
          </Field>
          {form.allDay ? null : (
            <Field label="End time" error={errorFor("endTime")}>
              {(p) => <input {...p} type="time" className={inputClass} value={form.endTime} onChange={(e) => set("endTime", e.target.value)} />}
            </Field>
          )}
        </div>

        <Field label="Repeat" error={errorFor("repeatKind")}>
          {(p) => (
            <select {...p} className={inputClass} value={form.repeatKind} onChange={(e) => set("repeatKind", e.target.value as RepeatChoice)}>
              {REPEAT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          )}
        </Field>

        {repeating && unit ? (
          <>
            <Field label="Repeat every" error={errorFor("repeatInterval")} hint={`Number of ${unit.many} between two events`}>
              {(p) => (
                <input {...p} inputMode="numeric" className={inputClass} value={form.repeatInterval} onChange={(e) => set("repeatInterval", e.target.value)} />
              )}
            </Field>
            {form.repeatKind === "weekly" ? (
              <div className="flex flex-col gap-2">
                <p className="text-[15px] font-medium">On these days</p>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Days of the week">
                  {WEEKDAYS.map((name, day) => {
                    const on = form.repeatWeekdays.includes(day);
                    return (
                      <button
                        key={name.short}
                        type="button"
                        aria-label={name.long}
                        aria-pressed={on}
                        onClick={() => toggleWeekday(day)}
                        className={`tap min-h-11 min-w-11 rounded-full px-3 text-[15px] font-semibold ${on ? "bg-accent text-on-accent" : "bg-surface-2 text-fg"}`}
                      >
                        {name.short}
                      </button>
                    );
                  })}
                </div>
                {errorFor("repeatWeekdays") ? (
                  <p role="alert" className="text-sm text-danger">
                    {errorFor("repeatWeekdays")}
                  </p>
                ) : null}
              </div>
            ) : null}
            <Field label="Repeat until" error={errorFor("repeatUntil")} hint="Leave empty to repeat with no end.">
              {(p) => <input {...p} type="date" className={inputClass} value={form.repeatUntil} onChange={(e) => set("repeatUntil", e.target.value)} />}
            </Field>
          </>
        ) : null}

        <Field label="Reminder" error={errorFor("reminder")}>
          {(p) => (
            <select {...p} className={inputClass} value={form.reminder} onChange={(e) => set("reminder", e.target.value)}>
              <option value="">No reminder</option>
              {REMINDER_OPTIONS.map((option) => (
                <option key={option.minutes} value={String(option.minutes)}>
                  {option.label}
                </option>
              ))}
            </select>
          )}
        </Field>

        <Field label="Life area" hint="The colour of the event comes from its life area.">
          {(p) => (
            <select {...p} className={inputClass} value={form.lifeArea} onChange={(e) => set("lifeArea", e.target.value)}>
              <option value="">No life area</option>
              {lifeAreas.map((area) => (
                <option key={area} value={area}>
                  {area}
                </option>
              ))}
            </select>
          )}
        </Field>

        <Field label="Place" error={errorFor("place")}>
          {(p) => <input {...p} className={inputClass} value={form.place} onChange={(e) => set("place", e.target.value)} placeholder="Optional" />}
        </Field>

        <Field label="Notes" error={errorFor("notes")}>
          {(p) => <textarea {...p} rows={4} className={areaClass} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Optional" />}
        </Field>
      </div>
    </Sheet>
  );
}

// ---------- Which events a change applies to ----------

export type ScopeSheetProps = {
  open: boolean;
  onClose: () => void;
  intent: "edit" | "move" | "delete";
  /** True when the repeat was changed. A change of repeat cannot apply to one event only. */
  thisDisabled: boolean;
  onPick: (scope: Scope) => void;
};

const SCOPE_TITLE: Record<ScopeSheetProps["intent"], string> = {
  edit: "Save changes to which events?",
  move: "Move which events?",
  delete: "Delete which events?",
};

export function ScopeSheet({ open, onClose, intent, thisDisabled, onPick }: ScopeSheetProps) {
  const options: ReadonlyArray<{ scope: Scope; label: string; disabled: boolean }> = [
    { scope: "this", label: "This event", disabled: thisDisabled },
    { scope: "thisAndLater", label: "This and following events", disabled: false },
    { scope: "all", label: "All events", disabled: false },
  ];
  return (
    <Sheet open={open} onClose={onClose} title={SCOPE_TITLE[intent]}>
      <div className="flex flex-col gap-3">
        {options.map((option) => (
          <div key={option.scope} className="flex flex-col gap-1">
            <Button block variant="secondary" disabled={option.disabled} onClick={() => onPick(option.scope)}>
              {option.label}
            </Button>
            {option.disabled ? <p className="px-2 text-sm text-muted">You changed the repeat, so this cannot apply to one event only.</p> : null}
          </div>
        ))}
      </div>
    </Sheet>
  );
}

// ---------- More: holidays, export and import ----------

export type ImportState = {
  fileName: string;
  rows: number;
  alreadyHere: number;
  warnings: string[];
  error: string | null;
};

export type MoreSheetProps = {
  open: boolean;
  onClose: () => void;
  showHolidays: boolean;
  onToggleHolidays: (on: boolean) => void;
  holidaysBusy: boolean;
  onExport: () => void;
  exporting: boolean;
  onPickFile: (file: File) => void;
  importState: ImportState | null;
  onImport: () => void;
  importing: boolean;
};

export function MoreSheet(props: MoreSheetProps) {
  const { open, onClose, showHolidays, onToggleHolidays, holidaysBusy, onExport, exporting, onPickFile, importState, onImport, importing } = props;
  const fileInput = useRef<HTMLInputElement>(null);

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) onPickFile(file);
  }

  return (
    <Sheet open={open} onClose={onClose} title="Calendar settings">
      <div className="flex flex-col gap-7">
        <section className="flex flex-col gap-2">
          <label className="flex min-h-12 items-center justify-between gap-3">
            <span className="flex flex-col">
              <span className="text-[16px] font-medium">Show public holidays</span>
              <span className="text-[14px] text-muted">
                Central government holidays for Delhi, for {HOLIDAY_YEARS.join(" and ")}. {HOLIDAY_SOURCE}
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="h-6 w-6 shrink-0 accent-work"
              checked={showHolidays}
              disabled={holidaysBusy}
              onChange={(e) => onToggleHolidays(e.target.checked)}
            />
          </label>
        </section>

        <section className="flex flex-col gap-3">
          <h3 className="font-display text-lg font-semibold">Export</h3>
          <p className="text-[15px] text-muted">Download your events as an .ics file. Most calendar apps can open it.</p>
          <div>
            <Button variant="secondary" onClick={onExport} disabled={exporting}>
              <Icon name="download" />
              {exporting ? "Preparing…" : "Download .ics file"}
            </Button>
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h3 className="font-display text-lg font-semibold">Import</h3>
          <p className="text-[15px] text-muted">Add events from an .ics file. Events already here are not added twice.</p>
          <input ref={fileInput} type="file" accept=".ics,text/calendar" className="sr-only" tabIndex={-1} aria-hidden onChange={pick} />
          <div>
            <Button variant="secondary" onClick={() => fileInput.current?.click()}>
              <Icon name="upload" />
              Choose an .ics file
            </Button>
          </div>
          {importState ? (
            <div className="flex flex-col gap-2 rounded-2xl bg-surface p-4">
              <p className="text-[15px] font-medium">{importState.fileName}</p>
              {importState.error ? (
                <p role="alert" className="text-[15px] text-danger">
                  {importState.error}
                </p>
              ) : (
                <>
                  <p className="text-[15px]">
                    {importState.rows === 0 ? "No new events to add." : `${importState.rows} ${importState.rows === 1 ? "event" : "events"} will be added.`}{" "}
                    {importState.alreadyHere > 0 ? `${importState.alreadyHere} already in your calendar, left as they are.` : ""}
                  </p>
                  {importState.warnings.length > 0 ? (
                    <ul className="list-disc pl-5 text-[14px] text-muted">
                      {importState.warnings.slice(0, 8).map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  ) : null}
                  <div>
                    <Button variant="primary" onClick={onImport} disabled={importing || importState.rows === 0}>
                      {importing ? "Adding…" : `Add ${importState.rows} ${importState.rows === 1 ? "event" : "events"}`}
                    </Button>
                  </div>
                </>
              )}
            </div>
          ) : null}
        </section>
      </div>
    </Sheet>
  );
}
