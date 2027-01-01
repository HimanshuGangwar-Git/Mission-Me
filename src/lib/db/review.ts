// Loads everything the month and year reviews need, for one date range. Each table is read in full pages,
// so no row is silently dropped.

import type { ReviewInput } from "../review/monthly";
import type { ContentPerformanceRow, JournalEntryRow, MoneyEntryRow, TaskRow, WorkLogRow } from "../types";
import { loadDebriefs, unwrap, type Db, type Result } from "./data";
import { loadHealthRange } from "./health";
import { loadLearning } from "./learning";
import { loadPeople } from "./people";
import { fetchAll } from "./paging";

export async function loadReviewInput(
  db: Db,
  userId: string,
  from: string,
  to: string,
  profile: { day_end_time: string; timezone: string },
): Promise<ReviewInput> {
  const [debriefs, tasks, habitLogs, health, money, work, performance, journal, learning, people, restRows] = await Promise.all([
    loadDebriefs(db, userId, from),
    // Tasks are read whole, because a task can be finished in one month and planned in another.
    fetchAll<TaskRow>((lo, hi) =>
      db.from("tasks").select("*").eq("user_id", userId).is("deleted_at", null).order("created_at", { ascending: true }).order("id", { ascending: true }).range(lo, hi),
    ),
    fetchAll<{ log_date: string; done: boolean }>((lo, hi) =>
      db
        .from("habit_logs")
        .select("log_date,done")
        .eq("user_id", userId)
        .gte("log_date", from)
        .lte("log_date", to)
        .order("log_date", { ascending: true })
        .order("id", { ascending: true })
        .range(lo, hi),
    ),
    loadHealthRange(db, userId, from, to),
    fetchAll<MoneyEntryRow>((lo, hi) =>
      db
        .from("money_entries")
        .select("*")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .gte("entry_date", from)
        .lte("entry_date", to)
        .order("entry_date", { ascending: true })
        .order("id", { ascending: true })
        .range(lo, hi),
    ),
    fetchAll<WorkLogRow>((lo, hi) =>
      db
        .from("work_logs")
        .select("*")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .gte("log_date", from)
        .lte("log_date", to)
        .order("log_date", { ascending: true })
        .order("id", { ascending: true })
        .range(lo, hi),
    ),
    fetchAll<ContentPerformanceRow>((lo, hi) =>
      db
        .from("content_performance")
        .select("*")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .gte("posted_on", from)
        .lte("posted_on", to)
        .order("posted_on", { ascending: true })
        .order("id", { ascending: true })
        .range(lo, hi),
    ),
    fetchAll<Pick<JournalEntryRow, "entry_date" | "body" | "gratitude">>((lo, hi) =>
      db
        .from("journal_entries")
        .select("entry_date,body,gratitude")
        .eq("user_id", userId)
        .is("deleted_at", null)
        .gte("entry_date", from)
        .lte("entry_date", to)
        .order("entry_date", { ascending: true })
        .order("id", { ascending: true })
        .range(lo, hi),
    ),
    loadLearning(db, userId),
    loadPeople(db, userId),
    db.from("day_states").select("state_date").eq("user_id", userId).eq("rest_day", true).gte("state_date", from).lte("state_date", to),
  ]);

  const rest = unwrap(restRows as Result<Array<{ state_date: string }>>);

  return {
    dayEnd: profile.day_end_time,
    timezone: profile.timezone,
    debriefs,
    tasks,
    habitLogs,
    health,
    money,
    work,
    performance,
    journal,
    learning,
    people,
    restDays: rest.map((r) => r.state_date),
  };
}
