"use client";

// The Calendar screen. It loads the days on screen, shows them as month, week or day, and turns what the person does
// (add, edit, move, delete, import) into planned changes (calendarWrites) that are written and can be undone for 5 seconds.
// A written change shows at once from an overlay, until the next load brings the same rows from the database.

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/components/AppProvider";
import { Screen } from "@/components/Screen";
import { Icon } from "@/components/icons";
import { Button, EmptyBlock, ErrorBlock, Loading, useUndo } from "@/components/ui";
import { useLoad } from "@/components/useLoad";
import { loadCalendarEvents, loadCalendarExceptions, loadCalendarUids, loadCalendarWindow, insertImportedEvents, writeCalendarChange, type CalendarWindow } from "@/lib/db/calendar";
import { newId, updateProfile } from "@/lib/db/data";
import { blockOnDay, buildCalendarItems, type CalendarItem } from "@/lib/calendarItems";
import { draftAt, draftFromEvent, type Draft, type EventValue } from "@/lib/calendarForm";
import { CALENDAR_VIEWS, VIEW_LABEL, daysOfView, shiftAnchor, viewRange, viewTitle, type CalendarView, type Cursor, type ViewRange } from "@/lib/calendarView";
import { mergeChanges, planCreate, planDelete, planEdit, planMove, repeatDiffers, replaceById, type ChangeSet, type Plan, type PlanContext, type PlanResult, type Scope } from "@/lib/calendarWrites";
import { calendarToIcs, planIcsImport } from "@/lib/calendarIcs";
import { DEFAULT_TIMEZONE } from "@/lib/calendarRules";
import { localToUtc, startOfDayUtc } from "@/lib/calendarTime";
import { download } from "@/lib/export";
import { describeError, explainError } from "@/lib/errors";
import { addDays, minutesToTime } from "@/lib/time";
import { todayFor } from "@/lib/today";
import type { CalendarEventRow } from "@/lib/types";
import { MonthView } from "./MonthView";
import { TimeGrid } from "./TimeGrid";
import { EventSheet, MoreSheet, ScopeSheet, type ImportState } from "./EventSheets";

type Loaded = CalendarWindow & { range: ViewRange };

type SheetState =
  | { kind: "none" }
  | { kind: "event"; title: string; draft: Draft; base: CalendarEventRow | null; occurrenceStart: string | null }
  | {
      kind: "scope";
      intent: "edit" | "move" | "delete";
      base: CalendarEventRow;
      occurrenceStart: string;
      value: EventValue | null;
      move: { startsAt: string; endsAt: string } | null;
      repeatChanged: boolean;
    }
  | { kind: "more" };

type Overlay = { base: Loaded; change: ChangeSet };

type PendingImport = { state: ImportState; rows: CalendarEventRow[] };

const EMPTY_CHANGE: ChangeSet = { events: [], exceptions: [] };
const DAY_MINUTES = 1440;
const IMPORT_LIMIT_BYTES = 2_000_000;
const NEW_EVENT_MINUTES = 9 * 60;

/** The instant of a minute count on a local date. 1440 is local midnight at the end of that date. */
function instantAt(day: string, minutes: number, tz: string): string | null {
  if (minutes >= DAY_MINUTES) return localToUtc(addDays(day, 1), "00:00", tz);
  return localToUtc(day, minutesToTime(minutes), tz);
}

export function CalendarScreen() {
  const app = useApp();
  const undo = useUndo();
  const router = useRouter();
  const tz = app.profile.timezone || DEFAULT_TIMEZONE;
  const [view, setView] = useState<CalendarView>("week");
  const [anchor, setAnchor] = useState(() => todayFor(app.profile));
  const [cursor, setCursor] = useState<Cursor>(() => ({ date: todayFor(app.profile), minutes: NEW_EVENT_MINUTES }));
  const [sheet, setSheet] = useState<SheetState>({ kind: "none" });
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [holidaysBusy, setHolidaysBusy] = useState(false);

  const range = useMemo(() => viewRange(view, anchor), [view, anchor]);
  const days = useMemo(() => daysOfView(view, anchor), [view, anchor]);
  const today = todayFor(app.profile);

  const load = useCallback(async (): Promise<Loaded> => {
    const window = await loadCalendarWindow(app.db, app.userId, range, tz);
    return { ...window, range };
  }, [app.db, app.userId, range, tz]);
  const { data, error, reload } = useLoad(load, app.dataVersion);

  // Only data for the window on screen is shown. While a new window loads, the grid is there but empty.
  const current = data && data.range.from === range.from && data.range.to === range.to ? data : null;
  const shown = useMemo<Loaded | null>(() => {
    if (!current) return null;
    if (!overlay || overlay.base !== data) return current;
    return {
      ...current,
      events: replaceById(current.events, overlay.change.events),
      exceptions: replaceById(current.exceptions, overlay.change.exceptions),
    };
  }, [current, overlay, data]);

  const items = useMemo<CalendarItem[]>(
    () =>
      shown
        ? buildCalendarItems({
            tz,
            from: range.from,
            to: range.to,
            events: shown.events,
            exceptions: shown.exceptions,
            tasks: shown.tasks,
            bills: shown.bills,
            contentItems: shown.contentItems,
            contentVersions: shown.contentVersions,
            showHolidays: app.profile.show_holidays,
          })
        : [],
    [shown, tz, range, app.profile.show_holidays],
  );

  const ctx = (): PlanContext => ({ userId: app.userId, tz, now: new Date().toISOString(), newId });
  const exceptionsNow = () => shown?.exceptions ?? [];
  const eventNow = (id: string) => shown?.events.find((row) => row.id === id && row.deleted_at === null);

  /**
   * Writes a planned change and shows it at once. Returns an error in words, or null when it worked.
   * Undo writes the change's undo rows, for five seconds after it was made.
   */
  async function commit(plan: Plan, message: string): Promise<string | null> {
    const base = data;
    const before = overlay;
    setNotice(null);
    if (base) setOverlay({ base, change: mergeChanges(before && before.base === base ? before.change : EMPTY_CHANGE, plan.next) });
    try {
      await writeCalendarChange(app.db, app.userId, plan.next);
      app.bumpData();
      undo.notify(message, () => revert(plan));
      return null;
    } catch (e) {
      setOverlay(before);
      const explained = explainError(describeError(e));
      const text = `${explained.title} ${explained.fix}`;
      setNotice(text);
      return text;
    }
  }

  async function revert(plan: Plan) {
    const base = data;
    if (base) setOverlay((prev) => ({ base, change: mergeChanges(prev && prev.base === base ? prev.change : EMPTY_CHANGE, plan.undo) }));
    try {
      await writeCalendarChange(app.db, app.userId, plan.undo);
      app.bumpData();
    } catch (e) {
      const explained = explainError(describeError(e));
      setNotice(`Undo did not work. ${explained.title} ${explained.fix}`);
    }
  }

  /** Commits a plan made by one of the planners, or shows why it could not be made. */
  async function commitResult(result: PlanResult, message: string): Promise<string | null> {
    if (!result.ok) {
      setNotice(result.error);
      return result.error;
    }
    return commit(result.plan, message);
  }

  function closeSheet() {
    setSheet({ kind: "none" });
    setSaveError(null);
  }

  function openNew(date: string, minutes: number) {
    setSaveError(null);
    setSheet({ kind: "event", title: "New event", draft: draftAt(date, minutesToTime(minutes)), base: null, occurrenceStart: null });
  }

  function openItem(item: CalendarItem) {
    if (item.readOnly) {
      if (item.href) router.push(item.href);
      else undo.feedback("Public holidays cannot be changed here. Turn them off in settings.");
      return;
    }
    const base = eventNow(item.recordId);
    if (!base || item.occurrenceStart === null) return;
    const end = item.allDay ? startOfDayUtc(addDays(item.lastDay, 1), tz) : item.endsAt;
    setSaveError(null);
    setSheet({
      kind: "event",
      title: "Edit event",
      draft: draftFromEvent(base, { startsAt: item.occurrenceStart, endsAt: end }, tz),
      base,
      occurrenceStart: item.occurrenceStart,
    });
  }

  /** Enter on the grid: opens the timed item under the cursor, or starts a new event there. */
  function enterAt(at: Cursor) {
    const here = items.find((item) => {
      const block = blockOnDay(item, at.date, tz);
      return block !== null && block.start <= at.minutes && at.minutes < block.end;
    });
    if (here) openItem(here);
    else openNew(at.date, at.minutes);
  }

  async function saveEvent(value: EventValue) {
    if (sheet.kind !== "event") return;
    const { base, occurrenceStart } = sheet;
    if (base && base.repeat) {
      setSheet({ kind: "scope", intent: "edit", base, occurrenceStart: occurrenceStart ?? base.starts_at, value, move: null, repeatChanged: repeatDiffers(base, value) });
      return;
    }
    setBusy(true);
    setSaveError(null);
    const result: PlanResult = base
      ? planEdit({ base, occurrenceStart: base.starts_at, scope: "all", value, repeatChanged: repeatDiffers(base, value), exceptions: exceptionsNow() }, ctx())
      : { ok: true, plan: planCreate(value, ctx()) };
    const error = await commitResult(result, base ? "Event saved" : "Event added");
    setBusy(false);
    if (error === null) setSheet({ kind: "none" });
    else setSaveError(error);
  }

  function deleteFromForm() {
    if (sheet.kind !== "event" || !sheet.base) return;
    const { base, occurrenceStart } = sheet;
    if (base.repeat) {
      setSheet({ kind: "scope", intent: "delete", base, occurrenceStart: occurrenceStart ?? base.starts_at, value: null, move: null, repeatChanged: false });
      return;
    }
    setSheet({ kind: "none" });
    void commit(planDelete({ base, occurrenceStart: base.starts_at, scope: "all", exceptions: exceptionsNow() }, ctx()), "Event deleted");
  }

  async function chooseScope(scope: Scope) {
    if (sheet.kind !== "scope") return;
    const chosen = sheet;
    setSheet({ kind: "none" });
    setBusy(true);
    const exceptions = exceptionsNow();
    let result: PlanResult;
    let message: string;
    if (chosen.intent === "delete") {
      result = { ok: true, plan: planDelete({ base: chosen.base, occurrenceStart: chosen.occurrenceStart, scope, exceptions }, ctx()) };
      message = "Event deleted";
    } else if (chosen.intent === "move" && chosen.move) {
      result = planMove({ base: chosen.base, occurrenceStart: chosen.occurrenceStart, scope, exceptions, startsAt: chosen.move.startsAt, endsAt: chosen.move.endsAt }, ctx());
      message = "Event moved";
    } else if (chosen.intent === "edit" && chosen.value) {
      result = planEdit({ base: chosen.base, occurrenceStart: chosen.occurrenceStart, scope, value: chosen.value, repeatChanged: chosen.repeatChanged, exceptions }, ctx());
      message = "Event saved";
    } else {
      setBusy(false);
      return;
    }
    await commitResult(result, message);
    setBusy(false);
  }

  function moveItem(item: CalendarItem, day: string, start: number, end: number) {
    const base = eventNow(item.recordId);
    if (!base || item.occurrenceStart === null) return;
    const startsAt = instantAt(day, start, tz);
    const endsAt = instantAt(day, end, tz);
    if (!startsAt || !endsAt) return;
    if (base.repeat) {
      setSheet({ kind: "scope", intent: "move", base, occurrenceStart: item.occurrenceStart, value: null, move: { startsAt, endsAt }, repeatChanged: false });
      return;
    }
    void commitResult(planMove({ base, occurrenceStart: base.starts_at, scope: "all", exceptions: exceptionsNow(), startsAt, endsAt }, ctx()), "Event moved");
  }

  function go(steps: number) {
    const next = shiftAnchor(view, anchor, steps);
    setAnchor(next);
    setCursor((c) => ({ ...c, date: next }));
  }

  function goToday() {
    setAnchor(today);
    setCursor((c) => ({ ...c, date: today }));
  }

  function changeView(next: CalendarView) {
    setView(next);
    setCursor((c) => ({ ...c, date: anchor }));
  }

  function openDay(date: string) {
    setView("day");
    setAnchor(date);
    setCursor({ date, minutes: NEW_EVENT_MINUTES });
  }

  // ---------- Export, import and holidays ----------

  async function exportIcs() {
    setExporting(true);
    try {
      const [events, exceptions] = await Promise.all([
        loadCalendarEvents(app.db, app.userId, "0001-01-01T00:00:00.000Z", "9999-12-31T00:00:00.000Z"),
        loadCalendarExceptions(app.db, app.userId),
      ]);
      download(`mission-me-calendar-${today}.ics`, calendarToIcs(events, exceptions, { tz, now: new Date(), calendarName: "Mission Me" }), "text/calendar");
    } catch (e) {
      const explained = explainError(describeError(e));
      setNotice(`The calendar could not be exported. ${explained.fix}`);
    } finally {
      setExporting(false);
    }
  }

  async function pickImportFile(file: File) {
    if (file.size > IMPORT_LIMIT_BYTES) {
      setPendingImport({
        state: { fileName: file.name, rows: 0, alreadyHere: 0, warnings: [], error: "This file is larger than 2 MB. Export a smaller calendar, or split it." },
        rows: [],
      });
      return;
    }
    try {
      const text = await file.text();
      const uids = await loadCalendarUids(app.db, app.userId);
      const plan = planIcsImport(text, uids, { tz, userId: app.userId, now: new Date().toISOString(), newId });
      setPendingImport({
        state: { fileName: file.name, rows: plan.rows.length, alreadyHere: plan.alreadyHere, warnings: plan.warnings, error: null },
        rows: plan.rows,
      });
    } catch {
      setPendingImport({
        state: { fileName: file.name, rows: 0, alreadyHere: 0, warnings: [], error: "This file could not be read. Choose an .ics calendar file." },
        rows: [],
      });
    }
  }

  async function confirmImport() {
    if (!pendingImport || pendingImport.rows.length === 0) return;
    setImporting(true);
    try {
      await insertImportedEvents(app.db, app.userId, pendingImport.rows);
      const added = pendingImport.rows.length;
      setPendingImport(null);
      setSheet({ kind: "none" });
      app.bumpData();
      undo.feedback(`Added ${added} ${added === 1 ? "event" : "events"}.`);
    } catch (e) {
      const explained = explainError(describeError(e));
      setPendingImport((prev) => (prev ? { ...prev, state: { ...prev.state, error: `${explained.title} ${explained.fix}` } } : prev));
    } finally {
      setImporting(false);
    }
  }

  async function toggleHolidays(on: boolean) {
    setHolidaysBusy(true);
    try {
      await updateProfile(app.db, app.userId, { show_holidays: on });
      await app.refreshProfile();
      undo.feedback(on ? "Public holidays are shown." : "Public holidays are hidden.");
    } catch (e) {
      const explained = explainError(describeError(e));
      setNotice(`The setting was not saved. ${explained.title} ${explained.fix}`);
    } finally {
      setHolidaysBusy(false);
    }
  }

  const viewWord = VIEW_LABEL[view].toLowerCase();
  const loadFailure = error && !shown ? explainError(error) : null;
  const zoneName = tz === "Asia/Kolkata" ? "India time" : tz;

  return (
    <Screen
      title={viewTitle(view, anchor)}
      subtitle={`All times are in ${zoneName}`}
      wide
      actions={
        <>
          <Button variant="primary" onClick={() => openNew(cursor.date, cursor.minutes)}>
            <Icon name="plus" />
            Add
          </Button>
          <Button variant="secondary" aria-label="Calendar settings" onClick={() => setSheet({ kind: "more" })}>
            <Icon name="more" />
          </Button>
        </>
      }
      top={
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Calendar view" className="inline-flex rounded-full bg-top-quiet p-1">
            {CALENDAR_VIEWS.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={option === view}
                onClick={() => changeView(option)}
                className={`tap min-h-11 rounded-full px-4 text-[15px] font-semibold ${option === view ? "bg-top-active text-top-active-fg" : "text-top-quiet-fg"}`}
              >
                {VIEW_LABEL[option]}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" aria-label={`Previous ${viewWord}`} onClick={() => go(-1)} className="tap grid h-11 w-11 place-items-center rounded-full bg-top-quiet text-top-quiet-fg">
              <Icon name="back" />
            </button>
            <button type="button" onClick={goToday} className="tap min-h-11 rounded-full bg-top-quiet px-4 text-[15px] font-semibold text-top-quiet-fg">
              Today
            </button>
            <button type="button" aria-label={`Next ${viewWord}`} onClick={() => go(1)} className="tap grid h-11 w-11 place-items-center rounded-full bg-top-quiet text-top-quiet-fg">
              <Icon name="chevron" />
            </button>
          </div>
        </div>
      }
    >
      {notice ? (
        <div role="alert" className="rounded-2xl border border-danger/40 bg-surface p-4 text-[15px] text-danger">
          {notice}
        </div>
      ) : null}

      {loadFailure ? <ErrorBlock title={loadFailure.title} fix={loadFailure.fix} onRetry={reload} /> : null}
      {!shown && !loadFailure ? <Loading label="Loading your calendar…" /> : null}

      {shown && view === "month" ? (
        <MonthView
          days={days}
          month={anchor.slice(0, 7)}
          today={today}
          items={items}
          selected={cursor.date}
          tz={tz}
          onSelect={(date) => setCursor((c) => ({ ...c, date }))}
          onOpenDay={openDay}
          onOpen={openItem}
          onAdd={(date) => openNew(date, NEW_EVENT_MINUTES)}
        />
      ) : null}

      {shown && view !== "month" ? (
        <>
          <TimeGrid
            days={days}
            tz={tz}
            today={today}
            items={items}
            cursor={cursor}
            onCursor={setCursor}
            onOpen={openItem}
            onEnter={enterAt}
            onCreate={openNew}
            onMove={moveItem}
            onPickDay={view === "week" ? openDay : undefined}
          />
          {items.length === 0 ? (
            <EmptyBlock
              title={`Nothing in this ${viewWord}`}
              text="Add an event, or import one from an .ics file under settings."
              action={
                <Button variant="primary" onClick={() => openNew(cursor.date, cursor.minutes)}>
                  Add an event
                </Button>
              }
            />
          ) : null}
        </>
      ) : null}

      {sheet.kind === "event" ? (
        <EventSheet
          open
          onClose={closeSheet}
          title={sheet.title}
          draft={sheet.draft}
          lifeAreas={app.profile.life_areas}
          tz={tz}
          saving={busy}
          saveError={saveError}
          onSave={saveEvent}
          onDelete={sheet.base ? deleteFromForm : undefined}
        />
      ) : null}

      {sheet.kind === "scope" ? (
        <ScopeSheet open onClose={closeSheet} intent={sheet.intent} thisDisabled={sheet.repeatChanged} onPick={chooseScope} />
      ) : null}

      {sheet.kind === "more" ? (
        <MoreSheet
          open
          onClose={closeSheet}
          showHolidays={app.profile.show_holidays}
          onToggleHolidays={toggleHolidays}
          holidaysBusy={holidaysBusy}
          onExport={exportIcs}
          exporting={exporting}
          onPickFile={pickImportFile}
          importState={pendingImport?.state ?? null}
          onImport={confirmImport}
          importing={importing}
        />
      ) : null}
    </Screen>
  );
}
