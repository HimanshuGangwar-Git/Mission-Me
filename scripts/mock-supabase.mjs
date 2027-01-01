// Local stand-in for the Supabase REST and Auth endpoints. Used ONLY to render screens for a visual check.
// It returns one fake signed-in user, and visual-check rows for the Money, Content, Journal, Learning, People, Home,
// Documents and Health screens. The rows live only in this process's memory and are never written to a real account.
// It is not used in production.
import { createServer } from "node:http";

const PORT = Number(process.env.MOCK_PORT ?? 54321);
const USER_ID = "00000000-0000-4000-8000-000000000001";
const user = {
  id: USER_ID,
  aud: "authenticated",
  role: "authenticated",
  email: "visual-check@example.com",
  app_metadata: {},
  user_metadata: {},
  created_at: "2027-01-01T00:00:00Z",
};
const profile = {
  user_id: USER_ID,
  display_name: "Visual",
  timezone: "Asia/Kolkata",
  day_end_time: "03:00:00",
  wake_time: "07:00:00",
  sleep_time: "23:00:00",
  debrief_time: "21:30:00",
  life_areas: ["Work", "Money", "Health", "Personal"],
  disabled_modules: [],
  monthly_income_paise: 12500000,
  savings_target_paise: 2500000,
  fixed_bills_paise: 0,
  water_target_ml: 2500,
  sleep_target_minutes: 480,
  movement_target_minutes: 30,
  theme: "system",
  onboarded_at: "2027-01-01T00:00:00Z",
};

// ---------- Visual-check money rows, relative to today (Asia/Kolkata) ----------
const todayKey = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const [yy, mm, dd] = todayKey.split("-").map(Number);
const dayOfMonth = dd;
const monthStart = `${yy}-${String(mm).padStart(2, "0")}-01`;
const ago = (months) => {
  const index = yy * 12 + (mm - 1) - months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}-01`;
};
/** A date in this month, on day k (never after today). */
const onDay = (k) => `${yy}-${String(mm).padStart(2, "0")}-${String(Math.max(1, Math.min(k, dayOfMonth))).padStart(2, "0")}`;
const future = (days) => {
  const d = new Date(Date.UTC(yy, mm - 1, dd + days));
  return d.toISOString().slice(0, 10);
};
const stamp = "2027-01-01T00:00:00Z";
const base = (id) => ({ id, user_id: USER_ID, created_at: stamp, updated_at: stamp });

// ---------- Visual-check content rows (Phase 4) ----------
function contentFixtures() {
  const cover = `${USER_ID}/c-idea-5/cover.svg`;
  const item = (id, over) => ({
    ...base(id),
    name: "Visual idea",
    stage: "idea",
    sort_order: 0,
    format: "reel",
    topic: "",
    publish_date: null,
    hook: "",
    script: "",
    shot_list: "",
    caption: "",
    hashtags: "",
    publish_title: "",
    description: "",
    reference_links: "",
    cover_path: null,
    template_id: null,
    deleted_at: null,
    ...over,
  });
  const taskRow = (id, over) => ({
    ...base(id),
    title: "",
    notes: "Made from the content board.",
    life_area: "content",
    priority: 2,
    planned_date: null,
    planned_time: null,
    estimated_minutes: null,
    mission_date: null,
    move_count: 0,
    repeat_kind: "none",
    repeat_days: [],
    repeat_interval: null,
    repeat_day: null,
    status: "open",
    completed_at: null,
    deleted_at: null,
    ...over,
  });
  return {
    content_items: [
      item("c-idea-1", { name: "Morning walk reel", topic: "Health", hook: "Stop scrolling at 6am", caption: "A short walk, every day.", hashtags: "#morning #health", reference_links: "https://example.com/a\nhttps://example.com/b" }),
      item("c-idea-2", { name: "Budget in five minutes", stage: "script", format: "short", topic: "Money", publish_date: future(3) }),
      item("c-idea-3", { name: "Cheap lunch ideas", stage: "shoot", format: "post", topic: "Money", publish_date: future(5) }),
      item("c-idea-4", { name: "Ten weeks of saving", stage: "edit", format: "long_video", topic: "Money", publish_date: future(9) }),
      item("c-idea-5", { name: "Sleep routine", stage: "ready", topic: "Health", publish_date: future(12), cover_path: cover }),
      item("c-idea-6", { name: "Sunday reset", stage: "posted", format: "story", topic: "Habits", publish_date: onDay(2) }),
      item("c-idea-7", { name: "Deleted idea", deleted_at: stamp }),
    ],
    content_versions: [
      { ...base("v-1"), item_id: "c-idea-1", format: "short", publish_date: future(4), status: "planned", posted_on: null, deleted_at: null },
      { ...base("v-2"), item_id: "c-idea-5", format: "post", publish_date: future(13), status: "posted", posted_on: onDay(1), deleted_at: null },
    ],
    content_steps: [
      { ...base("s-1"), item_id: "c-idea-2", title: "Write the script", lead_days: 5, sort_order: 0, task_id: "t-1", done: false, deleted_at: null },
      { ...base("s-2"), item_id: "c-idea-2", title: "Film the take", lead_days: 3, sort_order: 1, task_id: "t-2", done: true, deleted_at: null },
      { ...base("s-3"), item_id: "c-idea-2", title: "Edit and add captions", lead_days: 1, sort_order: 2, task_id: null, done: false, deleted_at: null },
      { ...base("s-4"), item_id: "c-idea-5", title: "Make the thumbnail", lead_days: 2, sort_order: 0, task_id: null, done: true, deleted_at: null },
    ],
    content_templates: [
      { ...base("tp-1"), name: "Weekly reel", format: "reel", topic: "Money", steps: [{ title: "Script", lead_days: 5 }, { title: "Film", lead_days: 3 }, { title: "Edit", lead_days: 1 }], deleted_at: null },
      { ...base("tp-2"), name: "Long video deep dive", format: "long_video", topic: "", steps: [], deleted_at: null },
    ],
    content_performance: [
      { ...base("p-1"), item_id: "c-idea-6", version_id: null, format: "story", topic: "Money", posted_on: onDay(2), views: 1200, likes: 90, comments: 12, saves: 30, followers_gained: 8, note: "Visual note", deleted_at: null },
      { ...base("p-2"), item_id: null, version_id: null, format: "reel", topic: "Health", posted_on: onDay(1), views: 800, likes: 60, comments: 5, saves: 20, followers_gained: 3, note: "", deleted_at: null },
      { ...base("p-3"), item_id: null, version_id: null, format: "reel", topic: "Money", posted_on: onDay(1), views: 0, likes: 0, comments: 0, saves: 0, followers_gained: 0, note: "", deleted_at: null },
    ],
    content_settings: [{ user_id: USER_ID, posts_per_week: 3, created_at: stamp, updated_at: stamp }],
    tasks: [
      taskRow("t-1", { title: "Content: Budget in five minutes · Write the script", planned_date: future(-2) }),
      taskRow("t-2", { title: "Content: Budget in five minutes · Film the take", planned_date: future(0), status: "done", completed_at: stamp }),
    ],
  };
}

// ---------- Visual-check rows for Phase 5: Journal, Learning, People, Home and Documents, Health, Search ----------
const shiftDays = (key, n) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const dateParts = (key) => {
  const [, m, d] = key.split("-").map(Number);
  return { month: m, day: d };
};
/** A Kolkata wall-clock time as a UTC timestamp, the way the app stores appointments. */
const kolkataIso = (dateKey, hhmm) => {
  const [y, mo, d] = dateKey.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h, mi) - 330 * 60000).toISOString();
};

function phase5Fixtures() {
  const journalPhoto = `${USER_ID}/journal-visual/photo-1.svg`;
  const mealPhoto = `${USER_ID}/meal-visual/photo-1.svg`;
  const row = (id, over) => ({ ...base(id), ...over });
  const alexBirthday = dateParts(shiftDays(todayKey, 10));
  const momBirthday = dateParts(shiftDays(todayKey, 1));

  const history = [];
  for (let i = 1; i <= 13; i++) {
    const date = shiftDays(todayKey, -i);
    history.push(row(`hl-sleep-${i}`, { log_date: date, kind: "sleep", value: 400 + ((i * 37) % 90), title: "", photo_path: null, source: "manual", deleted_at: null }));
    history.push(row(`hl-steps-${i}`, { log_date: date, kind: "steps", value: 6000 + ((i * 531) % 3000), title: "", photo_path: null, source: "manual", deleted_at: null }));
    history.push(row(`hl-water-${i}`, { log_date: date, kind: "water", value: 1800 + ((i * 113) % 700), title: "", photo_path: null, source: "manual", deleted_at: null }));
    if (i % 2 === 0) history.push(row(`hl-weight-${i}`, { log_date: date, kind: "weight", value: 68400 - i * 25, title: "", photo_path: null, source: "manual", deleted_at: null }));
  }

  return {
    journal_entries: [
      row("j-today", { entry_date: todayKey, prompt: "What made you smile today?", body: "Walked to the market and the morning light was perfect. Made a quick lunch that actually tasted good.", gratitude: ["Sunshine", "A call from Mum", "Good lunch"], photo_paths: [journalPhoto], deleted_at: null }),
      row("j-1", { entry_date: shiftDays(todayKey, -1), prompt: "One small win from this week.", body: "Finished the first chapter of the book.", gratitude: ["Quiet morning"], photo_paths: [], deleted_at: null }),
      row("j-2", { entry_date: shiftDays(todayKey, -2), prompt: "Who helped you recently?", body: "", gratitude: [], photo_paths: [], deleted_at: null }),
      row("j-deleted", { entry_date: shiftDays(todayKey, -3), prompt: "Deleted", body: "Should not show", gratitude: [], photo_paths: [], deleted_at: stamp }),
    ],
    learning_items: [
      row("l-book", { title: "Atomic Habits", kind: "book", provider: "James Clear", status: "in_progress", progress_current: 120, progress_total: 320, unit: "pages", target_date: shiftDays(todayKey, 30), started_on: shiftDays(todayKey, -10), finished_on: null, archived: false, deleted_at: null }),
      row("l-course", { title: "Intro to statistics", kind: "course", provider: "Online course", status: "in_progress", progress_current: 12, progress_total: 12, unit: "lessons", target_date: null, started_on: shiftDays(todayKey, -20), finished_on: null, archived: false, deleted_at: null }),
      row("l-skill", { title: "Sketching", kind: "skill", provider: "", status: "planned", progress_current: 0, progress_total: null, unit: "sessions", target_date: shiftDays(todayKey, 60), started_on: null, finished_on: null, archived: false, deleted_at: null }),
      row("l-done", { title: "Deep Work", kind: "book", provider: "Cal Newport", status: "done", progress_current: 250, progress_total: 250, unit: "pages", target_date: null, started_on: shiftDays(todayKey, -60), finished_on: shiftDays(todayKey, -5), archived: false, deleted_at: null }),
      row("l-old", { title: "Old archived course", kind: "course", provider: "", status: "planned", progress_current: 0, progress_total: 8, unit: "lessons", target_date: null, started_on: null, finished_on: null, archived: true, deleted_at: null }),
    ],
    learning_notes: [
      row("ln-1", { item_id: "l-book", body: "Two-minute rule: start small.", deleted_at: null }),
      row("ln-2", { item_id: "l-book", body: "Habit stacking works best after coffee.", deleted_at: null }),
    ],
    people: [
      row("p-alex", { name: "Alex Rivera", relationship: "Friend", birth_month: alexBirthday.month, birth_day: alexBirthday.day, birth_year: 1990, catch_up_days: 30, last_contact_on: shiftDays(todayKey, -40), gift_ideas: ["Climbing class voucher", "Good coffee beans"], notes: "Loves hiking.", archived: false, deleted_at: null }),
      row("p-priya", { name: "Priya Nair", relationship: "Colleague", birth_month: null, birth_day: null, birth_year: null, catch_up_days: null, last_contact_on: null, gift_ideas: [], notes: "", archived: false, deleted_at: null }),
      row("p-mum", { name: "Mum", relationship: "Family", birth_month: momBirthday.month, birth_day: momBirthday.day, birth_year: 1960, catch_up_days: 7, last_contact_on: shiftDays(todayKey, -2), gift_ideas: ["Photo book"], notes: "", archived: false, deleted_at: null }),
      row("p-old", { name: "Old contact", relationship: "", birth_month: null, birth_day: null, birth_year: null, catch_up_days: 90, last_contact_on: null, gift_ideas: [], notes: "", archived: true, deleted_at: null }),
    ],
    home_items: [
      row("h-warranty", { kind: "warranty", title: "Laptop warranty", notes: "Receipt is in Documents.", item_date: shiftDays(todayKey, 12), end_date: null, repeat_every_days: null, last_done_on: null, done: false, archived: false, deleted_at: null }),
      row("h-insurance", { kind: "renewal", title: "Car insurance renewal", notes: "", item_date: shiftDays(todayKey, -2), end_date: null, repeat_every_days: null, last_done_on: null, done: false, archived: false, deleted_at: null }),
      row("h-chore", { kind: "chore", title: "Clean the water filter", notes: "", item_date: todayKey, end_date: null, repeat_every_days: 30, last_done_on: shiftDays(todayKey, -30), done: false, archived: false, deleted_at: null }),
      row("h-chore-2", { kind: "chore", title: "Take out the recycling", notes: "", item_date: shiftDays(todayKey, 2), end_date: null, repeat_every_days: 7, last_done_on: null, done: false, archived: false, deleted_at: null }),
      row("h-trip", { kind: "travel", title: "Weekend in the hills", notes: "Book the train.", item_date: shiftDays(todayKey, 20), end_date: shiftDays(todayKey, 23), repeat_every_days: null, last_done_on: null, done: false, archived: false, deleted_at: null }),
    ],
    shopping_items: [
      row("s-1", { list_name: "Groceries", name: "Milk", quantity: "2 litres", done: false, sort_order: 1, deleted_at: null }),
      row("s-2", { list_name: "Groceries", name: "Bread", quantity: "", done: false, sort_order: 2, deleted_at: null }),
      row("s-3", { list_name: "Groceries", name: "Eggs", quantity: "12", done: true, sort_order: 3, deleted_at: null }),
      row("s-4", { list_name: "Hardware", name: "Picture hooks", quantity: "", done: false, sort_order: 4, deleted_at: null }),
    ],
    documents: [
      row("d-passport", { title: "Passport", category: "identity", expires_on: shiftDays(todayKey, 200), notes: "", file_path: `${USER_ID}/doc-visual/passport.pdf`, file_name: "passport.pdf", file_type: "application/pdf", file_size: 240000, home_item_id: null, deleted_at: null }),
      row("d-insurance", { title: "Health insurance policy", category: "insurance", expires_on: shiftDays(todayKey, 10), notes: "Renewal form is in the folder.", file_path: null, file_name: "", file_type: "", file_size: null, home_item_id: "h-insurance", deleted_at: null }),
      row("d-car", { title: "Car papers", category: "vehicle", expires_on: null, notes: "", file_path: null, file_name: "", file_type: "", file_size: null, home_item_id: null, deleted_at: null }),
    ],
    health_medicines: [
      row("m-vitd", { name: "Vitamin D", dose: "1 tablet", times: ["08:00:00", "21:00:00"], notes: "With food.", archived: false }),
      row("m-iron", { name: "Iron", dose: "", times: ["09:00:00"], notes: "", archived: false }),
      row("m-old", { name: "Old antibiotic", dose: "5 ml", times: [], notes: "", archived: true }),
    ],
    health_dose_logs: [row("dl-1", { medicine_id: "m-vitd", log_date: todayKey, slot: "08:00:00", taken: true })],
    health_appointments: [
      row("a-dentist", { title: "Dentist check-up", starts_at: kolkataIso(shiftDays(todayKey, 3), "10:30"), place: "City dental clinic", notes: "", done: false, deleted_at: null }),
      row("a-lab", { title: "Blood test", starts_at: kolkataIso(shiftDays(todayKey, 15), "08:00"), place: "Lab, 2nd floor", notes: "Fasting, water is fine.", done: false, deleted_at: null }),
      row("a-doctor", { title: "GP review", starts_at: kolkataIso(shiftDays(todayKey, -6), "16:00"), place: "Clinic", notes: "", done: true, deleted_at: null }),
    ],
    health_logs: [
      row("hl-sleep", { log_date: todayKey, kind: "sleep", value: 450, title: "", photo_path: null, source: "manual", deleted_at: null }),
      row("hl-steps", { log_date: todayKey, kind: "steps", value: 8420, title: "", photo_path: null, source: "manual", deleted_at: null }),
      row("hl-weight", { log_date: todayKey, kind: "weight", value: 68350, title: "", photo_path: null, source: "manual", deleted_at: null }),
      row("hl-mood", { log_date: todayKey, kind: "mood", value: 4, title: "", photo_path: null, source: "manual", deleted_at: null }),
      row("hl-energy", { log_date: todayKey, kind: "energy", value: 3, title: "", photo_path: null, source: "manual", deleted_at: null }),
      row("hl-water", { log_date: todayKey, kind: "water", value: 500, title: "", photo_path: null, source: "manual", deleted_at: null }),
      row("hl-water-2", { log_date: todayKey, kind: "water", value: 250, title: "", photo_path: null, source: "manual", deleted_at: null }),
      row("hl-workout", { log_date: todayKey, kind: "workout", value: 30, title: "Run", photo_path: null, source: "manual", deleted_at: null }),
      row("hl-meal", { log_date: todayKey, kind: "meal", value: null, title: "Dal and rice", photo_path: mealPhoto, source: "manual", deleted_at: null }),
      row("hl-meal-2", { log_date: todayKey, kind: "meal", value: null, title: "Oats with banana", photo_path: null, source: "manual", deleted_at: null }),
      ...history,
    ],
  };
}

const fixtures = {
  accounts: [
    { ...base("a-bank"), name: "Visual savings", kind: "bank", last4: "4321", opening_balance_paise: 25000000, archived: false, sort_order: 0 },
    { ...base("a-card"), name: "Visual card", kind: "credit_card", last4: "0007", opening_balance_paise: -150000, archived: false, sort_order: 1 },
    { ...base("a-cash"), name: "Visual wallet cash", kind: "cash", last4: null, opening_balance_paise: 500000, archived: false, sort_order: 2 },
    { ...base("a-old"), name: "Visual old account", kind: "bank", last4: null, opening_balance_paise: 0, archived: true, sort_order: 3 },
  ],
  money_entries: [
    { ...base("e-salary"), entry_date: onDay(1), kind: "income", amount_paise: 12500000, category: "Income", payment_mode: null, note: "Visual salary", account_id: "a-bank", obligation_id: null, receipt_path: null, import_batch_id: null, import_fingerprint: null, deleted_at: null },
    { ...base("e-rent"), entry_date: onDay(5), kind: "expense", amount_paise: 1800000, category: "Bills", payment_mode: "Bank", note: "Visual rent", account_id: "a-bank", obligation_id: "o-rent", receipt_path: null, import_batch_id: null, import_fingerprint: null, deleted_at: null },
    { ...base("e-groc"), entry_date: onDay(2), kind: "expense", amount_paise: 120000, category: "Food", payment_mode: "UPI", note: "Visual groceries", account_id: "a-bank", obligation_id: null, receipt_path: null, import_batch_id: null, import_fingerprint: null, deleted_at: null },
    { ...base("e-lunch"), entry_date: todayKey, kind: "expense", amount_paise: 25000, category: "Food", payment_mode: "Cash", note: "Visual lunch", account_id: "a-cash", obligation_id: null, receipt_path: null, import_batch_id: null, import_fingerprint: null, deleted_at: null },
    { ...base("e-fuel"), entry_date: onDay(3), kind: "expense", amount_paise: 450000, category: "Transport", payment_mode: "Card", note: "Visual fuel", account_id: "a-card", obligation_id: null, receipt_path: null, import_batch_id: null, import_fingerprint: null, deleted_at: null },
    { ...base("e-shop"), entry_date: onDay(4), kind: "expense", amount_paise: 300000, category: "Shopping", payment_mode: "Card", note: "Visual shopping", account_id: "a-card", obligation_id: null, receipt_path: null, import_batch_id: null, import_fingerprint: null, deleted_at: null },
    { ...base("e-film"), entry_date: onDay(2), kind: "expense", amount_paise: 90000, category: "Fun", payment_mode: "UPI", note: "Visual outing", account_id: "a-card", obligation_id: null, receipt_path: null, import_batch_id: null, import_fingerprint: null, deleted_at: null },
    { ...base("e-cash"), entry_date: onDay(1), kind: "expense", amount_paise: 15000, category: "Food", payment_mode: "Cash", note: "Visual unassigned snack", account_id: null, obligation_id: null, receipt_path: null, import_batch_id: null, import_fingerprint: null, deleted_at: null },
  ],
  transfers: [
    { ...base("t-goal"), from_kind: "account", from_id: "a-bank", to_kind: "goal", to_id: "g-trip", amount_paise: 500000, transfer_date: onDay(2), note: "Visual savings", deleted_at: null },
    { ...base("t-inv"), from_kind: "account", from_id: "a-bank", to_kind: "investment", to_id: "i-fd", amount_paise: 200000, transfer_date: onDay(1), note: "", deleted_at: null },
  ],
  budgets: [
    { ...base("b-food"), category: "Food", amount_paise: 400000 },
    { ...base("b-fun"), category: "Fun", amount_paise: 100000 },
    { ...base("b-shop"), category: "Shopping", amount_paise: 250000 },
  ],
  obligations: [
    { ...base("o-rent"), name: "Visual rent", kind: "bill", amount_paise: 1800000, frequency: "monthly", due_day: 5, start_month: monthStart, installments: null, category: "Bills", note: "", archived: false },
    { ...base("o-car"), name: "Visual car loan", kind: "emi", amount_paise: 2500000, frequency: "monthly", due_day: 10, start_month: ago(3), installments: 36, category: "Bills", note: "", archived: false },
    { ...base("o-stream"), name: "Visual streaming", kind: "subscription", amount_paise: 19900, frequency: "monthly", due_day: 15, start_month: monthStart, installments: null, category: "Fun", note: "", archived: false },
  ],
  savings_goals: [{ ...base("g-trip"), name: "Visual trip", target_paise: 10000000, target_date: future(200), archived: false }],
  investments: [{ ...base("i-fd"), name: "Visual deposit", kind: "fixed_deposit", current_value_paise: 5200000, value_date: monthStart, archived: false }],
  loans: [
    { ...base("l-lent"), direction: "lent", person: "Visual friend", principal_paise: 300000, start_date: onDay(1), account_id: "a-bank", note: "", deleted_at: null },
    { ...base("l-borrow"), direction: "borrowed", person: "Visual relative", principal_paise: 1000000, start_date: onDay(1), account_id: "a-bank", note: "", deleted_at: null },
  ],
  loan_payments: [{ ...base("lp-1"), loan_id: "l-lent", account_id: "a-bank", amount_paise: 100000, payment_date: onDay(2), note: "", deleted_at: null }],
  import_batches: [],
  ...contentFixtures(),
  ...phase5Fixtures(),
};

// A plain image for the cover preview. It stands in for a signed link to a private file.
const COVER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c3fd1"/><stop offset="1" stop-color="#f2b233"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/><text x="320" y="190" font-size="40" text-anchor="middle" fill="#ffffff" font-family="sans-serif">Visual cover</text></svg>`;

// Applies the PostgREST filters the app sends (eq, neq, is, in, gte, lte, ilike), so each screen gets only its own rows.
const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);
function filterRows(rows, params) {
  let out = rows;
  for (const [key, raw] of params.entries()) {
    if (RESERVED.has(key)) continue;
    const dot = raw.indexOf(".");
    if (dot < 0) continue;
    const op = raw.slice(0, dot);
    const value = raw.slice(dot + 1);
    const cell = (r) => (r[key] === undefined || r[key] === null ? null : String(r[key]));
    if (op === "eq") out = out.filter((r) => cell(r) === value);
    else if (op === "neq") out = out.filter((r) => cell(r) !== value);
    else if (op === "is") out = out.filter((r) => (value === "null" ? cell(r) === null : cell(r) === value));
    else if (op === "in") {
      const set = value.replace(/^\(|\)$/g, "").split(",");
      out = out.filter((r) => set.includes(String(cell(r))));
    } else if (op === "gte") out = out.filter((r) => cell(r) !== null && cell(r) >= value);
    else if (op === "lte") out = out.filter((r) => cell(r) !== null && cell(r) <= value);
    else if (op === "ilike" || op === "like") {
      const needle = value.replace(/%/g, "").toLowerCase();
      out = out.filter((r) => (cell(r) ?? "").toLowerCase().includes(needle));
    }
  }
  return out;
}

createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const json = (status, body) => {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": req.headers.origin ?? "*",
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
    });
    res.end(JSON.stringify(body));
  };
  if (req.method === "OPTIONS") return json(204, {});
  if (url.pathname === "/auth/v1/user") return json(200, user);
  if (url.pathname.startsWith("/auth/v1/")) return json(200, { user, session: null });
  if (url.pathname.startsWith("/storage/v1/object/sign/")) {
    // A signed link is asked for with POST, and the picture itself is then fetched with GET.
    if (req.method === "GET") {
      res.writeHead(200, { "Content-Type": "image/svg+xml" });
      return res.end(COVER_SVG);
    }
    return json(200, { signedURL: `${url.pathname.slice("/storage/v1".length)}?token=mock` });
  }
  if (url.pathname.startsWith("/rest/v1/")) {
    const table = url.pathname.split("/").pop();
    const single = String(req.headers.accept ?? "").includes("vnd.pgrst.object");
    if (req.method !== "GET") return json(201, []);
    if (table === "profiles") return single ? json(200, profile) : json(200, [profile]);
    const rows = filterRows(table in fixtures ? fixtures[table] : [], url.searchParams);
    if (single) return rows.length ? json(200, rows[0]) : json(406, { code: "PGRST116", message: "no rows", details: null, hint: null });
    return json(200, rows);
  }
  json(404, { message: "not mocked" });
}).listen(PORT, () => console.log(`mock supabase on ${PORT}`));
