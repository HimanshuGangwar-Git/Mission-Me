import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Checks the calendar migration (0007) as written: every table is protected, the migration only adds, and the
// row types in src/lib/types.ts have the same columns as the tables. The live database is checked by tests/e2e.
const sql = readFileSync(fileURLToPath(new URL("../../supabase/migrations/0007_calendar.sql", import.meta.url)), "utf8");
const types = readFileSync(fileURLToPath(new URL("../../src/lib/types.ts", import.meta.url)), "utf8");

const TABLES = ["calendar_events", "calendar_exceptions"] as const;

/** The text from a table's create statement to the next create statement, or to the end of the file. */
function sectionAfterCreate(name: string): string {
  const start = sql.indexOf(`create table if not exists public.${name} (`);
  if (start < 0) return "";
  const next = sql.indexOf("create table", start + 1);
  return sql.slice(start, next < 0 ? undefined : next);
}

/** The column names of a table, read from its create statement. */
function columnsOf(name: string): string[] {
  const body = sectionAfterCreate(name);
  const inside = body.slice(body.indexOf("(") + 1, body.indexOf("\n);"));
  return inside
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^[a-z_]+ (uuid|text|timestamptz|boolean|integer|jsonb)\b/.test(line))
    .map((line) => line.split(" ")[0]!);
}

/** The field names of an exported type in src/lib/types.ts. */
function fieldsOf(typeName: string): string[] {
  const match = types.match(new RegExp(`export type ${typeName} = \\{([\\s\\S]*?)\\n\\};`));
  if (!match) throw new Error(`${typeName} is not in types.ts`);
  return [...match[1]!.matchAll(/^\s+(\w+)\??:/gm)].map((m) => m[1]!);
}

describe("migration 0007 creates the calendar tables, and only those", () => {
  it("creates exactly calendar_events and calendar_exceptions", () => {
    const created = [...sql.matchAll(/create table if not exists public\.(\w+) \(/g)].map((m) => m[1]);
    expect(created).toEqual([...TABLES]);
  });

  it("only adds: no table, column or row is dropped, truncated or deleted", () => {
    expect(sql).not.toMatch(/\bdrop\s+(?!policy if exists |trigger if exists |function if exists )/i);
    expect(sql).not.toMatch(/\btruncate\b/i);
    expect(sql).not.toMatch(/\bdelete from\b/i);
    expect(sql).not.toMatch(/\balter column\b/i);
  });

  it("adds the holiday setting to profiles, on by default", () => {
    expect(sql).toContain("alter table public.profiles add column if not exists show_holidays boolean not null default true;");
  });
});

describe.each(TABLES)("%s is protected", (name) => {
  const section = sectionAfterCreate(name);
  const owner = `(select auth.uid())`;

  it("turns on row level security, and forces it for the table owner too", () => {
    expect(section).toContain(`alter table public.${name} enable row level security;`);
    expect(section).toContain(`alter table public.${name} force row level security;`);
  });

  it("has one owner policy each for select, insert, update and delete, limited to the signed-in user's rows", () => {
    expect(section).toContain(`create policy ${name}_owner_select on public.${name} for select to authenticated using (user_id = ${owner});`);
    expect(section).toContain(`create policy ${name}_owner_insert on public.${name} for insert to authenticated with check (user_id = ${owner});`);
    expect(section).toContain(
      `create policy ${name}_owner_update on public.${name} for update to authenticated using (user_id = ${owner}) with check (user_id = ${owner});`,
    );
    expect(section).toContain(`create policy ${name}_owner_delete on public.${name} for delete to authenticated using (user_id = ${owner});`);
  });

  it("drops each policy before creating it, so the migration can be run again", () => {
    for (const command of ["select", "insert", "update", "delete"]) {
      const policy = `${name}_owner_${command}`;
      const dropAt = section.indexOf(`drop policy if exists ${policy} on public.${name};`);
      const createAt = section.indexOf(`create policy ${policy} on`);
      expect(dropAt, `${policy} is not dropped first`).toBeGreaterThan(-1);
      expect(dropAt).toBeLessThan(createAt);
    }
  });

  it("is enabled after it is created, and its policies come after that", () => {
    const enabled = section.indexOf(`alter table public.${name} enable row level security;`);
    const firstPolicy = section.indexOf(`create policy ${name}_owner_select`);
    expect(enabled).toBeGreaterThan(0);
    expect(firstPolicy).toBeGreaterThan(enabled);
  });

  it("keeps the user's id, created_at and updated_at, and removes the rows when the account is deleted", () => {
    expect(section).toMatch(/user_id uuid not null references auth\.users \(id\) on delete cascade/);
    expect(section).toMatch(/created_at timestamptz not null default now\(\)/);
    expect(section).toMatch(/updated_at timestamptz not null default now\(\)/);
  });

  it("sets updated_at on every change", () => {
    expect(section).toContain(`create trigger ${name}_set_updated_at before update on public.${name}`);
  });

  it("is not reachable by anonymous visitors", () => {
    expect(sql).toMatch(new RegExp(`revoke all on [^;]*public\\.${name}\\b[^;]*from anon;`));
  });

  it("is granted to signed-in users and the service role", () => {
    expect(sql).toMatch(new RegExp(`grant select, insert, update, delete on [^;]*public\\.${name}\\b[^;]*to authenticated;`));
    expect(sql).toMatch(new RegExp(`grant select, insert, update, delete on [^;]*public\\.${name}\\b[^;]*to service_role;`));
  });
});

describe("calendar_events", () => {
  it("has a unique ICS UID for each user, counting removed events too", () => {
    expect(sql).toContain("create unique index if not exists calendar_events_ics_uid_idx on public.calendar_events (user_id, ics_uid) where ics_uid is not null;");
  });

  it("refuses an end before the start, and an end date without a repeat", () => {
    expect(sql).toContain("constraint calendar_events_end_check check (ends_at is null or ends_at >= starts_at)");
    expect(sql).toContain("constraint calendar_events_until_check check (repeat is not null or repeat_until is null)");
  });

  it("keeps reminders to between 0 minutes and one week", () => {
    expect(sql).toContain("check (reminder_minutes is null or reminder_minutes between 0 and 10080)");
  });
});

describe("calendar_exceptions", () => {
  it("removes its rows with their event, and never points at another user's event", () => {
    expect(sql).toContain("event_id uuid not null references public.calendar_events (id) on delete cascade");
    expect(sql).toContain("create trigger calendar_exceptions_check_owner before insert or update of event_id on public.calendar_exceptions");
  });

  it("allows one live exception for each occurrence of an event", () => {
    expect(sql).toContain(
      "create unique index if not exists calendar_exceptions_live_idx on public.calendar_exceptions (event_id, occurrence_start) where deleted_at is null;",
    );
  });

  it("allows only the kinds 'skip' and 'override'", () => {
    expect(sql).toContain("check (kind in ('skip', 'override'))");
  });
});

describe("the row types match the tables", () => {
  it("CalendarEventRow has every column of calendar_events", () => {
    expect([...fieldsOf("CalendarEventRow")].sort()).toEqual([...columnsOf("calendar_events")].sort());
  });

  it("CalendarExceptionRow has every column of calendar_exceptions", () => {
    expect([...fieldsOf("CalendarExceptionRow")].sort()).toEqual([...columnsOf("calendar_exceptions")].sort());
  });

  it("ProfileRow has the holiday setting", () => {
    expect(types).toMatch(/show_holidays: boolean;/);
  });
});
