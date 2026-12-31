"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import { getUserId, loadProfile, type Db } from "@/lib/db/data";
import { flushQueue, pendingWrites } from "@/lib/offlineQueue";
import { useOnline, useStoreSnapshot } from "@/lib/useStore";
import { UndoProvider } from "@/components/ui";
import type { ProfileRow } from "@/lib/types";
import { isSupabaseConfigured } from "@/lib/env";

type AppState = {
  db: Db;
  userId: string;
  profile: ProfileRow;
  refreshProfile: () => Promise<void>;
  quickAddOpen: boolean;
  openQuickAdd: () => void;
  closeQuickAdd: () => void;
  online: boolean;
  queuedCount: number;
  /** Bumped after writes so screens reload their data. */
  dataVersion: number;
  bumpData: () => void;
};

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}

type Gate =
  | { state: "loading" }
  | { state: "signed-out" }
  | { state: "ready"; db: Db; userId: string }
  | { state: "error"; message: string };

const NOT_CONNECTED = "The app is not connected to its database yet.";

export function AppProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  // Computed up front, so no effect is needed to report a missing connection.
  const [gate, setGate] = useState<Gate>(() => (isSupabaseConfigured() ? { state: "loading" } : { state: "error", message: NOT_CONNECTED }));
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [dataVersion, setDataVersion] = useState(0);
  const online = useOnline();
  const queuedCount = useStoreSnapshot(() => pendingWrites().length, 0);

  const bumpData = useCallback(() => setDataVersion((v) => v + 1), []);

  // Load the signed-in user and profile. State is set only inside the async callbacks.
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    const db = getBrowserSupabase();
    let cancelled = false;
    getUserId(db)
      .then(async (userId) => {
        if (cancelled) return;
        if (!userId) {
          setGate({ state: "signed-out" });
          return;
        }
        const p = await loadProfile(db, userId);
        if (cancelled) return;
        setProfile(p);
        setGate({ state: "ready", db, userId });
      })
      .catch((e: unknown) => {
        if (!cancelled) setGate({ state: "error", message: e instanceof Error ? e.message : "Could not load your account." });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Send anything queued offline whenever we are online, and after every reconnect.
  useEffect(() => {
    if (gate.state !== "ready" || !online) return;
    let cancelled = false;
    flushQueue(gate.db)
      .then((result) => {
        if (!cancelled && result.sent > 0) bumpData();
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [gate, online, queuedCount, bumpData]);

  // New users go to onboarding. Onboarding itself is not blocked.
  useEffect(() => {
    if (gate.state !== "ready") return;
    const needsOnboarding = !profile || profile.onboarded_at === null;
    if (needsOnboarding && !pathname.startsWith("/onboarding")) {
      router.replace("/onboarding");
    }
  }, [gate, profile, pathname, router]);

  // Apply the saved theme, and remember it for the next page load.
  useEffect(() => {
    if (!profile) return;
    const dark = profile.theme === "dark" || (profile.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (dark) document.documentElement.setAttribute("data-theme", "dark");
    else document.documentElement.removeAttribute("data-theme");
    try {
      window.localStorage.setItem("mm:theme", profile.theme);
    } catch {
      // Storage can be blocked. The theme still applies for this visit.
    }
  }, [profile]);

  const refreshProfile = useCallback(async () => {
    if (gate.state !== "ready") return;
    setProfile(await loadProfile(gate.db, gate.userId));
  }, [gate]);

  const value = useMemo<AppState | null>(() => {
    if (gate.state !== "ready" || !profile) return null;
    return {
      db: gate.db,
      userId: gate.userId,
      profile,
      refreshProfile,
      quickAddOpen,
      openQuickAdd: () => setQuickAddOpen(true),
      closeQuickAdd: () => setQuickAddOpen(false),
      online,
      queuedCount,
      dataVersion,
      bumpData,
    };
  }, [gate, profile, refreshProfile, quickAddOpen, online, queuedCount, dataVersion, bumpData]);

  if (gate.state === "loading") {
    return (
      <div className="flex min-h-dvh items-center justify-center text-muted" role="status">
        Loading Mission Me…
      </div>
    );
  }
  if (gate.state === "error") return <ConnectionProblem message={gate.message} />;
  if (gate.state === "signed-out") {
    if (pathname !== "/login") router.replace("/login");
    return null;
  }
  if (!value) {
    return <ConnectionProblem message="Your profile could not be found. Sign out, sign in again, and reload. If it still fails, check the database setup." />;
  }

  return (
    <Ctx.Provider value={value}>
      <UndoProvider>{children}</UndoProvider>
    </Ctx.Provider>
  );
}

function ConnectionProblem({ message }: { message: string }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 p-6">
      <h1 className="font-display text-2xl font-semibold">Something is not connected</h1>
      <p className="text-[16px]">{message}</p>
      <p className="text-[16px] text-muted">
        Check the setup steps in docs/SETUP.md, then reload this page. If you are signed in on another device, sign in again.
      </p>
    </main>
  );
}
