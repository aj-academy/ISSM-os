import fs from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  envCred,
  firstEnv,
  globalSuperAdminLogin,
  moduleLogin,
} from "../helpers/e2e-login";
import { loadLocalEnv } from "../helpers/load-local-env";

loadLocalEnv();

const ARTIFACT_DIR = path.resolve("docs/admissions/qa-artifacts/premium-ui-gate4");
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

test.describe("premium UI QA gate 4 — auth recovery + roles", () => {
  test.skip(!isQa || isProd, "QA project required; production refused");
  test.setTimeout(480_000);

  test("GSA authenticates via super-admin login and reaches dashboard", async ({ browser }) => {
    test.skip(!configured("QA_GSA_EMAIL", "QA_GSA_PASSWORD"), "QA_GSA missing");
    const { email, password } = envCred(["QA_GSA_EMAIL"], ["QA_GSA_PASSWORD"]);
    const { context, page } = await freshPage(browser);
    await page.setViewportSize({ width: 1440, height: 900 });
    await globalSuperAdminLogin(page, email, password, "/super-admin/dashboard");
    await expect(page).toHaveURL(/\/super-admin/);
    await expect(page.getByText(/super admin|institution|module|organization/i).first()).toBeVisible({
      timeout: 30_000,
    });
    await shot(page, "gate4-gsa-dashboard-1440", "GSA");
    await context.clearCookies();
    await page.goto("/super-admin/dashboard");
    await expect(page).toHaveURL(/\/super-admin\/login/);
    await context.close();
  });

  test("Admissions Admin authenticates and reaches Command Center / Lead Desk", async ({
    browser,
  }) => {
    test.skip(
      !configured("QA_ADMISSIONS_ADMIN_EMAIL", "QA_ADMISSIONS_ADMIN_PASSWORD"),
      "QA_ADMISSIONS_ADMIN missing",
    );
    const { email, password } = envCred(
      ["QA_ADMISSIONS_ADMIN_EMAIL"],
      ["QA_ADMISSIONS_ADMIN_PASSWORD"],
    );
    const { context, page } = await freshPage(browser);
    await page.setViewportSize({ width: 1440, height: 900 });
    // Has MODULE_ADMIN + ADMISSIONS_ADMIN staff membership — use staff login role.
    await moduleLogin(page, {
      path: "/admissions/login",
      email,
      password,
      role: "ADMISSIONS_ADMIN",
    });
    await expect(page).not.toHaveURL(/\/admissions\/login(?:\?|$)/, { timeout: 60_000 });
    await page.goto("/admissions/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Total leads|My leads|New leads|Command/i).first()).toBeVisible({
      timeout: 45_000,
    });
    await shot(page, "gate4-admin-command-center-1440", "ADMISSIONS_ADMIN");
    await page.goto("/admissions/leads", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/lead|record|filter/i).first()).toBeVisible({ timeout: 45_000 });
    await page.goto("/admissions/work", { waitUntil: "domcontentloaded" });
    await expect(page).not.toHaveURL(/\/admissions\/login/);
    const body = await page.locator("body").innerText();
    expect(/unable to load work queue/i.test(body)).toBe(false);
    await shot(page, "gate4-admin-my-work-1440", "ADMISSIONS_ADMIN");
    await context.clearCookies();
    await page.goto("/admissions/leads");
    await expect(page).toHaveURL(/\/admissions\/login/);
    await context.close();
  });

  test("Admissions Manager still authenticates after Gate 4 recovery", async ({ browser }) => {
    test.skip(
      !configured("QA_ADMISSIONS_MANAGER_EMAIL", "QA_ADMISSIONS_MANAGER_PASSWORD"),
      "QA_ADMISSIONS_MANAGER missing",
    );
    const { email, password } = envCred(
      ["QA_ADMISSIONS_MANAGER_EMAIL"],
      ["QA_ADMISSIONS_MANAGER_PASSWORD"],
    );
    const { context, page } = await freshPage(browser);
    await moduleLogin(page, {
      path: "/admissions/login",
      email,
      password,
      role: "ADMISSIONS_MANAGER",
    });
    await expect(page).not.toHaveURL(/\/admissions\/login(?:\?|$)/, { timeout: 60_000 });
    await page.goto("/admissions/dashboard");
    await expect(page.getByText(/Total leads|New leads|Applications/i).first()).toBeVisible({
      timeout: 45_000,
    });
    await page.goto("/admissions/work");
    const body = await page.locator("body").innerText();
    expect(/unable to load work queue/i.test(body)).toBe(false);
    await context.close();
  });

  test("Admissions Officer authenticates with staff membership login role", async ({ browser }) => {
    test.skip(
      !configured("QA_ADMISSIONS_OFFICER_EMAIL", "QA_ADMISSIONS_OFFICER_PASSWORD"),
      "QA_ADMISSIONS_OFFICER missing",
    );
    const { email, password } = envCred(
      ["QA_ADMISSIONS_OFFICER_EMAIL"],
      ["QA_ADMISSIONS_OFFICER_PASSWORD"],
    );
    const { context, page } = await freshPage(browser);
    await page.setViewportSize({ width: 1280, height: 800 });
    // QA fixture currently stores this identity with staff role_code ADMISSIONS_ADMIN
    // (login option label "Admissions Officer"). Do not invent COUNSELLOR membership.
    await moduleLogin(page, {
      path: "/admissions/login",
      email,
      password,
      role: "ADMISSIONS_ADMIN",
    });
    await expect(page).not.toHaveURL(/\/admissions\/login(?:\?|$)/, { timeout: 60_000 });
    await page.goto("/admissions/leads", { waitUntil: "domcontentloaded" });
    await expect(page).not.toHaveURL(/\/admissions\/login/);
    await expect(page.getByText(/lead|record|filter/i).first()).toBeVisible({ timeout: 45_000 });
    await shot(page, "gate4-officer-leads-1280", "ADMISSIONS_OFFICER");
    await page.goto("/admissions/work", { waitUntil: "domcontentloaded" });
    const workBody = await page.locator("body").innerText();
    expect(/unable to load work queue/i.test(workBody)).toBe(false);
    fs.appendFileSync(
      MANIFEST,
      JSON.stringify({
        check: "officer_fixture_note",
        staff_role_code: "ADMISSIONS_ADMIN",
        note: "Officer vs Admin permission differentiation blocked by QA membership fixture",
      }) + "\n",
    );
    await context.close();
  });

  test("Academics Admin cannot enter Admissions Manager workspace via role select alone", async ({
    browser,
  }) => {
    test.skip(
      !configured("QA_ACADEMICS_ADMIN_EMAIL", "QA_ACADEMICS_ADMIN_PASSWORD"),
      "QA_ACADEMICS_ADMIN missing",
    );
    const { email, password } = envCred(
      ["QA_ACADEMICS_ADMIN_EMAIL"],
      ["QA_ACADEMICS_ADMIN_PASSWORD"],
    );
    const { context, page } = await freshPage(browser);
    await moduleLogin(page, {
      path: "/admissions/login",
      email,
      password,
      role: "ADMISSIONS_MANAGER",
    });
    await page.waitForTimeout(2500);
    const denied =
      /login|unauthorized|forbidden/i.test(page.url()) ||
      (await page.getByText(/invalid email or password|not authorized|unauthorized/i).count()) > 0;
    expect(denied).toBe(true);
    await context.close();

    const second = await freshPage(browser);
    await moduleLogin(second.page, {
      path: "/academics/login",
      email,
      password,
      role: "MODULE_ADMIN",
    });
    await expect(second.page).not.toHaveURL(/\/academics\/login(?:\?|$)/, { timeout: 60_000 });
    await expect(
      second.page.getByText(/academic|dashboard|programme|section|faculty|admin/i).first(),
    ).toBeVisible({ timeout: 45_000 });
    await shot(second.page, "gate4-academics-admin-dashboard", "ACADEMICS_ADMIN");
    await second.context.close();
  });

  test("Manager Lead Desk filters + My Work empty/non-error regression", async ({ browser }) => {
    test.skip(
      !configured("QA_ADMISSIONS_MANAGER_EMAIL", "QA_ADMISSIONS_MANAGER_PASSWORD"),
      "manager missing",
    );
    const { email, password } = envCred(
      ["QA_ADMISSIONS_MANAGER_EMAIL"],
      ["QA_ADMISSIONS_MANAGER_PASSWORD"],
    );
    const { context, page } = await freshPage(browser);
    await page.setViewportSize({ width: 375, height: 812 });
    await moduleLogin(page, {
      path: "/admissions/login",
      email,
      password,
      role: "ADMISSIONS_MANAGER",
    });
    await expect(page).not.toHaveURL(/\/admissions\/login(?:\?|$)/, { timeout: 60_000 });
    await page.goto("/admissions/leads");
    await page.waitForTimeout(1000);
    const filterBtn = page.getByRole("button", { name: /filter/i }).first();
    if (await filterBtn.isVisible().catch(() => false)) {
      await filterBtn.click();
      await page.waitForTimeout(400);
      await shot(page, "gate4-manager-leads-filters-375", "ADMISSIONS_MANAGER");
    }
    await page.goto("/admissions/work");
    await page.waitForTimeout(1500);
    const body = await page.locator("body").innerText();
    expect(/unable to load work queue/i.test(body)).toBe(false);
    expect(/today|overdue|upcoming|completed|clear|follow|work|task/i.test(body)).toBe(true);
    await shot(page, "gate4-manager-my-work-375", "ADMISSIONS_MANAGER");
    await context.close();
  });
});
