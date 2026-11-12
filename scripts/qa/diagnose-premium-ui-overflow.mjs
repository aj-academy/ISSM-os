/**
 * Diagnose horizontal overflow on QA app (no secrets printed).
 * Usage: ISSM_PLAYWRIGHT_PORT=3015 node scripts/qa/diagnose-premium-ui-overflow.mjs
 */
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

function loadEnv(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return env;
}

const root = process.cwd();
const local = loadEnv(path.join(root, ".env.local"));
const qa = loadEnv(path.join(root, ".env.qa-pr301-logins.local"));
const port = process.env.ISSM_PLAYWRIGHT_PORT || "3015";
const base = `http://127.0.0.1:${port}`;

if (!(local.NEXT_PUBLIC_SUPABASE_URL || "").includes("wfjfqrhrvfxhtehipnwv")) {
  console.error("refused: not QA");
  process.exit(1);
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 768, height: 1024 } });
await page.goto(`${base}/admissions/login`);
await page.getByLabel("Official email").fill(qa.QA_ADMISSIONS_MANAGER_EMAIL);
await page.getByLabel("Password").fill(qa.QA_ADMISSIONS_MANAGER_PASSWORD);
await page.getByLabel("Sign in as").selectOption("ADMISSIONS_MANAGER");
await page.getByRole("button", { name: "Sign in" }).click();
await page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 60_000 });

const routes = [
  "/admissions/dashboard",
  "/admissions/leads",
  "/admissions/work",
  "/admissions/reports",
  "/admissions/offers",
];

for (const route of routes) {
  await page.goto(`${base}${route}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(800);
  const info = await page.evaluate(() => {
    const doc = document.documentElement;
    const offenders = [];
    for (const el of document.querySelectorAll("body *")) {
      const rect = el.getBoundingClientRect();
      if (rect.width > window.innerWidth + 1) {
        offenders.push({
          tag: el.tagName,
          className: String(el.className || "").slice(0, 120),
          width: Math.round(rect.width),
        });
      }
    }
    offenders.sort((a, b) => b.width - a.width);
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      innerWidth: window.innerWidth,
      offenders: offenders.slice(0, 8),
    };
  });
  console.log(
    JSON.stringify({
      route,
      overflow: info.scrollWidth > info.clientWidth + 1,
      ...info,
    }),
  );
}

await browser.close();
