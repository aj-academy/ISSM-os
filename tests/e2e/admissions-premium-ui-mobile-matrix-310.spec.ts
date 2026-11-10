/**
 * PR #310 mobile matrix — authenticated QA roles with working secrets only.
 * Refuses Production. Does not mutate fixtures or reset passwords.
 *
 * Admissions mobile uses bottom nav + More drawer (shell hamburger suppressed).
 * Academics uses IssmAppShell drawer toggle.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import { envCred, firstEnv, moduleLogin } from "../helpers/e2e-login";
import { loadLocalEnv } from "../helpers/load-local-env";

loadLocalEnv();

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const isQa = supabaseUrl.includes("wfjfqrhrvfxhtehipnwv");
const isProd = supabaseUrl.includes("ulfpefapjpglqrqbmgxp");

const WIDTHS = [320, 375, 390, 768] as const;

function ready(...keys: string[]) {
  return isQa && !isProd && keys.every((k) => Boolean(firstEnv(k)));
}

async function fresh(browser: Browser) {
  const context = await browser.newContext();
  return { context, page: await context.newPage() };
}

async function expectNoHorizontalBleed(page: Page) {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth };
  });
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 2);
}

async function openAdmissionsMore(page: Page) {
  const more = page.getByRole("button", { name: /open full navigation menu/i });
  await expect(more).toBeVisible({ timeout: 15_000 });
  await more.click();
  await expect(page.getByRole("dialog", { name: /admissions/i })).toBeVisible({ timeout: 5_000 });
}

async function closeAdmissionsMore(page: Page) {
  const close = page.getByRole("dialog").getByRole("button", { name: /^close navigation$/i });
  await expect(close).toBeVisible();
  await close.click();
  await expect(page.getByRole("dialog", { name: /admissions/i })).toHaveCount(0, { timeout: 5_000 });
}

async function openShellNav(page: Page) {
  const toggle = page.getByRole("button", { name: /^Open navigation$/i });
  await expect(toggle).toBeVisible({ timeout: 15_000 });
  await toggle.click();
  await expect(page.locator('[data-nav-open="true"]')).toBeVisible({ timeout: 5_000 });
}

async function closeShellNav(page: Page) {
  const drawerClose = page.locator("aside.issm-sidebar .issm-drawer-close");
  if (await drawerClose.isVisible().catch(() => false)) {
    await drawerClose.click({ timeout: 5_000 });
  } else {
    await page.keyboard.press("Escape");
  }
  await expect(page.locator('[data-nav-open="true"]')).toHaveCount(0, { timeout: 5_000 });
}

test.describe("PR #310 mobile matrix — QA authenticated", () => {
  test.skip(!isQa || isProd, "QA project required; production refused");
  test.setTimeout(420_000);

  test("Manager mobile: More nav, desk, work, logout, no bleed", async ({ browser }) => {
    test.skip(
      !ready("QA_ADMISSIONS_MANAGER_EMAIL", "QA_ADMISSIONS_MANAGER_PASSWORD"),
      "manager missing",
    );
    const { email, password } = envCred(
      ["QA_ADMISSIONS_MANAGER_EMAIL"],
      ["QA_ADMISSIONS_MANAGER_PASSWORD"],
    );
    const { context, page } = await fresh(browser);

    await page.setViewportSize({ width: 390, height: 844 });
    await moduleLogin(page, {
      path: "/admissions/login",
      email,
      password,
      role: "ADMISSIONS_MANAGER",
    });
    await expect(page).not.toHaveURL(/\/admissions\/login(?:\?|$)/, { timeout: 60_000 });

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 844 });

      await page.goto("/admissions/dashboard", { waitUntil: "domcontentloaded" });
      await expect(page.getByText(/Total leads|My leads|Command|pipeline|leads/i).first()).toBeVisible({
        timeout: 45_000,
      });
      await expectNoHorizontalBleed(page);

      if (width <= 1024) {
        await openAdmissionsMore(page);
        await expect(page.getByRole("dialog").getByRole("link", { name: /dashboard|lead desk|my work/i }).first()).toBeVisible();
        await closeAdmissionsMore(page);
      }

      await page.goto("/admissions/leads", { waitUntil: "domcontentloaded" });
      await expect(page.getByText(/lead|desk|filter|record/i).first()).toBeVisible({ timeout: 45_000 });
      await expectNoHorizontalBleed(page);

      await page.goto("/admissions/work", { waitUntil: "domcontentloaded" });
      const work = await page.locator("body").innerText();
      expect(/unable to load work queue/i.test(work)).toBe(false);
      await expectNoHorizontalBleed(page);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await openAdmissionsMore(page);
    await page.getByRole("dialog").getByRole("button", { name: /sign out/i }).click();
    await expect(page).toHaveURL(/\/admissions\/login|\/$|\/login/i, { timeout: 45_000 });
    await context.close();
  });

  test("Admin mobile: command center + lead desk overflow", async ({ browser }) => {
    test.skip(
      !ready("QA_ADMISSIONS_ADMIN_EMAIL", "QA_ADMISSIONS_ADMIN_PASSWORD"),
      "admin missing",
    );
    const { email, password } = envCred(
      ["QA_ADMISSIONS_ADMIN_EMAIL"],
      ["QA_ADMISSIONS_ADMIN_PASSWORD"],
    );
    const { context, page } = await fresh(browser);
    await page.setViewportSize({ width: 375, height: 844 });
    await moduleLogin(page, {
      path: "/admissions/login",
      email,
      password,
      role: "ADMISSIONS_ADMIN",
    });
    await expect(page).not.toHaveURL(/\/admissions\/login(?:\?|$)/, { timeout: 60_000 });

    for (const width of [320, 375, 390, 768] as const) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/admissions/dashboard", { waitUntil: "domcontentloaded" });
      await expect(page.getByText(/Total leads|Command|leads/i).first()).toBeVisible({
        timeout: 45_000,
      });
      await expectNoHorizontalBleed(page);
      await page.goto("/admissions/leads", { waitUntil: "domcontentloaded" });
      await expectNoHorizontalBleed(page);
      if (width < 1024) {
        await openAdmissionsMore(page);
        await closeAdmissionsMore(page);
      }
    }
    await context.close();
  });

  test("Officer mobile: counsellor desk + work", async ({ browser }) => {
    test.skip(
      !ready("QA_ADMISSIONS_OFFICER_EMAIL", "QA_ADMISSIONS_OFFICER_PASSWORD"),
      "officer missing",
    );
    const { email, password } = envCred(
      ["QA_ADMISSIONS_OFFICER_EMAIL"],
      ["QA_ADMISSIONS_OFFICER_PASSWORD"],
    );
    const { context, page } = await fresh(browser);
    await page.setViewportSize({ width: 375, height: 812 });
    await moduleLogin(page, {
      path: "/admissions/login",
      email,
      password,
      role: "COUNSELLOR",
    });
    await expect(page).not.toHaveURL(/\/admissions\/login(?:\?|$)/, { timeout: 60_000 });
    for (const width of [320, 375, 390] as const) {
      await page.setViewportSize({ width, height: 812 });
      await page.goto("/admissions/leads", { waitUntil: "domcontentloaded" });
      await expectNoHorizontalBleed(page);
      await openAdmissionsMore(page);
      await closeAdmissionsMore(page);
      await page.goto("/admissions/work", { waitUntil: "domcontentloaded" });
      await expectNoHorizontalBleed(page);
    }
    await context.close();
  });

  test("Academics Admin mobile: shell drawer + overflow + admissions boundary", async ({ browser }) => {
    test.skip(
      !ready("QA_ACADEMICS_ADMIN_EMAIL", "QA_ACADEMICS_ADMIN_PASSWORD"),
      "academics admin missing",
    );
    const { email, password } = envCred(
      ["QA_ACADEMICS_ADMIN_EMAIL"],
      ["QA_ACADEMICS_ADMIN_PASSWORD"],
    );
    const { context, page } = await fresh(browser);

    await page.setViewportSize({ width: 390, height: 844 });
    await moduleLogin(page, {
      path: "/academics/login",
      email,
      password,
      role: "MODULE_ADMIN",
    });
    await expect(page).not.toHaveURL(/\/academics\/login(?:\?|$)/, { timeout: 60_000 });
    await expect(page.getByText(/academic|dashboard|programme|section|faculty|admin/i).first()).toBeVisible({
      timeout: 45_000,
    });
    await expectNoHorizontalBleed(page);
    await openShellNav(page);
    await expect(page.locator("aside.issm-sidebar .issm-drawer-close")).toBeVisible();
    await closeShellNav(page);

    await page.setViewportSize({ width: 320, height: 568 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await expectNoHorizontalBleed(page);

    await context.clearCookies();
    await moduleLogin(page, {
      path: "/admissions/login",
      email,
      password,
      role: "ADMISSIONS_MANAGER",
    });
    await page.waitForTimeout(2000);
    const denied =
      /login|unauthorized|forbidden/i.test(page.url()) ||
      (await page.getByText(/invalid email or password|not authorized|unauthorized/i).count()) > 0;
    expect(denied).toBe(true);
    await context.close();
  });
});
