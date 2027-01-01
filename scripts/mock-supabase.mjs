// Local stand-in for the Supabase REST and Auth endpoints. Used ONLY to render screens for a visual check.
// It returns one fake signed-in user, and visual-check rows for the Money screens. The rows live only in this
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
};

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
