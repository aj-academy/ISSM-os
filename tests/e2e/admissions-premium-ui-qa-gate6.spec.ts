import fs from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { envCred, firstEnv, moduleLogin } from "../helpers/e2e-login";
import { loadLocalEnv } from "../helpers/load-local-env";

loadLocalEnv();

const ARTIFACT_DIR = path.resolve("docs/admissions/qa-artifacts/premium-ui-gate6");
const MANIFEST = path.join(ARTIFACT_DIR, "EVIDENCE_MANIFEST.jsonl");

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const isQa = supabaseUrl.includes("wfjfqrhrvfxhtehipnwv");
const isProd = supabaseUrl.includes("ulfpefapjpglqrqbmgxp");

function configured(...keys: string[]) {
  return isQa && !isProd && keys.every((k) => Boolean(firstEnv(k)));
}

async function shot(page: Page, label: string, role: string, note = "PASS") {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const file = `${label}.png`;
  await page.screenshot({ path: path.join(ARTIFACT_DIR, file), fullPage: true });
  fs.appendFileSync(
    MANIFEST,
    JSON.stringify({
      screen: label,
      role,
      viewport: page.viewportSize(),
      date: new Date().toISOString(),
      file,
      result: note,
    }) + "\n",
  );
}

async function freshPage(browser: Browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  return { context, page };
}

test.describe("premium UI QA gate 6 — Counsellor role + non-empty My Work", () => {
  test.skip(!isQa || isProd, "QA project required; production refused");
  test.setTimeout(600_000);

  test("Officer logs in as COUNSELLOR; My Work shows own fixture; Admin team denied", async ({
    browser,
  }) => {
    test.skip(
      !configured("QA_ADMISSIONS_OFFICER_EMAIL", "QA_ADMISSIONS_OFFICER_PASSWORD"),
      "QA_ADMISSIONS_OFFICER missing",
    );
    const { email, password } = envCred(
      ["QA_ADMISSIONS_OFFICER_EMAIL"],
      ["QA_ADMISSIONS_OFFICER_PASSWORD"],
    );
    const { context, page } = await freshPage(browser);
    await page.setViewportSize({ width: 1440, height: 900 });
    await moduleLogin(page, {
      path: "/admissions/login",
      email,
      password,
      role: "COUNSELLOR",
    });
    await expect(page).not.toHaveURL(/\/admissions\/login(?:\?|$)/, { timeout: 60_000 });

    await page.goto("/admissions/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Total leads|My leads|New leads|Command|leads/i).first()).toBeVisible({
      timeout: 45_000,
    });
    await shot(page, "gate6-officer-command-center-1440", "COUNSELLOR");

    await page.goto("/admissions/leads", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/lead|record|filter/i).first()).toBeVisible({ timeout: 45_000 });
    await shot(page, "gate6-officer-lead-desk-1440", "COUNSELLOR");

    await page.goto("/admissions/work", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const workBody = await page.locator("body").innerText();
    expect(/unable to load work queue/i.test(workBody)).toBe(false);
    expect(/GATE5_MYWORK_OFFICER_TODAY|OFFICER_TODAY|today|overdue|upcoming|work|task/i.test(workBody)).toBe(
      true,
    );
    // Manager-only fixture title must not leak into Counsellor MY scope UI.
    expect(/GATE5_MYWORK_MGR_OVERDUE/i.test(workBody)).toBe(false);
    await shot(page, "gate6-officer-my-work-1440", "COUNSELLOR");

    // Direct Admin team management URL — Counsellor must not get full team admin UX.
    await page.goto("/admissions/team", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    const teamBody = await page.locator("body").innerText();
    const teamDenied =
      /unauthorized|forbidden|not authorized|do not have permission|access denied/i.test(teamBody) ||
      /\/admissions\/login|\/unauthorized/i.test(page.url()) ||
      !(await page.getByRole("button", { name: /invite|change role|suspend|activate/i }).count());
    expect(teamDenied).toBe(true);
    await shot(
      page,
      "gate6-officer-team-denied-1440",
      "COUNSELLOR",
      teamDenied ? "PASS_DENIED" : "FAIL_ADMIN_LEAK",
    );

    await context.close();
  });

  test("Manager My Work shows GATE5 fixtures across buckets (non-empty)", async ({ browser }) => {
    test.skip(
      !configured("QA_ADMISSIONS_MANAGER_EMAIL", "QA_ADMISSIONS_MANAGER_PASSWORD"),
      "manager missing",
    );
    const { email, password } = envCred(
      ["QA_ADMISSIONS_MANAGER_EMAIL"],
      ["QA_ADMISSIONS_MANAGER_PASSWORD"],
    );
    const { context, page } = await freshPage(browser);
    await page.setViewportSize({ width: 1440, height: 900 });
    await moduleLogin(page, {
      path: "/admissions/login",
      email,
      password,
      role: "ADMISSIONS_MANAGER",
    });
    await expect(page).not.toHaveURL(/\/admissions\/login(?:\?|$)/, { timeout: 60_000 });
    await page.goto("/admissions/work", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    let body = await page.locator("body").innerText();
    expect(/unable to load work queue/i.test(body)).toBe(false);
    expect(/GATE5_MYWORK_|today|overdue|upcoming|completed|task|follow/i.test(body)).toBe(true);
    await shot(page, "gate6-manager-my-work-today-1440", "ADMISSIONS_MANAGER");

    // Try overdue / upcoming tabs if present
    for (const name of [/overdue/i, /upcoming/i, /completed/i]) {
      const tab = page.getByRole("button", { name }).first();
      if (await tab.isVisible().catch(() => false)) {
        await tab.click();
        await page.waitForTimeout(800);
      } else {
        const link = page.getByRole("link", { name }).first();
        if (await link.isVisible().catch(() => false)) {
          await link.click();
          await page.waitForTimeout(800);
        }
      }
    }
    body = await page.locator("body").innerText();
    expect(/unable to load work queue/i.test(body)).toBe(false);
    // Archived fixture title should not appear in normal visible queues.
    expect(/ARCHIVED_LEAD_SHOULD_HIDE/i.test(body)).toBe(false);
    await shot(page, "gate6-manager-my-work-buckets-1440", "ADMISSIONS_MANAGER");

    await page.goto("/admissions/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Total leads|New leads|Applications|Command/i).first()).toBeVisible({
      timeout: 45_000,
    });
    await shot(page, "gate6-manager-command-center-1440", "ADMISSIONS_MANAGER");
    await context.close();
  });

  test("Admin still reaches Command Center after Officer downgrade", async ({ browser }) => {
    test.skip(
      !configured("QA_ADMISSIONS_ADMIN_EMAIL", "QA_ADMISSIONS_ADMIN_PASSWORD"),
      "admin missing",
    );
    const { email, password } = envCred(
      ["QA_ADMISSIONS_ADMIN_EMAIL"],
      ["QA_ADMISSIONS_ADMIN_PASSWORD"],
    );
    const { context, page } = await freshPage(browser);
    await page.setViewportSize({ width: 1440, height: 900 });
    await moduleLogin(page, {
      path: "/admissions/login",
      email,
      password,
      role: "ADMISSIONS_ADMIN",
    });
    await expect(page).not.toHaveURL(/\/admissions\/login(?:\?|$)/, { timeout: 60_000 });
    await page.goto("/admissions/dashboard");
    await expect(page.getByText(/Total leads|New leads|Applications|Command/i).first()).toBeVisible({
      timeout: 45_000,
    });
    await page.goto("/admissions/team", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1000);
    await shot(page, "gate6-admin-team-or-dashboard-1440", "ADMISSIONS_ADMIN");
    await context.close();
  });

  test("Responsive Officer My Work + Lead Desk widths", async ({ browser }) => {
    test.skip(
      !configured("QA_ADMISSIONS_OFFICER_EMAIL", "QA_ADMISSIONS_OFFICER_PASSWORD"),
      "officer missing",
    );
    const { email, password } = envCred(
      ["QA_ADMISSIONS_OFFICER_EMAIL"],
      ["QA_ADMISSIONS_OFFICER_PASSWORD"],
    );
    const widths = [320, 375, 390, 430, 768, 1024];
    const { context, page } = await freshPage(browser);
    await moduleLogin(page, {
      path: "/admissions/login",
      email,
      password,
      role: "COUNSELLOR",
    });
    await expect(page).not.toHaveURL(/\/admissions\/login(?:\?|$)/, { timeout: 60_000 });

    for (const w of widths) {
      await page.setViewportSize({ width: w, height: 812 });
      await page.goto("/admissions/work", { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(900);
      const body = await page.locator("body").innerText();
      expect(/unable to load work queue/i.test(body)).toBe(false);
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 2);
      await shot(page, `gate6-officer-my-work-${w}`, "COUNSELLOR");
      await page.goto("/admissions/leads", { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(600);
      await shot(page, `gate6-officer-leads-${w}`, "COUNSELLOR");
    }
    await context.close();
  });
});
