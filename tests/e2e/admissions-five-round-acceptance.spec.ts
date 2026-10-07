import { expect, test, type Page } from "@playwright/test";
import { envCred, moduleLogin } from "../helpers/e2e-login";

const BREAKPOINTS = [1440, 1280, 1024, 768, 390, 360] as const;

const QUEUE_ROUNDS = [
  { label: /Pre-Screening Pending/i, round: "PRE_SCREENING" },
  { label: /MET Pending/i, round: "ROUND_1_MET" },
  { label: /Personal Interviews Pending/i, round: "ROUND_2_INTERVIEW" },
  { label: /Counsellor Discussions Pending/i, round: "ROUND_3_COUNSELLING" },
  { label: /Fee Discussions Pending/i, round: "ROUND_4_FEES" },
  { label: /Confirmation Pending/i, round: "ROUND_5_CONFIRMATION" },
] as const;

async function assertNoHorizontalPageOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
    };
  });
  expect(
    overflow.scrollWidth,
    `horizontal overflow scrollWidth=${overflow.scrollWidth} clientWidth=${overflow.clientWidth}`,
  ).toBeLessThanOrEqual(overflow.clientWidth + 2);
}

async function loginOfficer(page: Page) {
  const officer = envCred(
    ["DEV_ADMISSIONS_OFFICER_EMAIL", "DEV_ADMISSIONS_ADMIN_EMAIL"],
    ["DEV_ADMISSIONS_OFFICER_PASSWORD", "DEV_ADMISSIONS_ADMIN_PASSWORD"],
  );
  test.skip(!officer.email || !officer.password, "admissions officer/admin identity missing");
  await moduleLogin(page, {
    path: "/admissions/login",
    email: officer.email,
    password: officer.password,
    role: officer.email.includes("admin") ? "MODULE_ADMIN" : "ADMISSIONS_ADMIN",
  });
  await expect(page).toHaveURL(/\/admissions\/(dashboard|admin)/, { timeout: 45_000 });
  if (/\/admissions\/admin/.test(page.url())) {
    await page.goto("/admissions/dashboard");
  }
  await expect(page).toHaveURL(/\/admissions\/dashboard/, { timeout: 45_000 });
}

test.describe("admissions five-round acceptance", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(180_000);

  test("dashboard queue click-through preserves businessRound filter", async ({ page }) => {
    await loginOfficer(page);
    await expect(page.getByText(/Five-round admissions funnel/i)).toBeVisible({ timeout: 45_000 });
    await expect(page.getByText(/Process queue/i)).toBeVisible();

    for (const item of QUEUE_ROUNDS) {
      const link = page.getByRole("link", { name: item.label }).first();
      await expect(link).toBeVisible();
      await link.click();
      await expect(page).toHaveURL(new RegExp(`businessRound=${item.round}`), {
        timeout: 45_000,
      });
      const roundSelect = page.locator("#businessRound");
      await expect(roundSelect).toHaveValue(item.round);
      await page.goto("/admissions/dashboard");
      await expect(page.getByText(/Process queue/i)).toBeVisible({ timeout: 45_000 });
    }
  });

  for (const width of BREAKPOINTS) {
    test(`responsive dashboard @${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width <= 768 ? 844 : 900 });
      await loginOfficer(page);
      await expect(page.getByText(/Admissions business overview|My pipeline snapshot/i)).toBeVisible({
        timeout: 45_000,
      });
      await expect(page.getByText(/Five-round admissions funnel/i)).toBeVisible();
      await expect(page.getByText(/Process queue/i)).toBeVisible();
      await expect(page.getByRole("link", { name: /Pre-Screening Pending/i }).first()).toBeVisible();
      await assertNoHorizontalPageOverflow(page);
    });

    test(`responsive applications @${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width <= 768 ? 844 : 900 });
      await loginOfficer(page);
      await page.goto("/admissions/applications?businessRound=PRE_SCREENING");
      await expect(page.getByText(/Reached funnel|Current workload|Applications/i).first()).toBeVisible({
        timeout: 45_000,
      });
      await page.getByRole("button", { name: /^Filters/i }).click();
      await expect(page.locator("#businessRound")).toBeVisible({ timeout: 45_000 });
      await expect(page.locator("#roundStatus")).toBeVisible();
      await expect(page.locator("#businessRound")).toHaveValue("PRE_SCREENING");
      await assertNoHorizontalPageOverflow(page);
    });
  }

  test("responsive workspace counselling + fees tabs", async ({ page }) => {
    await loginOfficer(page);
    await page.goto("/admissions/applications?status=SUBMITTED");
    await expect(page.getByRole("link", { name: /^Open$/i }).first()).toBeVisible({
      timeout: 45_000,
    });
    await page.getByRole("link", { name: /^Open$/i }).first().click();
    await expect(page).toHaveURL(/\/admissions\/applications\/[0-9a-f-]+/i, { timeout: 45_000 });

    for (const width of [1440, 768, 390, 360] as const) {
      await page.setViewportSize({ width, height: width <= 768 ? 844 : 900 });
      await expect(page.getByText(/Current stage/i)).toBeVisible({ timeout: 30_000 });
      await page.getByRole("tab", { name: /Counselling/i }).click();
      await expect(page.getByText(/Counsellor|Counselling|Discussion/i).first()).toBeVisible({
        timeout: 30_000,
      });
      await page.getByRole("tab", { name: /Fees/i }).click();
      await expect(page.getByText(/Fee|Fees|Discussion/i).first()).toBeVisible({
        timeout: 30_000,
      });
      await assertNoHorizontalPageOverflow(page);
    }
  });
});
