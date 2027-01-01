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
  /** Null for entries logged before accounts existed, or not yet assigned. */
  account_id: string | null;
  /** Set when this expense pays a bill, EMI or subscription. */
  obligation_id: string | null;
  /** Storage path of the receipt photo in the private "receipts" bucket. */
  receipt_path: string | null;
  import_batch_id: string | null;
  /** Identifies an imported bank row, so the same row is never imported twice. */
  import_fingerprint: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type AccountKind = "cash" | "bank" | "credit_card" | "wallet";

export type AccountRow = {
  id: string;
  name: string;
  kind: AccountKind;
  last4: string | null;
  /** Negative for a credit card that is already owed money. */
  opening_balance_paise: number;
  archived: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

/** A place money can sit: an account, a savings goal or an investment. */
export type PotKind = "account" | "goal" | "investment";

export type TransferRow = {
  id: string;
  from_kind: PotKind;
  from_id: string;
  to_kind: PotKind;
  to_id: string;
  amount_paise: number;
  transfer_date: string;
  note: string;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type BudgetRow = {
  id: string;
  category: string;
  amount_paise: number;
  created_at: string;
  updated_at: string;
};

export type ObligationKind = "bill" | "emi" | "subscription";
export type ObligationFrequency = "monthly" | "quarterly" | "yearly";

export type ObligationRow = {
  id: string;
  name: string;
  kind: ObligationKind;
  amount_paise: number;
  frequency: ObligationFrequency;
  due_day: number;
  /** "YYYY-MM-01": the first month this bill is due. */
  start_month: string;
  /** Total number of payments (for an EMI). Null means no end. */
  installments: number | null;
  category: string;
  note: string;
  archived: boolean;
  created_at: string;
  updated_at: string;
};

export type SavingsGoalRow = {
  id: string;
  name: string;
  target_paise: number;
  target_date: string | null;
  archived: boolean;
  created_at: string;
  updated_at: string;
};

export type InvestmentKind = "fixed_deposit" | "mutual_fund" | "stocks" | "ppf" | "gold" | "other";

export type InvestmentRow = {
  id: string;
  name: string;
  kind: InvestmentKind;
  current_value_paise: number;
  value_date: string;
  archived: boolean;
  created_at: string;
  updated_at: string;
};

export type LoanRow = {
  id: string;
  direction: "lent" | "borrowed";
  person: string;
  principal_paise: number;
  start_date: string;
  account_id: string;
  note: string;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type LoanPaymentRow = {
  id: string;
  loan_id: string;
  account_id: string;
  amount_paise: number;
  payment_date: string;
  note: string;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ImportBatchRow = {
  id: string;
  account_id: string | null;
  file_name: string;
  row_count: number;
  imported_count: number;
  skipped_count: number;
  created_at: string;
  updated_at: string;
};

/** sleep and water are minutes and ml. steps are a count. weight is grams. mood and energy are 1 to 5. */
export type HealthKind = "sleep" | "water" | "workout" | "mood" | "energy" | "steps" | "weight" | "meal";

export type HealthLogRow = {
  id: string;
  log_date: string;
  kind: HealthKind;
  value: number | null;
  title: string;
  /** Meal photo in the private health-photos bucket. Null for every other kind. */
  photo_path: string | null;
  /** Where the value came from. Manual entry for now. */
  source: string;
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
  // The debriefs table still has a constellation column from Phase 1. The app no longer reads or writes it.
  completed_at: string;
};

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
  /** Calendar: show the public holiday layer (migration 0007). */
  show_holidays: boolean;
};

// ---------- Content (Phase 4) ----------

export type ContentStage = "idea" | "script" | "shoot" | "edit" | "ready" | "posted";
export type ContentFormat = "reel" | "post" | "story" | "short" | "long_video";

export type ContentItemRow = {
  id: string;
  name: string;
  stage: ContentStage;
  sort_order: number;
  format: ContentFormat;
  topic: string;
  /** The main publish date. Production steps are counted back from it. */
  publish_date: string | null;
  hook: string;
  script: string;
  shot_list: string;
  caption: string;
  hashtags: string;
  publish_title: string;
  description: string;
  reference_links: string;
  /** Path of the cover or thumbnail in the private content-covers bucket. */
  cover_path: string | null;
  template_id: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

/** One platform version of an idea: one post, with its own date. */
export type ContentVersionRow = {
  id: string;
  item_id: string;
  format: ContentFormat;
  publish_date: string | null;
  status: "planned" | "posted";
  posted_on: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ContentStepRow = {
  id: string;
  item_id: string;
  title: string;
  lead_days: number;
  sort_order: number;
  /** The Plan task for this step. Null when the task was removed from Plan. */
  task_id: string | null;
  /** The done state, used only while the step has no task. */
  done: boolean;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ContentTemplateStep = { title: string; lead_days: number };

export type ContentTemplateRow = {
  id: string;
  name: string;
  format: ContentFormat;
  topic: string;
  steps: ContentTemplateStep[];
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ContentPerformanceRow = {
  id: string;
  item_id: string | null;
  version_id: string | null;
  format: ContentFormat;
  topic: string;
  posted_on: string;
  views: number;
  likes: number;
  comments: number;
  saves: number;
  followers_gained: number;
  note: string;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ContentSettingsRow = {
  user_id: string;
  posts_per_week: number;
  created_at: string;
  updated_at: string;
};

// ---------- Phase 5: Health (medicines and appointments) ----------

export type HealthMedicineRow = {
  id: string;
  name: string;
  dose: string;
  /** "HH:MM:SS" from Postgres, one per dose slot. */
  times: string[];
  notes: string;
  archived: boolean;
  created_at: string;
  updated_at: string;
};

export type HealthDoseLogRow = {
  id: string;
  medicine_id: string;
  log_date: string;
  /** "HH:MM:SS" from Postgres: the dose slot that was ticked. */
  slot: string;
  taken: boolean;
  created_at: string;
  updated_at: string;
};

export type HealthAppointmentRow = {
  id: string;
  title: string;
  /** UTC timestamp. Shown in Asia/Kolkata. */
  starts_at: string;
  place: string;
  notes: string;
  done: boolean;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

// ---------- Phase 5: Journal ----------

export type JournalEntryRow = {
  id: string;
  entry_date: string;
  prompt: string;
  body: string;
  gratitude: string[];
  /** Paths in the private journal-photos bucket, at most four. */
  photo_paths: string[];
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

// ---------- Phase 5: Learning ----------

export type LearningKind = "book" | "course" | "skill" | "other";
export type LearningStatus = "planned" | "in_progress" | "done";

export type LearningItemRow = {
  id: string;
  title: string;
  kind: LearningKind;
  provider: string;
  status: LearningStatus;
  progress_current: number;
  /** Null when no total is set, for example for a skill. */
  progress_total: number | null;
  unit: string;
  target_date: string | null;
  started_on: string | null;
  finished_on: string | null;
  archived: boolean;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type LearningNoteRow = {
  id: string;
  item_id: string;
  body: string;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

// ---------- Phase 5: People ----------

export type PersonRow = {
  id: string;
  name: string;
  relationship: string;
  birth_month: number | null;
  birth_day: number | null;
  birth_year: number | null;
  /** Null means no catch-up reminder. */
  catch_up_days: number | null;
  last_contact_on: string | null;
  gift_ideas: string[];
  notes: string;
  archived: boolean;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

// ---------- Phase 5: Home and documents ----------

export type HomeKind = "renewal" | "warranty" | "chore" | "travel";

export type HomeItemRow = {
  id: string;
  kind: HomeKind;
  title: string;
  notes: string;
  /** Renewal or warranty end, chore due date, or travel start. */
  item_date: string | null;
  /** Travel end. */
  end_date: string | null;
  repeat_every_days: number | null;
  last_done_on: string | null;
  done: boolean;
  archived: boolean;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ShoppingItemRow = {
  id: string;
  list_name: string;
  name: string;
  quantity: string;
  done: boolean;
  sort_order: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type DocumentCategory = "identity" | "insurance" | "property" | "vehicle" | "finance" | "other";

export type DocumentRow = {
  id: string;
  title: string;
  category: DocumentCategory;
  expires_on: string | null;
  notes: string;
  /** Path in the private documents bucket. Null when only the details are kept. */
  file_path: string | null;
  file_name: string;
  file_type: string;
  file_size: number | null;
  home_item_id: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

// ---------- Calendar (migration 0007) ----------

/** The repeat rule as stored in calendar_events.repeat. Weekdays: 0 = Monday ... 6 = Sunday. */
export type CalendarRepeatJson = { kind: "daily" | "weekly" | "monthly" | "yearly"; interval: number; weekdays?: number[] };

export type CalendarEventRow = {
  id: string;
  user_id: string;
  title: string;
  /** UTC. For an all-day event, local midnight of its first day. */
  starts_at: string;
  /** UTC, or null. For an all-day event, local midnight after its last day (exclusive). */
  ends_at: string | null;
  all_day: boolean;
  place: string;
  notes: string;
  life_area: string | null;
  repeat: CalendarRepeatJson | null;
  /** The last instant a repeating event may start, or null for no end. */
  repeat_until: string | null;
  /** Minutes before the start when the reminder fires, or null for none. */
  reminder_minutes: number | null;
  ics_uid: string | null;
  series_id: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type CalendarExceptionRow = {
  id: string;
  user_id: string;
  event_id: string;
  /** UTC start of the occurrence this row changes. */
  occurrence_start: string;
  kind: "skip" | "override";
  override: Record<string, unknown> | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
};
