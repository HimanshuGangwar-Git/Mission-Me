# Decisions log

Choices made without asking, so they can be reviewed and changed.

| # | Decision | Why |
|---|---|---|
| 1 | Repo starts with an empty `main` branch. First commit on `main` holds only the spec, docs and `.gitignore`. Phase 1 work lives on `feature/mission-me-phase-1`. | Spec asks for a feature branch and no merge into main. |
| 2 | Git identity comes from the local git config (`HimanshuGangwar1407`). | Not changed; can be fixed with `git config user.name` if the author should differ. |
| 3 | Money is stored as integer paise (`bigint`). | Spec: never decimals. |
| 4 | "Today" = local date in Asia/Kolkata, shifted back by the day-end time (default 03:00). | Spec section 2. |
| 5 | Score and feedback are pure TypeScript functions in `src/lib/`, separate from UI and database. | Spec: AI never decides the score; logic must be unit-testable. |
| 6 | Quick Add parser is rules-based only (Phase 1). | Spec: instant, free, offline. |
| 7 | Later-phase modules are hidden in the UI, not shown as dead pages. | Spec section 4 and Phase 1 scope. |
| 8 | Supabase, Vercel and GitHub remote setup are done by the user, click-by-click, one stage at a time. | Spec: user is not an experienced developer; these need the user's accounts. |
| 9 | Database: a trigger creates the profile row on sign-up. | Keeps profile creation on the server side, so the app never has to create it from the browser. |
| 10 | Every table has user_id, created_at, updated_at, RLS on, and owner-only policies. Anon has no access. | Spec section 7. |
| 11 | Migrations: one file `supabase/migrations/0001_phase1_foundation.sql`. Run by hand in the Supabase SQL editor (no CLI). | Keeps setup to copy-and-run for a non-developer. |
| 12 | Score: a debrief only counts as a part of the score once it is completed. Before that it is left out. | Otherwise an unfinished debrief would drag the score down before the day is over. |
| 13 | Score part points are rounded to one decimal, so the listed points can differ from the total by 0.1 to 0.3. | The total is computed from exact values and rounded once. |
| 14 | Health movement counts only when a workout has a duration. A workout without minutes is logged but not scored. | Never invent data. |
| 15 | Money: the safe-to-spend formula treats all expenses as flexible. Fixed bills come only from the total set in Settings. | Itemised bills, EMIs and transfers arrive in Phase 3. |
| 16 | Money: no transfers, accounts, budgets or CSV import in Phase 1. | Spec puts the complete Money module in Phase 3. |
| 17 | Quick Add writes always go through an on-device queue, keyed by a client UUID and sent with an upsert on that id. | Offline entries sync exactly once, even after a retry. |
| 18 | Quick Add content ideas are saved to Inbox with the title prefixed "Idea:" and life area Content. | The Content module is Phase 4. Nothing is lost, and nothing dead is shown. |
| 19 | "Clear old items" moves overdue tasks to Inbox (reversible), instead of deleting them. | Never punish, never destroy. Undo is available for 5 seconds. |
| 20 | Repeating tasks: when one is completed, the next occurrence is created from the completion date. | Simple, predictable, and each step is undoable. |
| 21 | Moved 3 times: the app asks do it, shrink it (halves the estimate, minimum 15 minutes), or drop it (undoable). | Spec section 5. |
| 22 | Habit streak: a missed day uses one of 2 rest passes of that calendar month. Trailing misses do not count. | Spec section 4, Habits. |
| 23 | "Several times a week" habits start at a target of 3 times a week and are due until that many are done. | A default so the target is never blank. |
| 24 | Drag to reschedule on the day path is not in Phase 1. The day path is view-only, with a list of the same items below it. | Keeps Phase 1 tight. Plan has a day view with move actions. |
| 25 | Weekly review, reminders, and push notifications are not in Phase 1. | Spec puts them in Phase 2. |
| 26 | Rules-based feedback only, built from real entries. The "pattern" line appears only with 7+ scored days. | Spec section 5. Claude API is Phase 2. |
| 27 | Session cookies and the service worker: signed-in pages can be kept by the browser for offline use. On a shared device, sign out. | Offline Today requires caching the page. Documented so the trade-off is visible. |
| 28 | Test tooling: Vitest 3.x. Vitest 4.1 would not register suites in this Windows setup. | Verified by running the tests. |
| 29 | Sign-up and sign-in both check ALLOWED_EMAILS on the server before Supabase is called. | A blocked email cannot create an account or sign in. |
| 30 | Visual checks use a local stand-in for the Supabase endpoints (scripts/mock-supabase.mjs). It is not used in production. | Lets every screen be rendered and screenshotted without a live project. |
| 31 | Table access for signed-in users is granted explicitly in migration 0002. This project does not expose new tables automatically, so the first run failed with "permission denied". RLS still limits rows to their owner. | Found by the live end-to-end run. The mock did not check permissions. |
| 32 | Test accounts are created through the Supabase admin API with email confirmed and random passwords stored only in .env.local. | Lets the tests sign in without sending any email. |
| 33 | Phase 2 starts from feature/mission-me-phase-1, not main. main has only the spec commit, and origin has no main branch. | Starting from main would drop all Phase 1 code. |
| 34 | Overload warning: free time is the awake time between wake-up and sleep. Tasks without an estimate count as zero, and the number of them is shown. | No time is invented. Suggestions move the biggest ordinary tasks first and keep missions. |
| 35 | Claude feedback runs once per debrief. A failed or limited call keeps the rules-based feedback. Default limit is 30 calls a month, and it can be changed. Journal text and money facts are off until switched on. | Spec section 5. Keeps cost and privacy under control. |
| 36 | Reminders are off until switched on. Quiet hours can cross midnight. Default daily maximum is 3. A reminder is sent only within 15 minutes of its time and only when it has something to say. | Spec: quiet hours and daily maximum. The 15-minute window means any scheduler that runs at least every 15 minutes sends each reminder. The scheduler is not chosen yet. |
| 37 | Migration 0003 grants table access explicitly. The server (AI route and reminder job) writes ai_usage and reminder_log with the service role. The owner can read them but not change them, so the monthly AI limit cannot be reset from the browser. | Same lesson as 0002. Row Level Security still limits each user to their own rows. |

