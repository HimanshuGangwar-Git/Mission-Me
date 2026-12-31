# Mission Me

A personal life-management app: plan the day, log what you did, get an honest look at how it went.

- Phase 1 (this branch): foundation, Today with the Sky, Quick Add, Plan, Money, Health, Work, Habits, the debrief and score, Review, Settings.
- Stack: Next.js (App Router) with TypeScript, Tailwind, Supabase (Postgres, Auth, RLS), Vitest, Playwright.

## Documents

- [docs/MISSION_ME_SPEC.md](docs/MISSION_ME_SPEC.md): the full app spec
- [docs/DECISIONS.md](docs/DECISIONS.md): choices made along the way
- [docs/SETUP.md](docs/SETUP.md): click-by-click setup, one stage at a time

## Commands

```bash
npm install
npm run dev          # http://localhost:3000 (needs .env.local, see docs/SETUP.md)
npm run typecheck
npm run lint
npm test             # unit tests (score, safe to spend, Quick Add parser, repeats, day-end rule, habits)
npm run build
npm run test:e2e     # needs a real Supabase project and test accounts
```
