import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const PARENT = "D:\\ISSM ADMISSION\\ISSM-os";
const BASE = process.env.PHASE2_BASE || "http://127.0.0.1:3320";
const QA = "wfjfqrhrvfxhtehipnwv";

function loadEnv(file) {
  const map = {};
  if (!fs.existsSync(file)) return map;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

const logins = loadEnv(path.join(PARENT, ".env.qa-pr301-logins.local"));
const email = logins.QA_ADMISSIONS_ADMIN_EMAIL;
const password = logins.QA_ADMISSIONS_ADMIN_PASSWORD;
if (!email || !password) throw new Error("missing admin login");

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.goto(`${BASE}/admissions/login`, { waitUntil: "domcontentloaded" });
await page.locator('input[type="email"]').first().fill(email);
await page.locator('input[type="password"]').first().fill(password);
await Promise.all([
  page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 90_000 }),
  page.locator('button[type="submit"]').first().click(),
]);
await page.waitForSelector("nav, .issm-shell, main", { timeout: 90_000 });
await page.goto(`${BASE}/admissions/leads`, { waitUntil: "domcontentloaded" });
await page.waitForSelector("main, .issm-shell", { timeout: 60_000 }).catch(() => null);
const t0 = Date.now();
await page.goto(`${BASE}/admissions/applications`, { waitUntil: "domcontentloaded" });
await page.locator("table thead").first().waitFor({ timeout: 90_000 });
const listFmp = Date.now() - t0;
console.log(JSON.stringify({ qa: QA, listFmp, url: page.url() }, null, 2));
await browser.close();
