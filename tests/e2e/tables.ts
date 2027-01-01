// Every table that holds a user's data, and every private bucket that holds their files.
// The two-user test seeds a row in each table and checks that user B cannot reach it. The unit test
// tests/unit/phase5-data-safety.test.ts checks this list against the migrations, so a new table cannot be missed.

export const USER_TABLES = [
  // Plan, habits, health and money (migrations 0001 to 0004)
  "profiles", "habits", "habit_logs", "tasks", "work_logs", "money_entries", "health_logs", "day_states", "debriefs",
  "accounts", "savings_goals", "investments", "obligations", "import_batches", "transfers", "budgets", "loans", "loan_payments",
  // Earlier internal tables (migration 0003)
  "ai_usage", "push_subscriptions", "reminder_log", "projects", "goals",
  // Content (migration 0005)
  "content_items", "content_versions", "content_steps", "content_templates", "content_performance", "content_settings",
  // Phase 5 (migration 0006)
  "health_medicines", "health_dose_logs", "health_appointments", "journal_entries", "learning_items", "learning_notes",
  "people", "home_items", "shopping_items", "documents",
  // Calendar (migration 0007)
  "calendar_events", "calendar_exceptions",
  // Reminders (migration 0008)
  "reminders", "reminder_sends",
] as const;

// Private buckets. Each file sits in a folder named by its owner's user id.
export const USER_BUCKETS = ["receipts", "content-covers", "journal-photos", "health-photos", "documents"] as const;
