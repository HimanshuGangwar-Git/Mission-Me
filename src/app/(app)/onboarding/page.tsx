"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/components/AppProvider";
import { Button, Field, inputClass } from "@/components/ui";
import { createHabit, updateProfile } from "@/lib/db/data";
import { parseRupeesToPaise } from "@/lib/money";
import { parseTimeToMinutes } from "@/lib/time";

const LIFE_AREAS = ["Work", "Money", "Health", "Personal"];
const MODULE_OPTIONS = [
  { key: "money", label: "Money" },
  { key: "health", label: "Health" },
  { key: "work", label: "Work" },
  { key: "habits", label: "Habits" },
] as const;
const STARTER_HABITS = ["Drink water", "Move for 20 minutes", "Read 10 pages"];

export default function OnboardingPage() {
  const app = useApp();
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [name, setName] = useState(app.profile.display_name);
  const [wake, setWake] = useState(app.profile.wake_time?.slice(0, 5) ?? "07:00");
  const [sleep, setSleep] = useState(app.profile.sleep_time?.slice(0, 5) ?? "23:00");
  const [debrief, setDebrief] = useState(app.profile.debrief_time.slice(0, 5));
  const [areas, setAreas] = useState<string[]>(app.profile.life_areas.length ? app.profile.life_areas : LIFE_AREAS);
  const [modulesOn, setModulesOn] = useState<string[]>(
    MODULE_OPTIONS.map((m) => m.key).filter((k) => !app.profile.disabled_modules.includes(k)),
  );
  const [habits, setHabits] = useState<string[]>(STARTER_HABITS);
  const [income, setIncome] = useState("");
  const [savings, setSavings] = useState("");
  const [bills, setBills] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  function validateStep(): string | null {
    if (step === 1) {
      if (!name.trim()) return "Add your name so the app can greet you.";
      if (parseTimeToMinutes(wake) === null || parseTimeToMinutes(sleep) === null || parseTimeToMinutes(debrief) === null) return "Times must look like 07:00.";
    }
    if (step === 2 && areas.length === 0) return "Pick at least one life area.";
    if (step === 3 && habits.filter((h) => h.trim()).length !== 3) return "Name all three starter habits, or edit them.";
    if (step === 4) {
      for (const v of [income, savings, bills]) {
        if (v.trim() && parseRupeesToPaise(v) === null) return "Enter money in rupees, for example 50000.";
      }
    }
    return null;
  }

  async function finish(skipMoney: boolean) {
    setError(null);
    const money = skipMoney
      ? { monthly_income_paise: null, savings_target_paise: 0, fixed_bills_paise: 0 }
      : {
          monthly_income_paise: income.trim() ? parseRupeesToPaise(income) : null,
          savings_target_paise: savings.trim() ? (parseRupeesToPaise(savings) ?? 0) : 0,
          fixed_bills_paise: bills.trim() ? (parseRupeesToPaise(bills) ?? 0) : 0,
        };
    const disabled = MODULE_OPTIONS.map((m) => m.key).filter((k) => !modulesOn.includes(k));
    setSaving(true);
    try {
      await updateProfile(app.db, app.userId, {
        display_name: name.trim(),
        wake_time: wake,
        sleep_time: sleep,
        debrief_time: debrief,
        life_areas: areas,
        disabled_modules: disabled,
        onboarded_at: new Date().toISOString(),
        ...money,
      });
      for (const h of habits.map((x) => x.trim()).filter(Boolean)) {
        await createHabit(app.db, app.userId, h, "daily");
      }
      await app.refreshProfile();
      app.bumpData();
      router.replace("/");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  const next = () => {
    const problem = validateStep();
    setError(problem);
    if (!problem) setStep((s) => s + 1);
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 px-5 pb-10 pt-[calc(env(safe-area-inset-top)+24px)]">
      <div>
        <p className="text-sm text-muted">Step {step} of 4</p>
        <h1 className="font-display text-3xl font-semibold">
          {step === 1 ? "Let's set up your day" : step === 2 ? "What do you want to track?" : step === 3 ? "Three starter habits" : "Money, if you want it"}
        </h1>
        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface-2" aria-hidden>
          <div className="h-full rounded-full bg-marigold transition-all" style={{ width: `${(step / 4) * 100}%` }} />
        </div>
      </div>

      {error ? <p role="alert" className="rounded-xl bg-surface-2 p-3 text-danger">{error}</p> : null}

      {step === 1 ? (
        <div className="flex flex-col gap-4">
          <Field label="Your name">
            {(p) => <input {...p} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" />}
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Wake-up time">
              {(p) => <input {...p} type="time" className={inputClass} value={wake} onChange={(e) => setWake(e.target.value)} />}
            </Field>
            <Field label="Sleep time">
              {(p) => <input {...p} type="time" className={inputClass} value={sleep} onChange={(e) => setSleep(e.target.value)} />}
            </Field>
          </div>
          <Field label="Debrief time" hint="The debrief card appears at this time each evening.">
            {(p) => <input {...p} type="time" className={inputClass} value={debrief} onChange={(e) => setDebrief(e.target.value)} />}
          </Field>
          <p className="text-sm text-muted">Your day ends at 3:00 am, so late-night work counts for the day before.</p>
        </div>
      ) : null}

      {step === 2 ? (
        <div className="flex flex-col gap-5">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-[15px] font-medium">Life areas</legend>
            {LIFE_AREAS.map((a) => (
              <label key={a} className="tap flex items-center gap-3 rounded-xl bg-surface px-4 py-2">
                <input type="checkbox" className="h-5 w-5 accent-[var(--marigold)]" checked={areas.includes(a)} onChange={() => setAreas((v) => toggle(v, a))} />
                {a}
              </label>
            ))}
          </fieldset>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-[15px] font-medium">Modules</legend>
            {MODULE_OPTIONS.map((m) => (
              <label key={m.key} className="tap flex items-center gap-3 rounded-xl bg-surface px-4 py-2">
                <input type="checkbox" className="h-5 w-5 accent-[var(--marigold)]" checked={modulesOn.includes(m.key)} onChange={() => setModulesOn((v) => toggle(v, m.key))} />
                {m.label}
              </label>
            ))}
            <p className="text-sm text-muted">You can switch any module off later in Settings.</p>
          </fieldset>
        </div>
      ) : null}

      {step === 3 ? (
        <div className="flex flex-col gap-4">
          <p className="text-[15px] text-muted">These are suggestions. Change them to what you want to build.</p>
          {habits.map((h, i) => (
            <Field key={i} label={`Habit ${i + 1}`}>
              {(p) => (
                <input
                  {...p}
                  className={inputClass}
                  value={h}
                  onChange={(e) => setHabits((list) => list.map((x, j) => (j === i ? e.target.value : x)))}
                />
              )}
            </Field>
          ))}
        </div>
      ) : null}

      {step === 4 ? (
        <div className="flex flex-col gap-4">
          <p className="text-[15px] text-muted">Optional. Leave these empty to skip. Safe to spend will appear once income is set.</p>
          <Field label="Monthly income (₹)">
            {(p) => <input {...p} inputMode="decimal" className={`${inputClass} tabular`} value={income} onChange={(e) => setIncome(e.target.value)} />}
          </Field>
          <Field label="Monthly savings target (₹)">
            {(p) => <input {...p} inputMode="decimal" className={`${inputClass} tabular`} value={savings} onChange={(e) => setSavings(e.target.value)} />}
          </Field>
          <Field label="Fixed bills each month, total (₹)" hint="Rent, EMIs and subscriptions added together.">
            {(p) => <input {...p} inputMode="decimal" className={`${inputClass} tabular`} value={bills} onChange={(e) => setBills(e.target.value)} />}
          </Field>
        </div>
      ) : null}

      <div className="mt-auto flex flex-col gap-2 pt-4">
        {step < 4 ? (
          <Button variant="primary" block onClick={next}>
            Continue
          </Button>
        ) : (
          <>
            <Button variant="primary" block onClick={() => finish(false)} disabled={saving}>
              {saving ? "Saving…" : "Start my day"}
            </Button>
            <Button variant="ghost" block onClick={() => finish(true)} disabled={saving}>
              Skip money for now
            </Button>
          </>
        )}
        {step > 1 ? (
          <Button variant="ghost" block onClick={() => setStep((s) => s - 1)}>
            Back
          </Button>
        ) : null}
      </div>
    </main>
  );
}
