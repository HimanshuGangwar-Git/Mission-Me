// Local stand-in for the Supabase REST and Auth endpoints. Used ONLY to render screens for a visual check.
// It returns one fake signed-in user and empty tables. It is not used in production and holds no data.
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
  fixed_bills_paise: 1500000,
  water_target_ml: 2500,
  sleep_target_minutes: 480,
  movement_target_minutes: 30,
  theme: "system",
  onboarded_at: "2027-01-01T00:00:00Z",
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
    return single ? json(406, { code: "PGRST116", message: "no rows", details: null, hint: null }) : json(200, []);
  }
  json(404, { message: "not mocked" });
}).listen(PORT, () => console.log(`mock supabase on ${PORT}`));
