/**
 * W6 authenticated browser acceptance for WhatsApp ops dashboard.
 * Never enables live WhatsApp. Never calls Meta.
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import pg from "pg";

const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const APP = process.env.W6_QA_APP_URL || process.env.W5_QA_APP_URL || "http://localhost:3011";
const FIXTURE =
  "D:\\ISSM ADMISSION\\ISSM-os-premium-integration-qa\\.env.qa-pr301-logins.local";
const OUT = path.join(process.cwd(), ".qa-recovery", `w6-browser-${Date.now()}`);

function load(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    env[line.slice(0, i).trim()] = v;
  }
  return env;
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

fs.mkdirSync(OUT, { recursive: true });
const fixtures = load(FIXTURE);
const appEnv = load(path.join(process.cwd(), ".env.local"));
const qaDb = load(path.join(process.cwd(), ".env.storage-qa.local"));
assert(fixtures.ISSM_QA_PROJECT_REF === QA, "fixture not QA");
assert(String(appEnv.NEXT_PUBLIC_SUPABASE_URL || "").includes(QA), "app not QA");
assert(!String(appEnv.NEXT_PUBLIC_SUPABASE_URL || "").includes(PROD), "app points at prod");

const admin = {
  email: fixtures.QA_ADMISSIONS_ADMIN_EMAIL,
  password: fixtures.QA_ADMISSIONS_ADMIN_PASSWORD,
};
const counsellor = {
  email: fixtures.QA_ADMISSIONS_OFFICER_EMAIL,
  password: fixtures.QA_ADMISSIONS_OFFICER_PASSWORD,
};

const client = new pg.Client({
  connectionString: qaDb.ISSM_QA_DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();
const live = await client.query(`
  select count(*) filter (
    where channel='WHATSAPP' and coalesce((config->>'live_enabled')::boolean,false)=true
  )::int as live from public.admission_communication_channels`);
assert(live.rows[0].live === 0, "live_enabled must be false");
await client.end();

const report = { desktop: {}, mobile: {}, safety: { liveEnabled: false, metaHits: 0 } };

async function login(page, role) {
  await page.goto(`${APP}/admissions/login?next=%2Fadmissions%2Fautomation%2Fwhatsapp-ops`, {
    waitUntil: "domcontentloaded",
  });
  await page.getByLabel(/official email/i).fill(role.email);
  await page.locator('input[type="password"]').fill(role.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL(
    (url) => url.pathname.includes("/admissions/") && !url.pathname.includes("/login"),
    { timeout: 45000 },
  );
}

async function openOps(page) {
  await page.goto(`${APP}/admissions/automation/whatsapp-ops`, {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  await page.waitForTimeout(1500);
}

let browser;
try {
  browser = await chromium.launch({ headless: true, channel: "chrome" });
} catch {
  browser = await chromium.launch({ headless: true });
}
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const metaHits = [];
page.on("request", (req) => {
  if (/graph\.facebook\.com/i.test(req.url())) metaHits.push(req.url());
});

try {
  await login(page, admin);
  await openOps(page);
  await page.screenshot({ path: path.join(OUT, "admin-desktop-ops.png"), fullPage: true });
  let body = await page.locator("body").innerText();
  report.desktop.pageLoads = /WhatsApp Operations|Live kill switch|Provider accepted/i.test(body)
    ? "PASS"
    : "FAIL";
  report.desktop.metrics = /Pending \/ queued|Delivered|Webhook/i.test(body) ? "PASS" : "FAIL";
  report.desktop.killSwitch = /LIVE OFF|kill switch/i.test(body) ? "PASS" : "FAIL";
  report.desktop.nav = (await page.locator('a[href="/admissions/automation/whatsapp-ops"]').count())
    > 0
    ? "PASS"
    : "FAIL";

  await context.clearCookies();
  await login(page, counsellor);
  await openOps(page);
  body = await page.locator("body").innerText();
  report.desktop.counsellorDenied =
    /restricted|Only Admissions Admin/i.test(body) ||
    !(await page.getByRole("button", { name: /Retry|Force kill/i }).count())
      ? "PASS"
      : "FAIL";
  await page.screenshot({ path: path.join(OUT, "counsellor-deny-ops.png"), fullPage: true });

  await context.close();
  const mobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const mobile = await mobileCtx.newPage();
  await login(mobile, admin);
  await openOps(mobile);
  await mobile.screenshot({ path: path.join(OUT, "admin-mobile-390-ops.png"), fullPage: true });
  const overflow = await mobile.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  );
  report.mobile.overflow390 = overflow ? "FAIL" : "PASS";
  report.mobile.pageLoads = /WhatsApp Operations|LIVE OFF|Pending/i.test(
    await mobile.locator("body").innerText(),
  )
    ? "PASS"
    : "FAIL";
  await mobileCtx.close();

  report.safety.metaHits = metaHits.length;
  report.safety.noMeta = metaHits.length === 0 ? "PASS" : "FAIL";

  const fail =
    Object.values(report.desktop).some((v) => v === "FAIL") ||
    Object.values(report.mobile).some((v) => v === "FAIL") ||
    report.safety.noMeta === "FAIL";
  fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 2));
  console.log("W6_BROWSER_OUT=" + OUT);
  console.log("W6_BROWSER_REPORT=" + JSON.stringify(report));
  console.log("OVERALL_W6_BROWSER_GATE=" + (fail ? "FAIL" : "PASS"));
  process.exit(fail ? 7 : 0);
} catch (error) {
  console.error(
    "W6_BROWSER_BLOCKED=" + String(error instanceof Error ? error.message : error).slice(0, 400),
  );
  process.exit(2);
} finally {
  try {
    await browser.close();
  } catch {
    // ignore
  }
}
