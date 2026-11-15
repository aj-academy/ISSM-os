/**
 * Browser acceptance: counsellor sales UX vs Lead Ops WhatsApp separation.
 * No Meta calls. No live_enabled changes.
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const APP = process.env.W6_QA_APP_URL || process.env.W5_QA_APP_URL || "http://localhost:3011";
const FIXTURE =
  "D:\\ISSM ADMISSION\\ISSM-os-premium-integration-qa\\.env.qa-pr301-logins.local";
const OUT = path.join(process.cwd(), ".qa-recovery", `w-sales-align-${Date.now()}`);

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

const report = { desktop: {}, mobile: {}, safety: { metaHits: 0 } };

async function login(page, role) {
  await page.goto(`${APP}/admissions/login?next=%2Fadmissions%2Fleads`, {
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

let browser;
try {
  browser = await chromium.launch({ headless: true, channel: "chrome" });
} catch {
  browser = await chromium.launch({ headless: true });
}

const metaHits = [];
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on("request", (req) => {
    if (/graph\.facebook\.com/i.test(req.url())) metaHits.push(req.url());
  });

  // Counsellor: no inbox nav; leads has Open WhatsApp / tel
  await login(page, counsellor);
  await page.goto(`${APP}/admissions/leads`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(1500);
  const counsellorNav = await page.locator('a[href="/admissions/whatsapp"]').count();
  report.desktop.counsellorInboxNavHidden = counsellorNav === 0 ? "PASS" : "FAIL";
  await page.screenshot({ path: path.join(OUT, "counsellor-leads-desktop.png"), fullPage: true });

  await page.goto(`${APP}/admissions/whatsapp`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(1000);
  const denied = await page.locator("body").innerText();
  report.desktop.counsellorInboxDenied = /restricted to Admissions Lead Ops|do not have permission/i.test(
    denied,
  )
    ? "PASS"
    : "FAIL";
  await page.screenshot({ path: path.join(OUT, "counsellor-inbox-denied.png"), fullPage: true });

  // Lead Ops admin: inbox + automation reachable
  await context.clearCookies();
  await login(page, admin);
  await page.goto(`${APP}/admissions/leads`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(1500);
  report.desktop.leadOpsInboxNav =
    (await page.locator('a[href="/admissions/whatsapp"]').count()) > 0 ? "PASS" : "FAIL";
  await page.goto(`${APP}/admissions/automation/whatsapp-ops`, {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  await page.waitForTimeout(1200);
  const opsBody = await page.locator("body").innerText();
  report.desktop.leadOpsOpsAccess = /WhatsApp Operations|LIVE OFF|kill switch/i.test(opsBody)
    ? "PASS"
    : "FAIL";
  await page.screenshot({ path: path.join(OUT, "admin-ops-desktop.png"), fullPage: true });
  await context.close();

  // Mobile 390 counsellor leads
  const mobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const mobile = await mobileCtx.newPage();
  await login(mobile, counsellor);
  await mobile.goto(`${APP}/admissions/leads`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await mobile.waitForTimeout(1500);
  // Open mobile nav drawer so sidebar links are in the accessibility tree.
  const menuBtn = mobile.getByRole("button", { name: /open navigation|menu|sidebar/i }).first();
  if (await menuBtn.count()) {
    await menuBtn.click().catch(() => undefined);
    await mobile.waitForTimeout(500);
  } else {
    await mobile.locator("button").filter({ hasText: /menu/i }).first().click().catch(() => undefined);
    await mobile.waitForTimeout(500);
  }
  await mobile.screenshot({ path: path.join(OUT, "counsellor-leads-390.png"), fullPage: true });
  const overflow = await mobile.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  );
  report.mobile.overflow390 = overflow ? "FAIL" : "PASS";
  report.mobile.counsellorInboxNavHidden =
    (await mobile.locator('a[href="/admissions/whatsapp"]').count()) === 0 ? "PASS" : "FAIL";
  await mobileCtx.close();

  report.safety.metaHits = metaHits.length;
  report.safety.noMeta = metaHits.length === 0 ? "PASS" : "FAIL";

  const fail =
    Object.values(report.desktop).some((v) => v === "FAIL") ||
    Object.values(report.mobile).some((v) => v === "FAIL") ||
    report.safety.noMeta === "FAIL";
  fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 2));
  console.log("SALES_ALIGN_OUT=" + OUT);
  console.log("SALES_ALIGN_REPORT=" + JSON.stringify(report));
  console.log("OVERALL_SALES_ALIGN_BROWSER=" + (fail ? "FAIL" : "PASS"));
  process.exit(fail ? 7 : 0);
} catch (error) {
  console.error(
    "SALES_ALIGN_BLOCKED=" + String(error instanceof Error ? error.message : error).slice(0, 400),
  );
  process.exit(2);
} finally {
  try {
    await browser.close();
  } catch {
    // ignore
  }
}
