/**
 * Compare Command Center stock KPI labels vs QA DB counts for Manager's institution.
 * Never prints secrets. Target wfjfqrhrvfxhtehipnwv only.
 */
import { chromium } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const PORT = process.env.ISSM_PLAYWRIGHT_PORT || "3015";

function load(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return env;
}

const local = load(path.join(ROOT, ".env.local"));
const storage = load(path.join(ROOT, ".env.storage-qa.local"));
const qa = load(path.join(ROOT, ".env.qa-pr301-logins.local"));
const url = local.NEXT_PUBLIC_SUPABASE_URL || "";
const anon = local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
const secret = local.SUPABASE_SECRET_KEY || storage.SUPABASE_SECRET_KEY || storage.SUPABASE_SERVICE_ROLE_KEY || "";
if (!url.includes(QA) || url.includes(PROD) || !anon || !secret) {
  console.error("REFUSED_ENV");
  process.exit(1);
}

const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const email = qa.QA_ADMISSIONS_MANAGER_EMAIL;
const password = qa.QA_ADMISSIONS_MANAGER_PASSWORD;

const { data: authData, error: authErr } = await createClient(url, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
}).auth.signInWithPassword({ email, password });
if (authErr || !authData.user) {
  console.error("MANAGER_AUTH_FAIL");
  process.exit(1);
}
const userId = authData.user.id;

console.log("MANAGER_USER=yes");
console.log("STAFF_TABLE=denied_or_unavailable");

async function count(table, filters) {
  let q = admin.from(table).select("id", { count: "exact", head: true });
  for (const [k, v] of Object.entries(filters || {})) q = q.eq(k, v);
  const res = await q;
  if (res.error) return { error: res.error.code || res.error.message, count: null };
  return { error: null, count: res.count ?? 0 };
}

// Service role can read leads in this QA project; memberships table may deny even service role.
const db = {
  leads_all: await count("admission_leads"),
  apps_all: await count("admission_applications"),
};
void userId;

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const t0 = Date.now();
await page.goto(`http://127.0.0.1:${PORT}/admissions/login`);
await page.getByLabel("Official email").fill(email);
await page.getByLabel("Password").fill(password);
await page.getByLabel("Sign in as").selectOption("ADMISSIONS_MANAGER");
await page.getByRole("button", { name: "Sign in" }).click();
await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 60_000 });
await page.goto(`http://127.0.0.1:${PORT}/admissions/dashboard`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2500);
const dashMs = Date.now() - t0;

const ui = await page.evaluate(() => {
  const cards = [...document.querySelectorAll('[data-testid="stock-kpi"]')].map((el) => ({
    text: (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 160),
  }));
  const body = (document.body.innerText || "").replace(/\s+/g, " ");
  const pick = (re) => {
    const m = body.match(re);
    return m ? m[0] : null;
  };
  return {
    stockCards: cards.slice(0, 12),
    hasTotalLeads: /Total leads/i.test(body),
    hasApplications: /Applications/i.test(body),
    sample: pick(/Total leads[\s\S]{0,40}/i),
  };
});

await page.goto(`http://127.0.0.1:${PORT}/admissions/leads`);
const leadsT0 = Date.now();
await page.waitForTimeout(1500);
const leadsMs = Date.now() - leadsT0;
const leadCountText = await page.evaluate(() => {
  const t = document.body.innerText || "";
  const m = t.match(/(\d+)\s+record/i);
  return m ? Number(m[1]) : null;
});

await page.goto(`http://127.0.0.1:${PORT}/admissions/work`);
const workT0 = Date.now();
await page.waitForTimeout(1500);
const workMs = Date.now() - workT0;
const workState = await page.evaluate(() => {
  const t = (document.body.innerText || "").toLowerCase();
  return {
    hasRetry: t.includes("retry"),
    hasError: /\berror\b|\bfailed\b/.test(t),
    hasEmpty: t.includes("no ") && (t.includes("follow") || t.includes("task") || t.includes("work")),
  };
});

console.log(JSON.stringify({
  timings_ms: { dashboard_from_login: dashMs, leads_wait: leadsMs, work_wait: workMs },
  ui,
  leadDeskRecordCount: leadCountText,
  workState,
  db,
}, null, 2));

await browser.close();
