import { describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/data";
import { saveDocument } from "@/lib/db/home";
import { DOCUMENT_FILE, JOURNAL_PHOTO, extensionFor, fileProblem, formatBytes, safeFileName, storageName } from "@/lib/files";
import { MODULE_ORDER, SEARCH_SOURCES, cleanQuery, escapeLike, groupHits, highlightParts, likePattern, orderHits, toHit, type SearchHit } from "@/lib/search";
import { describeError, explainError } from "@/lib/errors";

describe("files: what may be uploaded", () => {
  it("accepts a small image for a journal photo and a PDF for a document", () => {
    expect(fileProblem({ type: "image/png", size: 1024 }, JOURNAL_PHOTO)).toBeNull();
    expect(fileProblem({ type: "application/pdf", size: 1024 }, DOCUMENT_FILE)).toBeNull();
  });

  it("refuses a type that is not allowed for that bucket", () => {
    expect(fileProblem({ type: "image/gif", size: 1024 }, JOURNAL_PHOTO)).not.toBeNull();
    expect(fileProblem({ type: "application/pdf", size: 1024 }, JOURNAL_PHOTO)).not.toBeNull();
  });

  it("refuses an empty file and one over the size limit", () => {
    expect(fileProblem({ type: "image/png", size: 0 }, JOURNAL_PHOTO)).not.toBeNull();
    expect(fileProblem({ type: "image/png", size: 6 * 1024 * 1024 }, JOURNAL_PHOTO)).not.toBeNull();
    expect(fileProblem({ type: "application/pdf", size: 9 * 1024 * 1024 }, DOCUMENT_FILE)).toBeNull();
    expect(fileProblem({ type: "application/pdf", size: 11 * 1024 * 1024 }, DOCUMENT_FILE)).not.toBeNull();
  });

  it("stores each file in the owner's own folder, with a safe name", () => {
    expect(storageName("user-1", "image/png", "r1")).toBe("user-1/r1.png");
    expect(extensionFor("image/png")).toBe("png");
    // The name is shown, never used as a path, so it only has to be free of separators and control characters.
    expect(safeFileName("../my secret?.pdf")).not.toMatch(/[\\/]/);
    expect(safeFileName("a\u0000b\nc.pdf")).toBe("a-b-c.pdf");
    expect(safeFileName("   ")).toBe("file");
    expect(safeFileName("x".repeat(300)).length).toBe(200);
  });

  it("stores a cleaned file name, so a long or odd name still saves", async () => {
    const captured: { payload?: Record<string, unknown> } = {};
    const db = {
      from: () => ({
        upsert: (payload: Record<string, unknown>) => {
          captured.payload = payload;
          return Promise.resolve({ data: null, error: null });
        },
      }),
    } as unknown as Db;

    await saveDocument(db, "user-1", {
      title: "Passport",
      category: "identity",
      expires_on: null,
      notes: "",
      home_item_id: null,
      file: { path: "user-1/abc.pdf", name: `scan\n${"x".repeat(300)}.pdf`, type: "application/pdf", size: 1000 },
    });

    const stored = captured.payload?.file_name;
    expect(typeof stored).toBe("string");
    expect((stored as string).length).toBeLessThanOrEqual(200);
    expect(stored as string).not.toMatch(/[\n\\/]/);
  });

  it("formats sizes for people", () => {
    expect(formatBytes(1536)).toMatch(/KB/);
    expect(formatBytes(5 * 1024 * 1024)).toMatch(/MB/);
  });
});

describe("search: queries", () => {
  it("needs at least two letters and trims the rest", () => {
    expect(cleanQuery("  ab  ")).toBe("ab");
    expect(cleanQuery("a")).toBeNull();
    expect(cleanQuery("   ")).toBeNull();
    expect(cleanQuery("x".repeat(200))?.length).toBeLessThanOrEqual(80);
  });

  it("escapes the characters that mean something in a LIKE pattern", () => {
    expect(escapeLike("100%_done\\")).toBe("100\\%\\_done\\\\");
    expect(likePattern("a%b")).toBe("%a\\%b%");
  });

  it("turns a database row into a result that links to its screen", () => {
    const tasks = SEARCH_SOURCES.find((s) => s.table === "tasks");
    expect(tasks).toBeDefined();
    const hit = toHit(tasks!, { id: "t1", title: "Buy milk", notes: "", planned_date: "2027-01-14", deleted_at: null });
    expect(hit?.id).toBe("t1");
    expect(hit?.module).toBe(tasks!.module);
    expect(toHit(tasks!, { title: "No id" })).toBeNull();
  });

  it("lists prefix matches before other matches, then newest first", () => {
    const hit = (id: string, title: string, date: string | null): SearchHit => ({ module: "Plan", id, title, subtitle: "", date, href: "/", });
    const ordered = orderHits([hit("a", "Walk the dog", "2027-01-10"), hit("b", "Dog walk", "2027-01-01"), hit("c", "Dog food", "2027-01-12")], "dog");
    expect(ordered.map((h) => h.id)).toEqual(["c", "b", "a"]);
  });

  it("groups results by area in the app's order", () => {
    const hits: SearchHit[] = [
      { module: "Habits", id: "1", title: "A", subtitle: "", date: null, href: "/" },
      { module: "Plan", id: "2", title: "B", subtitle: "", date: null, href: "/" },
    ];
    expect(groupHits(hits).map((g) => g.module)).toEqual(MODULE_ORDER.filter((m) => m === "Plan" || m === "Habits"));
  });

  it("marks the matching part of a title", () => {
    expect(highlightParts("Atomic Habits", "habits")).toEqual([
      { text: "Atomic ", match: false },
      { text: "Habits", match: true },
    ]);
  });
});

describe("errors: what the user reads", () => {
  it("explains a missing table as a setup step, not a raw message", () => {
    const e = explainError("Could not find the table 'public.journal_entries' in the schema cache");
    expect(e.title).toContain("not set up");
    expect(e.fix).toContain("migration");
  });

  it("explains refused access and being offline", () => {
    expect(explainError("new row violates row-level security policy").title).toBe("Access was refused");
    expect(explainError("You are offline.").title).toBe("You are offline");
  });

  it("falls back to a plain message with a next step", () => {
    const e = explainError(null);
    expect(e.title).toBe("Something went wrong");
    expect(e.fix.length).toBeGreaterThan(0);
    expect(describeError(new Error("boom"))).toContain(". ");
  });
});
