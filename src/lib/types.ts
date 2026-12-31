// Row shapes as they come back from Supabase. Money is paise (number, whole).

export type TaskRow = {
  id: string;
  title: string;
  notes: string;
  life_area: string | null;
  priority: number;
  planned_date: string | null;
  planned_time: string | null; // "HH:MM:SS" from Postgres
  estimated_minutes: number | null;
  mission_date: string | null;
  move_count: number;
  repeat_kind: "none" | "daily" | "weekly" | "monthly" | "every_days";
  repeat_days: number[];
  repeat_interval: number | null;
  repeat_day: number | null;
  status: "open" | "done";
  completed_at: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type HabitRow = {
  id: string;
  name: string;
  frequency: "daily" | "weekly" | "times_per_week";
  times_per_week: number | null;
  life_area: string | null;
  archived: boolean;
  created_at: string;
};

export type HabitLogRow = { id: string; habit_id: string; log_date: string; done: boolean };

export type WorkLogRow = {
  id: string;
  log_date: string;
  what: string;
  project: string;
  minutes: number | null;
  result: string;
  source: "manual" | "focus";
  deleted_at: string | null;
  created_at: string;
};

export type MoneyKind = "expense" | "income" | "no_spend";

export type MoneyEntryRow = {
  id: string;
  entry_date: string;
  kind: MoneyKind;
  amount_paise: number;
  category: string;
  payment_mode: string | null;
  note: string;
  deleted_at: string | null;
  created_at: string;
};

export type HealthKind = "sleep" | "water" | "workout" | "mood" | "energy";

export type HealthLogRow = {
  id: string;
  log_date: string;
  kind: HealthKind;
  value: number | null;
  title: string;
  deleted_at: string | null;
  created_at: string;
};

export type DayStateRow = { state_date: string; rest_day: boolean };

export type DebriefRow = {
  id: string;
  debrief_date: string;
  mood: number | null;
  energy: number | null;
  note: string;
  score: number | null;
  score_breakdown: Array<{ key: string; label: string; included: boolean; points: number; detail: string }>;
  feedback: FeedbackBlock | Record<string, never>;
  constellation: Star[];
  completed_at: string;
};

export type Star = { x: number; y: number; size: number };

export type FeedbackBlock = {
  summary: string;
  wentWell: string[];
  slipped: string[];
  pattern: string | null;
  tomorrowAction: string;
};

export type ProfileRow = {
  user_id: string;
  display_name: string;
  timezone: string;
  day_end_time: string;
  wake_time: string | null;
  sleep_time: string | null;
  debrief_time: string;
  life_areas: string[];
  disabled_modules: string[];
  monthly_income_paise: number | null;
  savings_target_paise: number;
  fixed_bills_paise: number;
  water_target_ml: number;
  sleep_target_minutes: number;
  movement_target_minutes: number;
  theme: "system" | "light" | "dark";
  onboarded_at: string | null;
};
