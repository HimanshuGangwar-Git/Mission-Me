import { describe, expect, it } from "vitest";
import { birthdayIn, birthdayLabel, birthdaysWithin, catchUpDue, catchUpStatus, cleanGiftIdea, isLeapYear, nextBirthday, peopleByName, turningAge, validBirthday } from "@/lib/people";
import { attentionItems, choreDonePatch, documentState, dueWording, groupShopping, repeatLabel, travelState, dateState } from "@/lib/home";
import type { HomeItemRow, PersonRow, ShoppingItemRow } from "@/lib/types";

const TODAY = "2027-01-14";

function person(over: Partial<PersonRow>): PersonRow {
  return {
    id: over.id ?? "p",
    name: "Someone",
    relationship: "",
    birth_month: null,
    birth_day: null,
    birth_year: null,
    catch_up_days: null,
    last_contact_on: null,
    gift_ideas: [],
    notes: "",
    archived: false,
    deleted_at: null,
    created_at: "2027-01-01T00:00:00Z",
    updated_at: "2027-01-01T00:00:00Z",
    ...over,
  };
}

function homeItem(over: Partial<HomeItemRow>): HomeItemRow {
  return {
    id: over.id ?? "h",
    kind: "renewal",
    title: "Item",
    notes: "",
    item_date: null,
    end_date: null,
    repeat_every_days: null,
    last_done_on: null,
    done: false,
    archived: false,
    deleted_at: null,
    created_at: "2027-01-01T00:00:00Z",
    updated_at: "2027-01-01T00:00:00Z",
    ...over,
  };
}

describe("people: birthdays", () => {
  it("knows leap years", () => {
    expect(isLeapYear(2028)).toBe(true);
    expect(isLeapYear(2027)).toBe(false);
    expect(isLeapYear(2100)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
  });

  it("needs both the month and the day, or neither", () => {
    expect(validBirthday(null, null)).toBeNull();
    expect(validBirthday(2, 14)).toBeNull();
    expect(validBirthday(2, null)).not.toBeNull();
    expect(validBirthday(2, 30)).not.toBeNull();
    expect(validBirthday(13, 1)).not.toBeNull();
  });

  it("celebrates a 29 February birthday on 28 February in a year without one", () => {
    expect(birthdayIn(2027, 2, 29)).toBe("2027-02-28");
    expect(birthdayIn(2028, 2, 29)).toBe("2028-02-29");
  });

  it("finds the next birthday and how many days away it is", () => {
    expect(nextBirthday({ birth_month: 1, birth_day: 20 }, TODAY)).toEqual({ date: "2027-01-20", daysUntil: 6 });
    expect(nextBirthday({ birth_month: 1, birth_day: 10 }, TODAY)?.date).toBe("2028-01-10");
    expect(nextBirthday({ birth_month: null, birth_day: null }, TODAY)).toBeNull();
  });

  it("works out the age someone turns", () => {
    expect(turningAge({ birth_year: 1990 }, "2027-01-20")).toBe(37);
    expect(turningAge({ birth_year: null }, "2027-01-20")).toBeNull();
  });

  it("lists birthdays inside the window only, soonest first", () => {
    const people = [
      person({ id: "far", name: "Far", birth_month: 2, birth_day: 20 }),
      person({ id: "near", name: "Near", birth_month: 1, birth_day: 20 }),
    ];
    const within = birthdaysWithin(people, TODAY, 30);
    expect(within.map((w) => w.person.id)).toEqual(["near"]);
    expect(birthdaysWithin(people, TODAY, 60).map((w) => w.person.id)).toEqual(["near", "far"]);
  });

  it("labels a birthday without a year, and has no label without a date", () => {
    expect(birthdayLabel(null, null)).toBeNull();
    expect(birthdayLabel(3, 5)).toContain("5");
  });
});

describe("people: catching up", () => {
  it("is off without an interval, never done before when not yet contacted, due when the interval has passed", () => {
    expect(catchUpStatus({ catch_up_days: null, last_contact_on: null }, TODAY)).toEqual({ state: "off" });
    expect(catchUpStatus({ catch_up_days: 30, last_contact_on: null }, TODAY)).toEqual({ state: "never" });
    expect(catchUpStatus({ catch_up_days: 30, last_contact_on: "2026-12-01" }, TODAY)).toEqual({ state: "due", dueOn: "2026-12-31", daysLate: 14 });
    expect(catchUpStatus({ catch_up_days: 30, last_contact_on: "2027-01-01" }, TODAY)).toEqual({ state: "later", dueOn: "2027-01-31", daysLeft: 17 });
  });

  it("lists the most overdue first, then people never contacted", () => {
    const people = [
      person({ id: "never", name: "Never", catch_up_days: 30, last_contact_on: null }),
      person({ id: "late", name: "Late", catch_up_days: 30, last_contact_on: "2026-11-01" }),
      person({ id: "later", name: "Later", catch_up_days: 30, last_contact_on: "2027-01-01" }),
      person({ id: "off", name: "Off", catch_up_days: null, last_contact_on: null }),
    ];
    expect(catchUpDue(people, TODAY).map((p) => p.id)).toEqual(["late", "never"]);
  });

  it("cleans gift ideas and drops empty ones", () => {
    expect(cleanGiftIdea("  Good coffee  ")).toBe("Good coffee");
    expect(cleanGiftIdea("   ")).toBeNull();
  });

  it("sorts people by name", () => {
    expect(peopleByName([person({ id: "b", name: "Beth" }), person({ id: "a", name: "Arun" })]).map((p) => p.name)).toEqual(["Arun", "Beth"]);
  });
});

describe("home: dates and attention", () => {
  it("places a date against today", () => {
    expect(dateState("2027-01-10", TODAY)).toBe("overdue");
    expect(dateState("2027-01-20", TODAY)).toBe("soon");
    expect(dateState("2027-03-30", TODAY)).toBe("later");
    expect(dateState(null, TODAY)).toBe("none");
  });

  it("says due today for today itself", () => {
    expect(dueWording(TODAY, TODAY)).toBe("Due today");
    expect(dueWording("2027-01-10", TODAY)).toBe("Overdue");
  });

  it("shows overdue or soon renewals and chores that are not done, and leaves out travel and archived items", () => {
    const items = [
      homeItem({ id: "overdue", kind: "renewal", item_date: "2027-01-10" }),
      homeItem({ id: "soon-chore", kind: "chore", item_date: "2027-01-15" }),
      homeItem({ id: "done-chore", kind: "chore", item_date: "2027-01-15", done: true }),
      homeItem({ id: "trip", kind: "travel", item_date: "2027-01-15" }),
      homeItem({ id: "archived", kind: "renewal", item_date: "2027-01-10", archived: true }),
      homeItem({ id: "later", kind: "warranty", item_date: "2027-06-01" }),
    ];
    expect(attentionItems(items, TODAY).map((i) => i.id)).toEqual(["overdue", "soon-chore"]);
  });

  it("marks a repeating chore due again, and a one-off chore done", () => {
    expect(choreDonePatch({ repeat_every_days: 7 }, TODAY)).toEqual({ last_done_on: TODAY, done: false });
    expect(choreDonePatch({ repeat_every_days: null }, TODAY)).toEqual({ last_done_on: TODAY, done: true });
  });

  it("works out where a trip is", () => {
    expect(travelState(null, null, TODAY)).toBe("undated");
    expect(travelState("2027-01-20", "2027-01-23", TODAY)).toBe("upcoming");
    expect(travelState("2027-01-10", "2027-01-12", TODAY)).toBe("past");
    expect(travelState("2027-01-13", "2027-01-16", TODAY)).toBe("now");
  });

  it("says how often a chore repeats", () => {
    expect(repeatLabel(1)).toBe("Every day");
    expect(repeatLabel(7)).toBe("Every week");
    expect(repeatLabel(3)).toBe("Every 3 days");
    expect(repeatLabel(null)).toBe("Does not repeat");
  });

  it("states document expiry as a date state", () => {
    expect(documentState(null, TODAY)).toBe("none");
    expect(documentState("2027-01-20", TODAY)).toBe("soon");
  });
});

describe("home: shopping lists", () => {
  const shop = (over: Partial<ShoppingItemRow>): ShoppingItemRow => ({
    id: over.id ?? "s",
    list_name: "Groceries",
    name: "Item",
    quantity: "",
    done: false,
    sort_order: 0,
    deleted_at: null,
    created_at: "2027-01-01T00:00:00Z",
    updated_at: "2027-01-01T00:00:00Z",
    ...over,
  });

  it("groups items by list, in order, and splits bought from open", () => {
    const groups = groupShopping([
      shop({ id: "h", list_name: "Hardware", name: "Hooks", sort_order: 1 }),
      shop({ id: "m", list_name: "Groceries", name: "Milk", sort_order: 2 }),
      shop({ id: "b", list_name: "Groceries", name: "Bread", sort_order: 1, done: true }),
      shop({ id: "x", list_name: "Groceries", name: "Gone", sort_order: 3, deleted_at: "2027-01-02T00:00:00Z" }),
    ]);
    expect(groups.map((g) => g.listName)).toEqual(["Groceries", "Hardware"]);
    expect(groups[0]?.open.map((i) => i.name)).toEqual(["Milk"]);
    expect(groups[0]?.done.map((i) => i.name)).toEqual(["Bread"]);
  });
});
