"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { Screen } from "@/components/Screen";
import { Button, EmptyBlock, ErrorBlock, Field, Loading, inputClass, useUndo } from "@/components/ui";
import { useLoad } from "@/components/useLoad";
import { readParam, useMounted } from "@/components/useClientValue";
import { journalPhotoUrl, loadJournal, saveJournalEntry, setEntryDeleted } from "@/lib/db/journal";
import { describeError, explainError } from "@/lib/errors";
import { JOURNAL_PHOTO, fileProblem } from "@/lib/files";
import { JOURNAL_LIMITS, cleanBody, cleanGratitude, entryMatches, entryPreview, isEntryEmpty, promptFor, sortEntriesNewestFirst } from "@/lib/journal";
import { addDays, formatDate, isDateKey } from "@/lib/time";
import { isModuleOn, todayFor } from "@/lib/today";

const LIST_LIMIT = 60;

export function JournalScreen() {
  const app = useApp();
  const undo = useUndo();
  const today = todayFor(app.profile);
  const on = isModuleOn(app.profile, "journal");

  const load = useCallback(() => loadJournal(app.db, app.userId), [app.db, app.userId]);
  const { data: entries, error, reload } = useLoad(load, app.dataVersion);

  const mounted = useMounted();
  const [chosenDate, setDate] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [promptSkips, setPromptSkips] = useState(0);
  const [body, setBody] = useState("");
  const [gratitude, setGratitude] = useState<string[]>(["", "", ""]);
  const [kept, setKept] = useState<string[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const hydratedKey = useRef<string | null>(null);

  // A search result links to ?date=YYYY-MM-DD. Without it, the journal opens on today.
  const fromUrl = mounted ? readParam("date") : null;
  const date = chosenDate ?? (mounted ? (fromUrl && isDateKey(fromUrl) && fromUrl <= today ? fromUrl : today) : null);

  const entry = useMemo(() => (date && entries ? (entries.find((e) => e.entry_date === date) ?? null) : null), [date, entries]);
  const entryKey = date ? `${date}|${entry?.id ?? "-"}|${entry?.updated_at ?? "-"}` : null;

  // Fill the form from the saved entry when the day or the saved entry changes. Typing that is not saved yet is kept.
  useEffect(() => {
    if (!date || entryKey === null || hydratedKey.current === entryKey || dirty) return;
    hydratedKey.current = entryKey;
    setPrompt(entry?.prompt || promptFor(date, 0));
    setPromptSkips(0);
    setBody(entry?.body ?? "");
    setGratitude([...(entry?.gratitude ?? []), "", "", ""].slice(0, JOURNAL_LIMITS.gratitudeItems));
    setKept(entry?.photo_paths ?? []);
    setRemoved([]);
    setFiles([]);
    setFormError(null);
  }, [date, entry, entryKey, dirty]);

  // Links to the saved photos. They are signed for five minutes, so they are fetched when the page shows them.
  useEffect(() => {
    const missing = kept.filter((path) => !photoUrls[path]);
    if (missing.length === 0) return;
    let cancelled = false;
    Promise.all(missing.map(async (path) => [path, await journalPhotoUrl(app.db, path)] as const))
      .then((pairs) => {
        if (!cancelled) setPhotoUrls((urls) => ({ ...urls, ...Object.fromEntries(pairs) }));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [app.db, kept, photoUrls]);

  // Preview links for photos chosen but not saved yet. They are released when the list changes.
  const previewUrls = useMemo(() => files.map((file) => URL.createObjectURL(file)), [files]);
  useEffect(() => () => previewUrls.forEach((url) => URL.revokeObjectURL(url)), [previewUrls]);

  const list = useMemo(() => sortEntriesNewestFirst(entries ?? []).filter((e) => entryMatches(e, query.trim())), [entries, query]);

  if (!on) {
    return (
      <Screen title="Journal">
        <EmptyBlock
          title="Journal is switched off"
          text="Switch it on in Settings to use it."
          action={
            <Link href="/settings" className="font-semibold underline">
              Open Settings
            </Link>
          }
        />
      </Screen>
    );
  }
  if (error) {
    const explained = explainError(error);
    return (
      <Screen title="Journal">
        <ErrorBlock title={explained.title} fix={explained.fix} onRetry={reload} />
      </Screen>
    );
  }
  if (!entries || !date)
    return (
      <Screen title="Journal">
        <Loading label="Loading your journal…" />
      </Screen>
    );

  function changeDay(next: string) {
    if (next === date) return;
    if (dirty && !window.confirm("Leave this day without saving? Your changes will be lost.")) return;
    setDirty(false);
    hydratedKey.current = null;
    setDate(next);
  }

  function anotherPrompt() {
    if (!date) return;
    const next = promptSkips + 1;
    setPromptSkips(next);
    setPrompt(promptFor(date, next));
    setDirty(true);
  }

  function addFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    const incoming = Array.from(list);
    const room = JOURNAL_LIMITS.photos - kept.length - files.length;
    if (incoming.length > room) {
      setFormError(`A day can hold up to ${JOURNAL_LIMITS.photos} photos. Remove one to add more.`);
      return;
    }
    for (const file of incoming) {
      const problem = fileProblem(file, JOURNAL_PHOTO);
      if (problem) {
        setFormError(problem);
        return;
      }
    }
    setFormError(null);
    setFiles((current) => [...current, ...incoming]);
    setDirty(true);
  }

  function removeSavedPhoto(path: string) {
    setKept((current) => current.filter((p) => p !== path));
    setRemoved((current) => [...current, path]);
    setDirty(true);
  }

  function removeNewFile(index: number) {
    setFiles((current) => current.filter((_, i) => i !== index));
    setDirty(true);
  }

  async function save() {
    if (!date) return;
    const text = cleanBody(body);
    const thoughts = cleanGratitude(gratitude);
    if (isEntryEmpty({ body: text, gratitude: thoughts, photo_paths: [...kept, ...files.map((f) => f.name)] })) {
      setFormError("Write something, add a gratitude or a photo, then save. To remove this day's entry, use Delete entry.");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const saved = await saveJournalEntry(app.db, app.userId, { entry_date: date, prompt, body: text, gratitude: thoughts }, kept, files, removed);
      setKept(saved);
      setRemoved([]);
      setFiles([]);
      setDirty(false);
      app.bumpData();
      undo.feedback("Journal saved");
    } catch (e) {
      setFormError(describeError(e));
    } finally {
      setSaving(false);
    }
  }

  async function deleteEntry() {
    if (!entry) return;
    setFormError(null);
    try {
      await setEntryDeleted(app.db, entry.id, true);
      setDirty(false);
      app.bumpData();
      undo.notify("Entry deleted", async () => {
        await setEntryDeleted(app.db, entry.id, false);
        app.bumpData();
      });
    } catch (e) {
      setFormError(describeError(e));
    }
  }

  const photoCount = kept.length + files.length;
  const isToday = date === today;

  return (
    <Screen title="Journal">

      <section aria-labelledby="entry-h" className="flex flex-col gap-4 rounded-2xl bg-surface p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" aria-label="Previous day" className="px-4" onClick={() => changeDay(addDays(date, -1))}>
            ‹
          </Button>
          <label htmlFor="journal-date" className="sr-only">
            Entry date
          </label>
          <input
            id="journal-date"
            type="date"
            max={today}
            value={date}
            onChange={(e) => {
              if (isDateKey(e.target.value)) changeDay(e.target.value);
            }}
            className={`${inputClass} tabular w-auto min-w-[10.5rem] flex-1`}
          />
          <Button variant="secondary" aria-label="Next day" className="px-4" disabled={date >= today} onClick={() => changeDay(addDays(date, 1))}>
            ›
          </Button>
          {!isToday ? (
            <Button variant="ghost" onClick={() => changeDay(today)}>
              Today
            </Button>
          ) : null}
        </div>

        <h2 id="entry-h" className="font-display text-xl font-semibold">
          Entry for {formatDate(date)}
        </h2>

        <div className="flex flex-col gap-2 rounded-xl bg-surface-2 p-4">
          <p className="text-[15px]">{prompt}</p>
          <div>
            <Button variant="ghost" className="-ml-2 px-2" onClick={anotherPrompt}>
              Another prompt
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="journal-body" className="text-[15px] font-medium">
            Write
          </label>
          <textarea
            id="journal-body"
            ref={bodyRef}
            rows={7}
            maxLength={JOURNAL_LIMITS.body}
            value={body}
            aria-describedby="journal-body-count"
            placeholder="A few honest lines are enough."
            onChange={(e) => {
              setBody(e.target.value);
              setDirty(true);
            }}
            className={`${inputClass} min-h-40 leading-relaxed`}
          />
          <p id="journal-body-count" className="tabular text-right text-sm text-muted">
            {body.length} / {JOURNAL_LIMITS.body}
          </p>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="text-[15px] font-medium">Three things you are grateful for</legend>
          {gratitude.map((value, i) => (
            <div key={i}>
              <label htmlFor={`gratitude-${i}`} className="sr-only">
                Gratitude {i + 1}
              </label>
              <input
                id={`gratitude-${i}`}
                value={value}
                maxLength={JOURNAL_LIMITS.gratitudeEach}
                placeholder={["A small thing that went well", "Someone who helped", "Something about the day"][i] ?? "Something good"}
                onChange={(e) => {
                  const next = [...gratitude];
                  next[i] = e.target.value;
                  setGratitude(next);
                  setDirty(true);
                }}
                className={inputClass}
              />
            </div>
          ))}
        </fieldset>

        <div className="flex flex-col gap-2">
          <label htmlFor="journal-photos-input" className="text-[15px] font-medium">
            Photos ({photoCount} of {JOURNAL_LIMITS.photos})
          </label>
          {photoCount < JOURNAL_LIMITS.photos ? (
            <input
              id="journal-photos-input"
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                addFiles(e.currentTarget.files);
                e.currentTarget.value = "";
              }}
              className="tap w-full text-[15px] file:mr-3 file:h-11 file:rounded-xl file:border-0 file:bg-surface-2 file:px-4 file:font-medium file:text-fg"
            />
          ) : (
            <p className="text-sm text-muted">Remove a photo to add another.</p>
          )}
          <p className="text-sm text-muted">Photos are saved when you save the entry. JPEG, PNG or WebP, up to 5 MB each.</p>
          {photoCount > 0 ? (
            <ul className="grid grid-cols-2 gap-3">
              {kept.map((path, i) => (
                <li key={path} className="flex flex-col gap-2 rounded-xl bg-surface-2 p-2">
                  {photoUrls[path] ? (
                    // The link is private and short-lived, so it cannot go through the image optimiser.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={photoUrls[path]} alt={`Saved photo ${i + 1} for this day`} className="h-32 w-full rounded-lg object-cover" />
                  ) : (
                    <div role="img" aria-label="Photo loading" className="h-32 w-full animate-pulse rounded-lg bg-surface" />
                  )}
                  <Button variant="secondary" onClick={() => removeSavedPhoto(path)} aria-label={`Remove saved photo ${i + 1}`}>
                    Remove
                  </Button>
                </li>
              ))}
              {previewUrls.map((url, i) => (
                <li key={`new-${i}`} className="flex flex-col gap-2 rounded-xl bg-surface-2 p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt={`New photo ${i + 1}, not saved yet`} className="h-32 w-full rounded-lg object-cover" />
                  <Button variant="secondary" onClick={() => removeNewFile(i)} aria-label={`Remove new photo ${i + 1}`}>
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        {formError ? (
          <p role="alert" className="text-sm text-danger">
            {formError}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save entry"}
          </Button>
          {dirty ? (
            <span role="status" className="text-sm text-muted">
              Unsaved changes
            </span>
          ) : null}
          {entry ? (
            <Button variant="ghost" className="ml-auto text-danger" onClick={deleteEntry}>
              Delete entry
            </Button>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="past-h" className="flex flex-col gap-3">
        <h2 id="past-h" className="font-display text-xl font-semibold">
          Past entries
        </h2>
        {entries.length === 0 ? (
          <EmptyBlock
            title="No entries yet"
            text="Write a few lines about today. A prompt is there if you get stuck."
            action={
              <Button
                variant="primary"
                onClick={() => {
                  changeDay(today);
                  bodyRef.current?.focus();
                }}
              >
                Write today&apos;s entry
              </Button>
            }
          />
        ) : (
          <>
            <Field label="Search your entries">
              {(p) => <input {...p} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="A word or a name" className={inputClass} />}
            </Field>
            {list.length === 0 ? (
              <p className="text-[15px] text-muted">No entries match &ldquo;{query.trim()}&rdquo;.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {list.slice(0, LIST_LIMIT).map((e) => (
                  <li key={e.id}>
                    <button
                      onClick={() => {
                        changeDay(e.entry_date);
                        window.scrollTo({ top: 0 });
                      }}
                      aria-current={e.entry_date === date ? "true" : undefined}
                      className="tap flex w-full flex-col gap-1 rounded-xl bg-surface px-4 py-3 text-left hover:bg-surface-2"
                    >
                      <span className="font-semibold">{formatDate(e.entry_date)}</span>
                      <span className="text-[15px] text-muted">
                        {entryPreview(e.body) || (e.photo_paths.length > 0 ? `${e.photo_paths.length} photo${e.photo_paths.length === 1 ? "" : "s"}` : "Gratitude only")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {list.length > LIST_LIMIT ? (
              <p className="text-sm text-muted">
                Showing the newest {LIST_LIMIT} of {list.length}. Search to find older entries.
              </p>
            ) : null}
          </>
        )}
      </section>
    </Screen>
  );
}
