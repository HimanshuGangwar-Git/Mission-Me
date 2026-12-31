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
