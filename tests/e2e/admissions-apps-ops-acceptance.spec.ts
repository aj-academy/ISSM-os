import { expect, test, type Page } from "@playwright/test";
import { envCred, moduleLogin } from "../helpers/e2e-login";

const BREAKPOINTS = [1440, 1280, 1024, 768, 390, 360] as const;

/**
 * Live DEV cohort with seat_capacity + applications (ISSM UAT).
 * Programme TEST_PA is ARCHIVED so it is omitted from the Programme selector;
 * cycle + offering URL scope still drives analytics and list filters.
 */
const SCOPE = {
  cycleId: "185cdddf-10e5-48a9-9308-2ae2c9400c79",
  programmeCode: "TEST_PA",
  offeringId: "31b378cb-3254-48e4-abe8-4b50ef5832b9",
} as const;

const SCOPE_QS = `cycleId=${SCOPE.cycleId}&offeringId=${SCOPE.offeringId}`;

const FUNNEL_ROUNDS = [
  "ROUND_1_MET",
  "ROUND_2_INTERVIEW",
  "ROUND_3_COUNSELLING",
  "ROUND_4_FEES",
  "ROUND_5_CONFIRMATION",
] as const;

const WORKLOAD = [
  { label: /Pre-Screening Pending/i, round: "PRE_SCREENING" },
  { label: /MET Pending/i, round: "ROUND_1_MET" },
  { label: /Personal Interviews Pending/i, round: "ROUND_2_INTERVIEW" },
  { label: /Counsellor Discussions Pending/i, round: "ROUND_3_COUNSELLING" },
  { label: /Fee Discussions Pending/i, round: "ROUND_4_FEES" },
  { label: /Confirmation Pending/i, round: "ROUND_5_CONFIRMATION" },
  { label: /Handover Pending/i, round: "HANDOVER" },
] as const;

async function assertNoHorizontalPageOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth };
  });
  expect(
    overflow.scrollWidth,
    `horizontal overflow scrollWidth=${overflow.scrollWidth} clientWidth=${overflow.clientWidth}`,
  ).toBeLessThanOrEqual(overflow.clientWidth + 2);
}

async function loginOfficer(page: Page) {
  const officer = envCred(
    ["DEV_ADMISSIONS_ADMIN_EMAIL", "DEV_ADMISSIONS_OFFICER_EMAIL"],
    ["DEV_ADMISSIONS_ADMIN_PASSWORD", "DEV_ADMISSIONS_OFFICER_PASSWORD"],
  );
  test.skip(!officer.email || !officer.password, "admissions officer/admin identity missing");
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await moduleLogin(page, {
        path: "/admissions/login",
        email: officer.email,
        password: officer.password,
        role: "MODULE_ADMIN",
      });
      await expect(page).toHaveURL(/\/admissions\/(dashboard|admin)/, { timeout: 45_000 });
      if (/\/admissions\/admin/.test(page.url())) {
        await page.goto("/admissions/dashboard");
      }
      await expect(page).toHaveURL(/\/admissions\/dashboard/, { timeout: 45_000 });
      return;
    } catch (error) {
      lastError = error;
      await page.context().clearCookies();
      await page.waitForTimeout(1500 * attempt);
    }
  }
  throw lastError;
}

async function expectScopedFilterValues(page: Page) {
  await page.getByRole("button", { name: /^Filters/i }).click();
  await expect(page.locator("#scopeCycleId")).toHaveValue(SCOPE.cycleId, { timeout: 60_000 });
  await expect(page.locator("#scopeOfferingId")).toHaveValue(SCOPE.offeringId);
  await page.keyboard.press("Escape");
}

async function gotoScopedApplications(page: Page, extra = "") {
  const qs = extra ? `${SCOPE_QS}&${extra}` : SCOPE_QS;
  await page.goto(`/admissions/applications?${qs}`);
  await expect(page.getByText("Reached funnel")).toBeVisible({ timeout: 90_000 });
  await expect(page).toHaveURL(new RegExp(`cycleId=${SCOPE.cycleId}`));
  await expect(page).toHaveURL(new RegExp(`offeringId=${SCOPE.offeringId}`));
  await expectScopedFilterValues(page);
}

test.describe("admissions applications operations acceptance", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(420_000);

  test("live workspace: health, funnel, workload, filters, intake, search", async ({ page }) => {
    await loginOfficer(page);
    await gotoScopedApplications(page);

    await expect(page.getByText("Active in journey")).toBeVisible();
    await expect(page.getByText("App → Confirmed %")).toBeVisible();
    await expect(page.getByText("Reached funnel")).toBeVisible();
    await expect(page.getByText("Current workload")).toBeVisible();
    await expect(page.getByRole("link", { name: /R1 MET/i }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /R3 Counselling/i }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /Pre-Screening Pending/i }).first()).toBeVisible();
    await expect(page.getByText("Capacity").first()).toBeVisible();
    await expect(page.getByText("Remaining").first()).toBeVisible();

    const funnelStages: Array<{ round: string; href: string; count: number }> = [];
    for (const round of FUNNEL_ROUNDS) {
      const funnelLink = page.locator(`a[href*="reachedRound=${round}"]`).first();
      await expect(funnelLink).toBeVisible();
      const href = await funnelLink.getAttribute("href");
      expect(href).toBeTruthy();
      const countText = await funnelLink.locator("p").nth(1).innerText();
      const funnelCount = Number(countText.replace(/[^\d]/g, ""));
      expect(Number.isFinite(funnelCount)).toBeTruthy();
      funnelStages.push({ round, href: href!, count: funnelCount });
    }

    const reconciliation: Record<string, { funnel: number; urlOk: boolean }> = {};
    for (const stage of funnelStages) {
      await page.goto(stage.href);
      await expect(page).toHaveURL(new RegExp(`reachedRound=${stage.round}`), { timeout: 60_000 });
      expect(page.url()).not.toMatch(/businessRound=/);
      await expect(page).toHaveURL(new RegExp(`cycleId=${SCOPE.cycleId}`));
      await expect(page).toHaveURL(new RegExp(`offeringId=${SCOPE.offeringId}`));
      reconciliation[stage.round] = {
        funnel: stage.count,
        urlOk: page.url().includes(`reachedRound=${stage.round}`),
      };
    }
    process.stdout.write(`REACHED_CLICK_RECONCILIATION ${JSON.stringify(reconciliation)}\n`);

    await gotoScopedApplications(page);
    const workloadLinks: Array<{ round: string; href: string }> = [];
    for (const item of WORKLOAD) {
      const link = page.getByRole("link", { name: item.label }).first();
      await expect(link).toBeVisible();
      const href = await link.getAttribute("href");
      expect(href).toBeTruthy();
      expect(href!).toContain(`businessRound=${item.round}`);
      workloadLinks.push({ round: item.round, href: href! });
    }
    for (const item of workloadLinks) {
      await page.goto(item.href);
      await expect(page).toHaveURL(new RegExp(`businessRound=${item.round}`), {
        timeout: 60_000,
      });
      await expect(page).toHaveURL(new RegExp(`cycleId=${SCOPE.cycleId}`));
      await expect(page).toHaveURL(new RegExp(`offeringId=${SCOPE.offeringId}`));
    }

    await gotoScopedApplications(page);
    await page.reload();
    await expect(page).toHaveURL(new RegExp(`cycleId=${SCOPE.cycleId}`), { timeout: 90_000 });
    await expect(page).toHaveURL(new RegExp(`offeringId=${SCOPE.offeringId}`));
    await expectScopedFilterValues(page);

    await page.getByRole("button", { name: /^Filters/i }).click();
    await expect(page.getByText("Journey", { exact: true })).toBeVisible();
    await expect(page.getByText("Academic", { exact: true })).toBeVisible();
    await expect(page.getByText("Outcome", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Application status")).toBeVisible();
    await expect(page.locator("#scopeCycleId")).toHaveValue(SCOPE.cycleId);
    await expect(page.locator("#scopeOfferingId")).toHaveValue(SCOPE.offeringId);
    await page.locator("#businessRound").selectOption("ROUND_3_COUNSELLING");
    await page.locator("#roundStatus").selectOption("Pending");
    await page.getByRole("button", { name: /Apply filters/i }).click();
    await expect(page).toHaveURL(/businessRound=ROUND_3_COUNSELLING/);
    await expect(page).toHaveURL(/roundStatus=Pending/);
    await expect(page).toHaveURL(new RegExp(`cycleId=${SCOPE.cycleId}`));
    await expect(page).toHaveURL(new RegExp(`offeringId=${SCOPE.offeringId}`));

    await page.getByRole("button", { name: /^Filters/i }).click();
    await page.getByRole("button", { name: /^Reset$/i }).click();
    await expect(page).not.toHaveURL(/cycleId=/);
    await expect(page).not.toHaveURL(/businessRound=/);

    await gotoScopedApplications(page);
    await expect(
      page.getByRole("heading", { name: /External website|Public forms/i }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: /^Intake/i }).click();
    await expect(page.getByRole("menuitem", { name: /Integrations/i })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /Forms/i })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /Manual entry/i })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /Import/i })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /Intake inbox/i })).toBeVisible();
    await page.getByRole("menuitem", { name: /Forms/i }).click();
    await expect(page).toHaveURL(/\/admissions\/applications\/forms/, { timeout: 45_000 });

    await gotoScopedApplications(page);
    const search = page.locator("#header-search");
    await search.fill("TEST");
    await search.press("Enter");
    await expect(page).toHaveURL(/search=TEST/);
    await expect(page.locator("#scopeOfferingId")).toHaveValue(SCOPE.offeringId);
    await search.fill("");
    await search.press("Enter");
    await expect(page.locator("#scopeOfferingId")).toHaveValue(SCOPE.offeringId);

    await page.goto(`/admissions/dashboard?cycleId=${SCOPE.cycleId}`);
    await expect(page.getByText(/Five-round admissions funnel|Reached funnel/i).first()).toBeVisible(
      { timeout: 90_000 },
    );
    await expect(page.getByText(/R1 MET/i).first()).toBeVisible();
    await expect(page.getByText(/R3 Counselling/i).first()).toBeVisible();
    await expect(page.getByText(/Process queue|Current workload/i).first()).toBeVisible();
  });

  test("responsive applications ops matrix", async ({ page }) => {
    await loginOfficer(page);
    await gotoScopedApplications(page);

    for (const width of BREAKPOINTS) {
      await page.setViewportSize({ width, height: width <= 768 ? 844 : 900 });
      await expect(page.getByRole("button", { name: /^Filters/i })).toBeVisible();
      await expect(page.getByRole("button", { name: /^Intake/i })).toBeVisible();
      await expect(page.getByText("Reached funnel")).toBeVisible();
      await expect(page.getByText("Current workload")).toBeVisible();
      await assertNoHorizontalPageOverflow(page);

      const funnelScroll = page.locator("ol").filter({ has: page.getByText("R1 MET") }).first();
      await expect(funnelScroll).toBeVisible();
      const funnelBox = await funnelScroll.boundingBox();
      expect(funnelBox?.width ?? 0).toBeGreaterThan(200);

      await page.getByRole("button", { name: /^Filters/i }).click();
      await expect(page.getByRole("button", { name: /Apply filters/i })).toBeVisible();
      await expect(page.getByRole("button", { name: /^Reset$/i })).toBeVisible();
      await expect(page.getByText("Journey", { exact: true })).toBeVisible();
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: /^Intake/i }).click();
      await expect(page.getByRole("menuitem", { name: /Import/i })).toBeVisible();
      await page.keyboard.press("Escape");
    }
  });
});
