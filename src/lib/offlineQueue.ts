// Offline queue for Quick Add. Every write goes through here: it is saved on the phone first,
// then sent. Each row has a client-made UUID and is sent with an upsert on that id, so a
// retry after a dropped connection can never create a second copy.

import type { Db } from "./db/data";
import { notifyStore } from "./useStore";

export type QueueTable = "money_entries" | "tasks" | "work_logs" | "health_logs";

export type QueuedWrite = {
  id: string;
  table: QueueTable;
  row: Record<string, unknown> & { id: string };
  queuedAt: string;
};

const KEY = "mm:queue:v1";

function read(): QueuedWrite[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(window.localStorage.getItem(KEY) ?? "[]") as QueuedWrite[];
  } catch {
    return [];
  }
}

function write(items: QueuedWrite[]) {
  window.localStorage.setItem(KEY, JSON.stringify(items));
  notifyStore();
}

export function pendingWrites(): QueuedWrite[] {
  return read();
}

export function enqueue(item: Omit<QueuedWrite, "queuedAt">): void {
  const items = read();
  // Same id twice (e.g. a double tap) keeps one entry.
  if (items.some((i) => i.id === item.id)) return;
  write([...items, { ...item, queuedAt: new Date().toISOString() }]);
}

/**
 * Sends everything queued, oldest first. Stops at the first network failure and keeps the rest.
 * Returns how many were sent and how many were rejected by the server (kept for review).
 */
export async function flushQueue(db: Db): Promise<{ sent: number; rejected: QueuedWrite[] }> {
  let sent = 0;
  const rejected: QueuedWrite[] = [];
  for (const item of read()) {
    const { error } = await db.from(item.table).upsert(item.row, { onConflict: "id" });
    if (error) {
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      if (offline || /fetch|network|failed/i.test(error.message)) break;
      // The server refused this row (for example, a validation rule). Keep it out of the queue
      // so it does not block the others, and report it.
      rejected.push(item);
    } else {
      sent++;
    }
    write(read().filter((q) => q.id !== item.id));
  }
  return { sent, rejected };
}
