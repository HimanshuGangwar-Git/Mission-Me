// Local stand-in for the Supabase REST and Auth endpoints. Used ONLY to render screens for a visual check.
// It returns one fake signed-in user, and visual-check rows for the Money and Content screens. The rows live only in this
// process's memory and are never written to a real account. It is not used in production.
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
};

// A plain image for the cover preview. It stands in for a signed link to a private file.
const COVER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c3fd1"/><stop offset="1" stop-color="#f2b233"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/><text x="320" y="190" font-size="40" text-anchor="middle" fill="#ffffff" font-family="sans-serif">Visual cover</text></svg>`;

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
  if (url.pathname.startsWith("/storage/v1/object/sign/content-covers/")) {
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
    if (table in fixtures) return json(200, fixtures[table]);
    return single ? json(406, { code: "PGRST116", message: "no rows", details: null, hint: null }) : json(200, []);
  }
  json(404, { message: "not mocked" });
}).listen(PORT, () => console.log(`mock supabase on ${PORT}`));
