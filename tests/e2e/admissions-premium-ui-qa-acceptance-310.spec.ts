/**
 * PR #310 acceptance — authenticated QA smoke on working identities only.
 * Refuses Production. Does not send WhatsApp/email. Does not mutate fixtures.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import { envCred, firstEnv, globalSuperAdminLogin, moduleLogin } from "../helpers/e2e-login";
import { loadLocalEnv } from "../helpers/load-local-env";

loadLocalEnv();

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const isQa = supabaseUrl.includes("wfjfqrhrvfxhtehipnwv");
const isProd = supabaseUrl.includes("ulfpefapjpglqrqbmgxp");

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
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
    };
  });
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 2);
}

test.describe("PR #310 acceptance — QA authenticated smoke", () => {
  test.skip(!isQa || isProd, "QA project required; production refused");
  test.setTimeout(420_000);

  test("GSA reaches Admissions Command Center", async ({ browser }) => {
    test.skip(!ready("QA_GSA_EMAIL", "QA_GSA_PASSWORD"), "QA_GSA credentials not usable");
    const { email, password } = envCred(["QA_GSA_EMAIL"], ["QA_GSA_PASSWORD"]);
    const { context, page } = await fresh(browser);
    await page.setViewportSize({ width: 1440, height: 900 });
    await globalSuperAdminLogin(page, email, password, "/admissions/dashboard");
    await page.goto("/admissions/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Total leads|My leads|Command|pipeline|leads/i).first()).toBeVisible({
      timeout: 60_000,
    });
    await expectNoHorizontalBleed(page);
    await context.close();
  });

  test("Manager: Command Center, Lead Desk, Lead Profile, My Work, scroll contract", async ({
    browser,
  }) => {
    test.skip(
      !ready("QA_ADMISSIONS_MANAGER_EMAIL", "QA_ADMISSIONS_MANAGER_PASSWORD"),
      "QA_ADMISSIONS_MANAGER credentials not usable",
    );
    const { email, password } = envCred(
      ["QA_ADMISSIONS_MANAGER_EMAIL"],
      ["QA_ADMISSIONS_MANAGER_PASSWORD"],
    );
    const { context, page } = await fresh(browser);
    await page.setViewportSize({ width: 1440, height: 900 });
    await moduleLogin(page, {
      path: "/admissions/login",
      email,
      password,
      role: "ADMISSIONS_MANAGER",
    });
    await expect(page).not.toHaveURL(/\/admissions\/login(?:\?|$)/, { timeout: 60_000 });

    await page.goto("/admissions/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Total leads|My leads|Command|pipeline|leads/i).first()).toBeVisible({
      timeout: 60_000,
    });

    await page.goto("/admissions/leads", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Lead Desk|lead|filter|record/i).first()).toBeVisible({
      timeout: 60_000,
    });
    // #311 / premium: sidebar scroll region or admissions sidebar present
    const sidebar = page.locator("[data-issm-sidebar-scroll], .issm-side, nav").first();
    await expect(sidebar).toBeVisible({ timeout: 30_000 });

    const firstLead = page.locator('a[href*="/admissions/leads/"]').first();
    if (await firstLead.isVisible().catch(() => false)) {
      await firstLead.click();
      await expect(page).toHaveURL(/\/admissions\/leads\//, { timeout: 45_000 });
      await expect(page.getByText(/Open WhatsApp|Call|Follow|Activity|Source/i).first()).toBeVisible({
        timeout: 45_000,
      });
      // #301 branding: logo frame / no campus Viewing on Admissions shell
      const viewing = page.getByText(/Viewing:\s*(Alagappa|MUST|Malaysia)/i);
      await expect(viewing).toHaveCount(0);
    }

    await page.goto("/admissions/work", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/My Work|Team Work|follow-up|task|empty|queue/i).first()).toBeVisible({
      timeout: 60_000,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admissions/leads", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/lead|filter|desk/i).first()).toBeVisible({ timeout: 45_000 });
    await expectNoHorizontalBleed(page);

    await context.close();
  });

  test("Officer (COUNSELLOR): Lead Desk + My Work; no unexpected horizontal scroll", async ({
    browser,
  }) => {
    test.skip(
      !ready("QA_ADMISSIONS_OFFICER_EMAIL", "QA_ADMISSIONS_OFFICER_PASSWORD"),
      "QA_ADMISSIONS_OFFICER credentials not usable",
    );
    const { email, password } = envCred(
      ["QA_ADMISSIONS_OFFICER_EMAIL"],
      ["QA_ADMISSIONS_OFFICER_PASSWORD"],
    );
    const { context, page } = await fresh(browser);
    await page.setViewportSize({ width: 1440, height: 900 });
    await moduleLogin(page, {
      path: "/admissions/login",
      email,
      password,
      role: "COUNSELLOR",
    });
    await expect(page).not.toHaveURL(/\/admissions\/login(?:\?|$)/, { timeout: 60_000 });

    await page.goto("/admissions/leads", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/lead|filter|desk/i).first()).toBeVisible({ timeout: 60_000 });

    await page.goto("/admissions/work", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/My Work|follow-up|task|empty|queue/i).first()).toBeVisible({
      timeout: 60_000,
    });

    for (const width of [320, 375, 390, 430, 768, 1024]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/admissions/dashboard", { waitUntil: "domcontentloaded" });
      await expect(page.locator("body")).toBeVisible();
      await expectNoHorizontalBleed(page);
    }

    await context.close();
  });

});
