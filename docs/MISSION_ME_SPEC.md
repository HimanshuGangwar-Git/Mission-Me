# MISSION ME: full app spec, and build instructions for Phase 1

You are building "Mission Me", my personal life-management app. This message has the design of the COMPLETE app, but you will build only PHASE 1 now.

Before you write any code:
1. Save this whole message, word for word, as docs/MISSION_ME_SPEC.md. Later phases will refer to it.
2. Show me a short plan: folder structure, database tables, order of work.
3. If something would block you, ask me. Otherwise make a sensible choice, record it in docs/DECISIONS.md, and continue.

---

## 1. What the app is

One place where I plan my day, log what I actually did, and get honest feedback on how the day went. It covers tasks, work, money, health, habits, goals, Instagram and YouTube content, and the rest of my life.

The daily loop is the heart of the app. Everything else supports it:

- **Morning (about 1 minute):** see yesterday's leftovers, choose my top 3 "missions", see today's schedule.
- **During the day (a few seconds each time):** tick things off and quickly log tasks, expenses, water, workouts and ideas.
- **Night (about 2 minutes):** "Debrief". Confirm what I did, add anything missed, rate mood and energy, then receive my score and feedback.

Rules for every feature:
- Any common log takes no more than 2 taps or one typed line from the Today screen.
- Never ask me for something the app already knows.
- If I miss days, never punish me. Show "Welcome back, start from today" and let me clear old items in one tap.
- Never invent data. If I logged nothing, say there is not enough data. Do not guess.

## 2. Tech stack

- Next.js (current stable, App Router) with TypeScript in strict mode
- Tailwind CSS, accessible headless components, Motion for animation
- Supabase: Postgres, Auth, Storage, Row Level Security
- Installable PWA, designed for the phone first, with a proper laptop layout
- Deployed on Vercel
- Zod for validation, Vitest for logic tests, Playwright for end-to-end tests
- Claude API for feedback (Phase 2), called only from the server

Regional settings: Indian rupees with Indian digit grouping (₹1,25,000), timezone Asia/Kolkata, week starts Monday, dates like 14 Jan 2027. Store timestamps in UTC. Work out "today" in my timezone, with a configurable day-end time (default 3:00 am), so work logged at 1 am counts for the day before.

## 3. Navigation

Replaces the earlier navigation (decision 83). Phone: a bottom bar with five items.

1. **Today**: the 24-hour dial (noon at the top, midnight at the bottom), then top three and the next reminder. The "Review" pill opens today's review.
2. **Calendar**: month, week and day views.
3. **+ (centre button)**: Add anything. One box saves a task, event, reminder, note, expense, work log, health entry, content idea or timer, and shows what will be saved before it is saved.
4. **Notes**: two-column coloured notes, checklists and search.
5. **All**: the Everything screen. One search box, then a tile for every built tool with live information (for example "4 left today"). I can reorder and hide tiles. Tools that are not built have no tile.

Laptop (1024px and wider): the bottom bar becomes a left sidebar listing every tool. Today shows three columns: the dial; today's agenda and top three; reminders and a quick note. The phone layout is never stretched.

Settings opens from the gear icon in the top area. In Settings I can switch any Life module off, and it then disappears from the whole app, from All, from the sidebar and from the score. Life modules are Money, Health, Work, Content, Habits, Journal, Learning, People, and Home & Documents. Clock, Reminders and the month and year reviews are reached from All or the sidebar.

## 4. Screens and features (complete app)

### Today
- Header: greeting, date, and the live "Sky" (see section 6)
- Day path: a curved line from wake-up to sleep, with my time blocks and tasks on it and a marker showing now. Tap an item to open it. Drag to reschedule.
- Top 3 missions: large cards, swipe right to complete, swipe left to move to tomorrow. Also provide normal buttons for both.
- Habits row: one tap to complete, long-press for details
- Quick tiles: safe to spend today, water, sleep, next content item due
- After my chosen debrief time (default 9:30 pm), a "Start debrief" card appears at the top

### Quick Add
One text box that understands plain typing, with a preview I can correct before saving:
- "lunch 250 upi" → expense, ₹250, Food, UPI
- "call bank tomorrow 11am" → task with date and time
- "worked on budget report 2h" → completed work log, 2 hours
- "ran 4 km" → workout
- "reel idea: morning routine" → content idea

Use a rules-based parser first so it is instant, free and works offline. If it is unsure, show type buttons instead of guessing. Voice input where the browser supports it.

### Plan
- Day, week and month calendar with time blocking
- Tasks: title, notes, life area, project, priority, due date, estimated and actual time, subtasks, repeat rules, attachments
- Inbox for things with no date
- Projects with progress. Goals: yearly goal → monthly milestone → weekly step → task.
- If planned hours exceed my free hours, warn me and suggest what to move

### Money
- Accounts (cash, bank, credit card, wallet). Name and last 4 digits only. Never store full card or account numbers.
- Income, expenses, transfers, categories, payment mode, receipt photo
- Monthly budget for each category, with warnings at 80% and 100%
- Bills, EMIs and subscriptions with due dates and reminders
- Savings goals, money lent and borrowed, investments (values entered by hand), net worth
- Bank statement CSV import with column mapping and duplicate detection
- Transfers between my own accounts must never count as income or expense
- **Safe to spend today** = (planned monthly income − savings target − this month's fixed bills − flexible spending already made this month before today) ÷ days left in the month including today, then minus today's flexible spending. If the result is negative, show plainly how much I am over.

### Health
- Sleep, water, steps, workouts, meals (simple text or photo note), mood, energy, optional weight
- Medicine and appointment reminders
- Trends in plain language. No diagnosis or medical advice. For health worries, suggest a doctor.
- Manual entry only for now. Keep the data layer ready for a health-platform connection later.

### Work
- Work log: what I did, project, time spent, result
- Focus timer that creates a work log automatically
- Meetings and follow-ups
- One-tap "Copy today's work summary" as clean text I can send to someone
- Do not connect to any of my office apps

### Content (Instagram and YouTube)
- Board: Idea → Script → Shoot → Edit → Ready → Posted
- Each item: platform (Reel, Post, Story, Short, Long video), hook, script, shot list, caption, hashtags, title, description, thumbnail or cover, reference links, publish date
- Content calendar with gaps highlighted. Production steps become tasks in Plan automatically.
- Reusable templates and checklists; one idea can become several platform versions
- After posting: enter views, likes, comments, saves, followers gained; show which topics and formats perform best
- Planning only. No automatic publishing. Put an export function behind a clean interface so I can connect my separate "Social Desk" app later.

### Other modules
- **Habits:** daily, weekly or X times a week; streaks with 2 "rest passes" a month so one bad day does not break everything
- **Journal:** daily entry, prompts, photos, gratitude, search
- **Learning:** books, courses, skills, progress, notes
- **People:** birthdays, catch-up reminders, gift ideas
- **Home & Documents:** renewals, warranties, chores, shopping lists, travel plans

### Review
- Day, week, month and year views, score history, time by life area, planned against actual
- Weekly review: what went well, what slipped, one change to make next week
- Global search across everything

## 5. Score and feedback

### Daily score (0 to 100)
Calculate this in one pure, fully tested TypeScript function. AI never decides the score.

| Part | Weight | How it is measured |
|---|---|---|
| Top 3 missions | 30 | completed ÷ chosen |
| Other tasks planned for today | 15 | completed ÷ planned |
| Habits | 20 | completed ÷ due today |
| Health | 15 | average progress to my own sleep, water and movement targets, each capped at 100% |
| Money | 10 | 5 for logging spending or confirming "no spend", 5 for staying within safe to spend |
| Debrief | 10 | completed or not |

- Leave out any part that is switched off or had nothing due, and rescale the remaining weights to 100.
- If fewer than 3 parts have data, show "Not enough logged to score today" and no number.
- I can mark a Rest Day. It is not scored and does not break streaks.
- Tapping the score shows exactly how it was calculated.
- Moving a task to tomorrow before the debrief is allowed, but show how many times it has been moved. At 3 moves ask: do it, shrink it, or drop it?

### Feedback
Always in this structure:
1. One-line summary of the day
2. What went well (from real entries)
3. What slipped (stated plainly)
4. One pattern, only if there are at least 7 days of data to support it
5. One specific action for tomorrow, with an "Add to tomorrow" button

Tone: an honest, warm coach. No empty praise, no shaming.

Phase 1 uses well-written rules-based feedback. Phase 2 adds the Claude API:
- Server-side only, using ANTHROPIC_API_KEY, with the model name in an environment variable (default claude-haiku-5-5)
- Send only the summary needed. Do not send journal text or money details unless I switch each one on in Settings.
- Structured output validated with Zod. Every number it states must come from data we supplied.
- Save the result so it does not run again on each page open. Fall back to rules-based feedback if the call fails.
- Show monthly AI usage in Settings, with a limit I can set

## 6. Visual design

Replaces the earlier visual design (decision 83). The Sky, the stars, the constellation and the marigold theme have been removed. The app must feel good enough that I want to open it. It must not look like an office dashboard or a generic template.

**Layout:** every main screen has a coloured top area, with the most important thing shown large, and a white sheet below it with 28px top corners. Lists are plain rows. Tiles are used only on All and Notes. Laptop (1024px and wider) uses the sidebar and three columns on Today, never a stretched phone screen.

**Colours:** deep blue is the default palette.
- Top area #17356B. Dial ring and quiet buttons #2B5196. Text on the top area #FFFFFF. Selected or main button on the top area #A9D6FF with text #10213F.
- Sheet #FFFFFF. Text on the sheet #10213F. Secondary text #52607A.
- Dial arcs: sleep #0B1D40, work #7CC4FF, health #FF8A78, content #C3B2FF, personal and money #7BE0C3.
- Soft tiles on white: blue #D3E8FF, mint #CFF3E7, lavender #DDD4FF, coral #FFD9D1, grey-blue #E6EEFB.
- Strong marks on white: blue #2F6BFF, green #0B7A66, red #D9482F, violet #6E56D9. Red text uses the darker #B3321B so it meets contrast.
- Light sky and berry are defined in the stylesheet and switch on with a single attribute on the page, so the palette can change later in one place.
- Dark mode keeps the top area. The sheet becomes a darker shade of the same blue and text is lightened. It is designed, not inverted.
- Colour is never the only signal: every life area also has an icon or label. Text must meet WCAG AA contrast.

**Type:** Gabarito for titles and large numbers. Figtree for everything else. Tabular numbers for time and money. Nothing below 13px. Body text 16px.

**Shapes and icons:** buttons and inputs are fully rounded and 44–48px high. Simple line icons, never emoji. No gradients, drop shadows, glass effects or all-caps labels.

**Interaction:**
- Movement only as a reply to something I do, and under 300 ms. Reduced-motion settings are respected.
- Debrief: full-screen, one question at a time, ending with the score counting up.
- Undo for 5 seconds after every complete, move or delete.
- Update the screen immediately and save in the background.

**Every screen needs:** a loading state, an error state that says how to fix the problem, and an empty state with one useful next action. Touch targets at least 44px. Full keyboard use on laptop.

## 7. Data, privacy and safety

- Every table has user_id, created_at and updated_at. Row Level Security is on for every table, so a user can read and write only their own rows.
- Private Storage buckets with signed links
- Email and password login with password reset. New sign-ups limited to addresses in an ALLOWED_EMAILS environment variable, checked on the server.
- Optional app-lock PIN, stored hashed. Also a "hide amounts" button for money.
- Secret keys never reach the browser and never enter git. Provide .env.example.
- Export all my data as JSON and CSV. Delete account with typed confirmation.
- Store money as whole paise (integers), never decimals
- All database changes as SQL migration files in supabase/migrations
- Offline: Today opens from cache, Quick Add entries queue on the device and sync later without duplicates

## 8. Build phases

- **Phase 1 (build now):** foundation, design system, login, Today, Quick Add, tasks, habits, basic money, basic health, work log, debrief, score, rules-based feedback, basic review
- **Phase 2:** Claude API feedback, weekly review, reminders and push notifications, full calendar and time blocking, projects and goals
- **Phase 3:** complete Money module
- **Phase 4:** complete Content module
- **Phase 5:** Journal, Learning, People, Home & Documents, complete Health, global search, final polish

---

# BUILD PHASE 1 NOW

Scope:
1. Project setup, design tokens, light and dark themes, navigation, PWA install
2. Login, allowed emails, and short onboarding: name, wake and sleep times, debrief time, life areas to use, 3 starter habits, optional monthly income, savings target and fixed bills total
3. Today screen with Sky, day path, top 3 missions, habits and quick tiles
4. Quick Add with the rules-based parser and preview
5. Plan: task list, inbox, simple day view, repeating tasks
6. Basic Money: add, edit and delete income and expenses, categories, monthly total, safe to spend
7. Basic Health: sleep, water, workout, mood, energy
8. Work log with "Copy today's work summary"
9. Debrief flow, score, rules-based feedback, saved constellation
10. Review: daily history, 7-day and 30-day score trend
11. Settings: profile, module switches, targets, theme, data export, delete account

For features from later phases, do not show dead buttons or fake pages. Hide them until they work. Do not fill my account with sample data. If you need test data, use a separate seed script for the test user only.

I am not an experienced developer. Whenever I must do something myself (Supabase, environment variables, Vercel), stop and give me exact click-by-click steps, one stage at a time, and wait until I confirm.

# TEST EVERYTHING BEFORE COMMIT AND PUSH

Do not commit until all of this passes:
1. Type check, lint and production build with zero errors
2. Unit tests for the score (including missing parts, rest day and too little data), safe to spend (including month end and overspending), the Quick Add parser (at least 30 examples), repeating tasks, and the 3:00 am day-end rule
3. End-to-end tests: sign up → onboarding → set 3 missions → complete them → add an expense → complete the debrief → see the score → find it in Review
4. Security test: a second user cannot read or change the first user's data in any table, and a blocked email cannot sign up
5. Offline test: add 3 entries offline, reconnect, confirm each is saved exactly once
6. Visual check with screenshots of every screen at 390px and 1440px, in light and dark themes. Look at them and fix overlaps, cut-off text and poor contrast.
7. Confirm that no secret key is in the code or git history

Fix whatever fails and run the full set again. Then commit with a clear message and push the branch. If there is no GitHub remote yet, give me the exact steps to create one, then push. Do not merge into main.

Finish with: what was built, test results, anything not working or left out, and exact steps to open the app on my laptop and install it on my phone.
