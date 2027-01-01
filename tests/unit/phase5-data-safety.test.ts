// Checks that the data rules hold as the code is written: every table is exported or deliberately internal,
// every new table is protected in the migration, account deletion removes files before the account, and
// long lists are read in full. The two-user checks against a real database live in tests/e2e/security.spec.ts.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { fetchAll } from "@/lib/db/paging";
import { DOCUMENT_FILE, JOURNAL_PHOTO, MEAL_PHOTO } from "@/lib/files";
import { EXPORT_TABLES, INTERNAL_TABLES } from "@/lib/export";
import { removeUserFiles } from "@/lib/supabase/purge";
import { USER_TABLES } from "../e2e/tables";

const migrationsDir = fileURLToPath(new URL("../../supabase/migrations/", import.meta.url));
const migrationFiles = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
const sqlOf = (name: string) => readFileSync(join(migrationsDir, name), "utf8");
const allSql = migrationFiles.map(sqlOf).join("\n");

// Each create table statement, with its name and body.
function tablesIn(sql: string) {
  const out: { name: string; body: string }[] = [];
  const pattern = /create table (?:if not exists )?public\.(\w+) \(([\s\S]*?)\n\);/g;
  for (const match of sql.matchAll(pattern)) out.push({ name: match[1]!, body: match[2]! });
  return out;
}

const allTables = tablesIn(allSql);
const userTables = allTables.filter((t) => /user_id uuid/.test(t.body));

const NEW_TABLES = [
  "health_medicines",
  "health_dose_logs",
  "health_appointments",
  "journal_entries",
  "learning_items",
  "learning_notes",
  "people",
  "home_items",
  "shopping_items",
  "documents",
];

describe("export covers every table that holds a user's data", () => {
  it("has every user table either in the export or in the internal list, never both", () => {
    const exported = new Set<string>(EXPORT_TABLES);
    const internal = new Set<string>(INTERNAL_TABLES);
    for (const { name } of userTables) {
      expect(exported.has(name) || internal.has(name), `${name} is missing from the export`).toBe(true);
    }
    expect(EXPORT_TABLES.filter((t) => internal.has(t))).toEqual([]);
  });

  it("only names tables that exist in a migration, each once", () => {
    const known = new Set(userTables.map((t) => t.name));
    for (const name of EXPORT_TABLES) expect(known.has(name), `${name} is not in any migration`).toBe(true);
    expect(new Set(EXPORT_TABLES).size).toBe(EXPORT_TABLES.length);
  });

  it("includes the ten Phase 5 tables", () => {
    for (const name of NEW_TABLES) expect(EXPORT_TABLES).toContain(name);
  });
});

describe("the two-user end-to-end test covers every user table", () => {
  it("lists exactly the user tables the migrations create", () => {
    expect([...USER_TABLES].sort()).toEqual(userTables.map((t) => t.name).sort());
  });
});

describe("every table keeps the required columns", () => {
  it("gives every user table user_id, created_at and updated_at", () => {
    for (const { name, body } of userTables) {
      expect(body, `${name} needs created_at`).toMatch(/created_at timestamptz not null default now\(\)/);
      expect(body, `${name} needs updated_at`).toMatch(/updated_at timestamptz not null default now\(\)/);
      expect(body, `${name} needs user_id`).toMatch(/user_id uuid not null references auth\.users \(id\) on delete cascade|user_id uuid primary key references auth\.users/);
    }
  });
});

describe("migration 0006 protects every new table", () => {
  const sql = sqlOf("0006_phase5.sql");
  const created = tablesIn(sql).map((t) => t.name);

  it("creates exactly the ten new tables", () => {
    expect([...created].sort()).toEqual([...NEW_TABLES].sort());
  });

  // Each do block that loops over a list of tables or buckets: the names in the list, and the block's text.
  function loops(text: string): { names: string[]; body: string }[] {
    return [...text.matchAll(/foreach \w+ in array array\[([^\]]*)\]([\s\S]*?)\$\$;/g)].map((m) => ({
      names: [...m[1]!.matchAll(/'([\w-]+)'/g)].map((n) => n[1]!),
      body: m[2]!,
    }));
  }

  it("turns on row level security and owner policies for every new table", () => {
    const rls = loops(sql).find((l) => l.body.includes("enable row level security"));
    expect(rls, "no loop applies RLS").toBeDefined();
    for (const name of NEW_TABLES) expect(rls?.names, `${name} is not in the RLS loop`).toContain(name);
    expect(sql).toMatch(/force row level security/);
    expect(sql).toMatch(/for select to authenticated using \(user_id = \(select auth\.uid\(\)\)\)/);
    expect(sql).toMatch(/for delete to authenticated using \(user_id = \(select auth\.uid\(\)\)\)/);
  });

  it("gives every new table an updated_at trigger", () => {
    const timestamps = loops(sql).find((l) => l.body.includes("_set_updated_at"));
    expect(timestamps, "no loop creates the updated_at triggers").toBeDefined();
    for (const name of NEW_TABLES) expect(timestamps?.names, `${name} has no updated_at trigger`).toContain(name);
  });

  it("grants table access to signed-in users only, and revokes it from anonymous visitors", () => {
    const granted = sql.match(/grant select, insert, update, delete on ([\s\S]*?) to authenticated;/)?.[1] ?? "";
    const revoked = sql.match(/revoke all on ([\s\S]*?) from anon;/)?.[1] ?? "";
    for (const name of NEW_TABLES) {
      expect(granted, `${name} has no grant`).toContain(`public.${name}`);
      expect(revoked, `${name} is not revoked from anon`).toContain(`public.${name}`);
    }
  });

  it("keeps the three photo and file buckets private, with an owner-folder policy for each", () => {
    for (const bucket of ["journal-photos", "health-photos", "documents"]) {
      expect(sql).toContain(`('${bucket}', '${bucket}', false,`);
    }
    const storageLoop = loops(sql).find((l) => l.body.includes("storage.objects"));
    expect(storageLoop?.names).toEqual(["journal-photos", "health-photos", "documents"]);
    expect(sql).toMatch(/\(storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text/);
  });

  it("lets the app's file rules reach only buckets the migration creates", () => {
    for (const rule of [JOURNAL_PHOTO, MEAL_PHOTO, DOCUMENT_FILE]) {
      expect(sql).toContain(`('${rule.bucket}', '${rule.bucket}', false,`);
    }
  });

  it("keeps the health kinds in step with the app's type", () => {
    const typesSource = readFileSync(fileURLToPath(new URL("../../src/lib/types.ts", import.meta.url)), "utf8");
    const union = typesSource.match(/export type HealthKind = ([^;]+);/)?.[1] ?? "";
    const appKinds = [...union.matchAll(/"(\w+)"/g)].map((m) => m[1]!).sort();
    const kindCheck = sql.match(/health_logs_kind_check\s+check \(kind in \(([^)]*)\)\)/)?.[1] ?? "";
    const dbKinds = [...kindCheck.matchAll(/'(\w+)'/g)].map((m) => m[1]!).sort();
    expect(dbKinds).toEqual(appKinds);
  });
});

// A fake storage client with the list, paging and remove behaviour the purge relies on.
function fakeAdmin(buckets: Record<string, string[]>) {
  const store = new Map(Object.entries(buckets).map(([bucket, paths]) => [bucket, new Set(paths)]));
  const admin = {
    storage: {
      from(bucket: string) {
        const files = store.get(bucket);
        return {
          async list(folder: string, options: { limit: number; offset: number }) {
            if (!files) return { data: null, error: { message: "Bucket not found" } };
            const prefix = `${folder}/`;
            const children = new Map<string, { name: string; id: string | null }>();
            for (const path of files) {
              if (!path.startsWith(prefix)) continue;
              const [first, ...rest] = path.slice(prefix.length).split("/");
              children.set(first!, { name: first!, id: rest.length > 0 ? null : `id-${first}` });
            }
            const sorted = [...children.values()].sort((a, b) => a.name.localeCompare(b.name));
            return { data: sorted.slice(options.offset, options.offset + options.limit), error: null };
          },
          async remove(paths: string[]) {
            for (const path of paths) files?.delete(path);
            return { data: [], error: null };
          },
        };
      },
    },
  };
  return { admin: admin as unknown as SupabaseClient, store };
}

describe("account deletion removes the user's files", () => {
  it("deletes the files in every bucket, including nested folders and long lists, and keeps other users' files", async () => {
    const flat = Array.from({ length: 2050 }, (_, i) => `u1/flat-${i}.jpg`);
    const { admin, store } = fakeAdmin({
      receipts: ["u1/r/1.pdf", "u2/r/1.pdf"],
      "content-covers": ["u1/covers/2027/cover.png"],
      "journal-photos": [...flat, "u1/2027/01/deep/photo.jpg", "u2/photo.jpg"],
      "health-photos": ["u1/meal.jpg"],
      documents: ["u1/doc.pdf", "u1/nested/folder/doc.pdf", "u2/doc.pdf"],
    });

    await removeUserFiles(admin, "u1");

    for (const [bucket, files] of store) {
      expect([...files].filter((p) => !p.startsWith("u2/")), `${bucket} kept files of u1`).toEqual([]);
    }
    expect([...store.get("documents")!]).toEqual(["u2/doc.pdf"]);
  });

  it("skips a bucket that does not exist yet", async () => {
    const { admin } = fakeAdmin({ documents: ["u1/doc.pdf"] });
    await expect(removeUserFiles(admin, "u1")).resolves.toBeUndefined();
  });

  it("stops with an error when a listing fails, so the account is kept", async () => {
    const admin = {
      storage: {
        from: () => ({ list: async () => ({ data: null, error: { message: "permission denied" } }) }),
      },
    } as unknown as SupabaseClient;
    await expect(removeUserFiles(admin, "u1")).rejects.toThrow(/Could not list files/);
  });

  it("removes the files before the account is deleted", () => {
    const action = readFileSync(fileURLToPath(new URL("../../src/app/(app)/settings/actions.ts", import.meta.url)), "utf8");
    const removeAt = action.indexOf("removeUserFiles(admin");
    const deleteAt = action.indexOf("admin.auth.admin.deleteUser(");
    expect(removeAt).toBeGreaterThan(-1);
    expect(deleteAt).toBeGreaterThan(removeAt);
  });
});

describe("long lists are read in full", () => {
  type Row = { id: number };

  it("reads every page and stops after the last short page", async () => {
    const rows: Row[] = Array.from({ length: 2500 }, (_, i) => ({ id: i }));
    const calls: [number, number][] = [];
    const got = await fetchAll<Row>(async (from, to) => {
      calls.push([from, to]);
      return { data: rows.slice(from, to + 1), error: null };
    });
    expect(got).toHaveLength(2500);
    expect(calls).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("asks for one more page when the first is exactly full", async () => {
    const rows: Row[] = Array.from({ length: 1000 }, (_, i) => ({ id: i }));
    const calls: number[] = [];
    const got = await fetchAll<Row>(async (from, to) => {
      calls.push(from);
      return { data: rows.slice(from, to + 1), error: null };
    });
    expect(got).toHaveLength(1000);
    expect(calls).toEqual([0, 1000]);
  });

  it("fails loudly when a page returns an error, rather than dropping rows", async () => {
    await expect(fetchAll<Row>(async () => ({ data: null, error: { message: "boom" } }))).rejects.toThrow("boom");
  });
});
