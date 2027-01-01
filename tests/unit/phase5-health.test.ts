import { describe, expect, it } from "vitest";
import {
  appointmentLocal,
  daysUntilAppointment,
  dosesForDay,
  formatCount,
  formatKg,
  formatMinutes,
  healthTrends,
  parseDoseTimes,
  parseMealText,
  parseOptionalMinutes,
  parseSleepHours,
  parseSteps,
  parseWeightKg,
  upcomingAppointments,
} from "@/lib/health/model";
import type { HealthAppointmentRow, HealthDoseLogRow, HealthLogRow, HealthMedicineRow } from "@/lib/types";

const TZ = "Asia/Kolkata";
const TODAY = "2027-01-14";

function log(over: Partial<HealthLogRow>): HealthLogRow {
  return {
    id: over.id ?? `${over.kind ?? "x"}-${over.log_date ?? TODAY}-${Math.random()}`,
    user_id: "u",
    log_date: TODAY,
    kind: "sleep",
    value: null,
    title: "",
    photo_path: null,
    source: "manual",
    deleted_at: null,
    created_at: "2027-01-14T00:00:00Z",
    updated_at: "2027-01-14T00:00:00Z",
    ...over,
  } as HealthLogRow;
}

describe("health: typed input", () => {
  it("turns sleep in hours into minutes and rejects nonsense", () => {
    expect(parseSleepHours("7.5")).toEqual({ ok: true, value: 450 });
    expect(parseSleepHours("25").ok).toBe(false);
    expect(parseSleepHours("-1").ok).toBe(false);
    expect(parseSleepHours("lots").ok).toBe(false);
  });

  it("accepts whole step counts up to the limit", () => {
    expect(parseSteps("8420")).toEqual({ ok: true, value: 8420 });
    expect(parseSteps("-5").ok).toBe(false);
    expect(parseSteps("250000").ok).toBe(false);
  });

  it("stores weight as whole grams, between 1 kg and 300 kg", () => {
    expect(parseWeightKg("68.4")).toEqual({ ok: true, value: 68400 });
    expect(parseWeightKg("0.5").ok).toBe(false);
    expect(parseWeightKg("400").ok).toBe(false);
  });

  it("allows an empty workout duration, and rejects decimals", () => {
    expect(parseOptionalMinutes("")).toEqual({ ok: true, value: null });
    expect(parseOptionalMinutes("30")).toEqual({ ok: true, value: 30 });
    expect(parseOptionalMinutes("30.5").ok).toBe(false);
  });

  it("trims meal text and refuses an empty or over-long one", () => {
    expect(parseMealText("  Dal and rice  ")).toEqual({ ok: true, value: "Dal and rice" });
    expect(parseMealText("   ").ok).toBe(false);
    expect(parseMealText("x".repeat(121)).ok).toBe(false);
  });

  it("reads dose times, sorts them, drops repeats, and refuses bad clock times", () => {
    expect(parseDoseTimes("20:30, 08:00, 08:00")).toEqual({ ok: true, value: ["08:00", "20:30"] });
    expect(parseDoseTimes("")).toEqual({ ok: true, value: [] });
    expect(parseDoseTimes("25:00").ok).toBe(false);
    expect(parseDoseTimes("8am").ok).toBe(false);
    expect(parseDoseTimes(Array.from({ length: 9 }, (_, i) => `0${i}:00`).join(",")).ok).toBe(false);
  });
});

describe("health: plain-language numbers", () => {
  it("formats minutes, kilograms and counts the way the screens show them", () => {
    expect(formatMinutes(440)).toBe("7 h 20 min");
    expect(formatMinutes(60)).toBe("1 h");
    expect(formatMinutes(45)).toBe("45 min");
    expect(formatKg(68400)).toBe("68.4 kg");
    expect(formatCount(8420)).toBe("8,420");
    expect(formatCount(100000)).toBe("1,00,000");
  });
});

describe("health: trends", () => {
  const targets = { sleepMinutes: 480, waterMl: 2500 };

  it("says there is not enough data until three days are logged", () => {
    const lines = healthTrends({
      rows: [log({ kind: "sleep", log_date: "2027-01-14", value: 420 }), log({ kind: "sleep", log_date: "2027-01-13", value: 420 })],
      period: "the last 7 days",
      targets,
    });
    const sleep = lines.find((l) => l.key === "sleep");
    expect(sleep?.hasData).toBe(false);
    expect(sleep?.text).toContain("Not enough data yet");
  });

  it("describes a weight change from the same tenths of a kilogram the screen shows", () => {
    const rows = [
      log({ kind: "weight", log_date: "2027-01-08", value: 68400 }),
      log({ kind: "weight", log_date: "2027-01-14", value: 68000 }),
    ];
    const weight = healthTrends({ rows, period: "the last 7 days", targets }).find((l) => l.key === "weight");
    expect(weight?.hasData).toBe(true);
    expect(weight?.text).toContain("down 0.4 kg");
    expect(weight?.text).toContain("from 68.4 kg to 68.0 kg");
  });

  it("calls a weight that has not changed about the same, even when the readings differ slightly", () => {
    const rows = [
      log({ kind: "weight", log_date: "2027-01-08", value: 68400 }),
      log({ kind: "weight", log_date: "2027-01-14", value: 68420 }),
    ];
    const weight = healthTrends({ rows, period: "the last 7 days", targets }).find((l) => l.key === "weight");
    expect(weight?.text).toContain("about the same");
  });
});

describe("health: medicine doses for a day", () => {
  const medicines: HealthMedicineRow[] = [
    { id: "m1", name: "Vitamin D", dose: "1 tablet", times: ["08:00:00", "21:00:00"], notes: "", archived: false, created_at: "", updated_at: "" },
    { id: "m2", name: "Old course", dose: "", times: ["09:00:00"], notes: "", archived: true, created_at: "", updated_at: "" },
  ];
  const doses: HealthDoseLogRow[] = [{ id: "d1", medicine_id: "m1", log_date: TODAY, slot: "08:00:00", taken: true, created_at: "", updated_at: "" }];

  it("lists each active dose in time order, with whether it was ticked", () => {
    const slots = dosesForDay(medicines, doses, TODAY);
    expect(slots.map((s) => [s.slot, s.taken])).toEqual([
      ["08:00", true],
      ["21:00", false],
    ]);
  });

  it("does not carry a tick from one day to the next", () => {
    const slots = dosesForDay(medicines, doses, "2027-01-15");
    expect(slots.every((s) => !s.taken)).toBe(true);
  });
});

describe("health: appointments", () => {
  const appt = (id: string, startsAt: string, over: Partial<HealthAppointmentRow> = {}): HealthAppointmentRow => ({
    id,
    title: id,
    starts_at: startsAt,
    place: "",
    notes: "",
    done: false,
    deleted_at: null,
    created_at: "",
    updated_at: "",
    ...over,
  });

  it("shows the Kolkata date and time of a stored UTC timestamp", () => {
    // 04:30 UTC is 10:00 in Asia/Kolkata.
    expect(appointmentLocal("2027-01-14T04:30:00Z", TZ)).toEqual({ date: "2027-01-14", time: "10:00" });
  });

  it("counts whole days until an appointment in the app's timezone", () => {
    expect(daysUntilAppointment("2027-01-16T05:00:00Z", TODAY, TZ)).toBe(2);
  });

  it("returns only upcoming, not-done appointments, soonest first, up to the limit", () => {
    const rows = [
      appt("late", "2027-01-20T04:30:00Z"),
      appt("soon", "2027-01-15T04:30:00Z"),
      appt("done", "2027-01-16T04:30:00Z", { done: true }),
      appt("past", "2027-01-10T04:30:00Z"),
      appt("deleted", "2027-01-17T04:30:00Z", { deleted_at: "2027-01-01T00:00:00Z" }),
    ];
    expect(upcomingAppointments(rows, TODAY, TZ, 5).map((a) => a.id)).toEqual(["soon", "late"]);
    expect(upcomingAppointments(rows, TODAY, TZ, 1).map((a) => a.id)).toEqual(["soon"]);
  });
});
