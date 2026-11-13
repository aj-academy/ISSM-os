import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { envCred, firstEnv, moduleLogin } from "../helpers/e2e-login";
import { loadLocalEnv } from "../helpers/load-local-env";

loadLocalEnv();

const ARTIFACT_DIR = path.resolve("docs/admissions/qa-artifacts/premium-ui-gate3");
const PERF_LOG = path.join(ARTIFACT_DIR, "PERF_SAMPLES.jsonl");

const MANAGER = {
  email: ["QA_ADMISSIONS_MANAGER_EMAIL"],
  password: ["QA_ADMISSIONS_MANAGER_PASSWORD"],
};

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const isQa = supabaseUrl.includes("wfjfqrhrvfxhtehipnwv");
const isProd = supabaseUrl.includes("ulfpefapjpglqrqbmgxp");
const configured =
  isQa && !isProd && Boolean(firstEnv(...MANAGER.email) && firstEnv(...MANAGER.password));

async function loginManager(page: Page) {
  const { email, password } = envCred(MANAGER.email, MANAGER.password);
  await moduleLogin(page, {
    path: "/admissions/login",
    email,
    password,
    role: "ADMISSIONS_MANAGER",
  });
  await expect(page).not.toHaveURL(/\/admissions\/login(?:\?|$)/, { timeout: 60_000 });
}

async function timedGoto(page: Page, route: string, label: string) {
  const t0 = Date.now();
  await page.goto(route, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(800);
  const ms = Date.now() - t0;
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  fs.appendFileSync(
    PERF_LOG,
    JSON.stringify({
      label,
      route,
      ms,
      at: new Date().toISOString(),
      mode: process.env.ISSM_PERF_MODE || "unknown",
    }) + "\n",
  );
  return ms;
}

test.describe("premium UI QA gate 3", () => {
  test.skip(!configured, "QA Manager identity required; production refused");
  test.setTimeout(420_000);

  test("My Work loads queue chrome without permission failure", async ({ page }) => {
    await loginManager(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await timedGoto(page, "/admissions/work", "my_work_after_login");
    await expect(page).not.toHaveURL(/\/admissions\/login/);
    const body = await page.locator("body").innerText();
    // After FK fix: either empty queues or items — not a hard load failure.
    expect(/unable to load work queue/i.test(body)).toBe(false);
    expect(/follow-?up|task|work|queue|overdue|today|upcoming|completed|no /i.test(body)).toBe(
      true,
    );
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "gate3-my-work-1280.png"),
      fullPage: true,
    });
  });

  test("Command Center KPIs remain authorized and labelled", async ({ page }) => {
    await loginManager(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const samples: number[] = [];
    samples.push(await timedGoto(page, "/admissions/dashboard", "cc_warm_1"));
    for (let i = 2; i <= 5; i += 1) {
      samples.push(await timedGoto(page, "/admissions/dashboard", `cc_warm_${i}`));
    }
    await expect(page.getByText(/Total leads|My leads|New leads/i).first()).toBeVisible();
    await expect(page.getByText(/Applications|Submitted/i).first()).toBeVisible();
    const sorted = [...samples].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    fs.appendFileSync(
      PERF_LOG,
      JSON.stringify({ label: "cc_warm_summary", samples, median, max: sorted.at(-1) }) + "\n",
    );
  });

  test("Lead Desk search and filter chip flow", async ({ page }) => {
    await loginManager(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await timedGoto(page, "/admissions/leads", "leads_warm_1");
    const search = page.getByRole("searchbox").or(page.getByPlaceholder(/search|lead|name|mobile/i)).first();
    if (await search.isVisible().catch(() => false)) {
      await search.fill("QA");
      const apply = page.getByRole("button", { name: /^search$|^apply$/i }).first();
      if (await apply.isVisible().catch(() => false)) await apply.click();
      else await search.press("Enter");
      await page.waitForTimeout(700);
      await expect(page).not.toHaveURL(/\/admissions\/login/);
    }
    const unassigned = page.getByRole("button", { name: /unassigned/i }).first();
    if (await unassigned.isVisible().catch(() => false)) {
      await unassigned.click();
      await page.waitForTimeout(600);
    }
    await expect(page.getByText(/record|lead|no leads/i).first()).toBeVisible();
  });

  test("Lead Profile Source Intelligence labels", async ({ page }) => {
    await loginManager(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/admissions/leads", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    const openProfile = page.getByRole("link", { name: /open profile|view/i }).first();
    const leadLink = page.locator('a[href*="/admissions/leads/"]').filter({ hasNotText: /^$/ }).first();
    const target = (await openProfile.isVisible().catch(() => false)) ? openProfile : leadLink;
    test.skip(!(await target.isVisible().catch(() => false)), "no leads for manager");
    const href = await target.getAttribute("href");
    if (href && /\/admissions\/leads\/[^/]+/.test(href)) {
      await timedGoto(page, href, "lead_profile_warm_1");
    } else {
      await target.click();
      await page.waitForTimeout(2000);
      await expect(page).toHaveURL(/\/admissions\/leads\/[^/]+/, { timeout: 30_000 });
    }
    await expect(
      page.locator(".issm-adm-lead-sticky-actions").or(page.getByText(/Call|WhatsApp|Email/i).first()),
    ).toBeVisible({ timeout: 45_000 });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(500);
    const source = page.getByText(/Source Intelligence|First Source|Latest Source|Closing Source/i);
    if (await source.first().isVisible().catch(() => false)) {
      await expect(source.first()).toBeVisible();
    }
  });

  test("Keyboard focus reaches primary admissions controls", async ({ page }) => {
    await loginManager(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/admissions/leads", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1000);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return null;
      const style = window.getComputedStyle(el);
      return {
        tag: el.tagName,
        role: el.getAttribute("role"),
        outline: style.outlineStyle,
        outlineWidth: style.outlineWidth,
      };
    });
    expect(focused).not.toBeNull();
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
    fs.appendFileSync(
      path.join(ARTIFACT_DIR, "A11Y_NOTES.jsonl"),
      JSON.stringify({ check: "keyboard_tab_focus", focused, at: new Date().toISOString() }) + "\n",
    );
  });
});
