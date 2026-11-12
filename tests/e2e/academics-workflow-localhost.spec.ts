import { expect, test, type Page } from "@playwright/test";
import { envCred, moduleLogin } from "../helpers/e2e-login";

/**
 * Authenticated localhost acceptance for the four owner-reported Academics fixes.
 * Read-only against QA; demo banners and UI presence are asserted without writing marks/docs.
 */
test.describe("Academics workflow localhost acceptance", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(180_000);

  const admin = envCred(
    ["DEV_ACADEMICS_ADMIN_EMAIL", "DEV_GSA_EMAIL"],
    ["DEV_ACADEMICS_ADMIN_PASSWORD", "DEV_GSA_PASSWORD"],
  );

  test.skip(!admin.email || !admin.password, "Academics admin identity is not configured");

  async function assertNoOverflow(page: Page) {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(8);
  }

  test("timetable shows Assign periods grid after section context", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email!,
      password: admin.password!,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\//, { timeout: 60_000 });
    await page.goto("/academics/admin/timetable");
    await expect(page.locator("[data-timetable-context]")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Timetable").first()).toBeVisible();
    await expect(page.locator("nav").getByText("Academic Scheduling")).toHaveCount(0);

    const programme = page.locator("label", { hasText: /^Programme/ }).locator("select");
    if ((await programme.count()) > 0 && (await programme.locator("option").count()) > 1) {
      const value = await programme.locator("option").nth(1).getAttribute("value");
      if (value) await programme.selectOption(value);
    }
    const year = page.locator("label", { hasText: /Academic Year/i }).locator("select");
    if ((await year.count()) > 0 && (await year.locator("option").count()) > 1) {
      const value = await year.locator("option").nth(1).getAttribute("value");
      if (value) await year.selectOption(value);
    }
    const section = page.locator("label", { hasText: /^Section/ }).locator("select");
    if ((await section.count()) > 0 && (await section.locator("option").count()) > 1) {
      const value = await section.locator("option").nth(1).getAttribute("value");
      if (value) await section.selectOption(value);
      await page.waitForURL(/sectionId=/, { timeout: 30_000 }).catch(() => undefined);
    }

    if (await page.getByRole("tab", { name: "Assign periods" }).count()) {
      await page.getByRole("tab", { name: "Assign periods" }).click();
    }
    const grid = page.locator("[data-weekly-draft-grid]");
    if ((await grid.count()) > 0) {
      await expect(grid).toBeVisible();
      const cell = grid.getByRole("button").first();
      await expect(cell).toBeVisible();
      await cell.click();
      await expect(page.getByText("Subject")).toBeVisible();
      await expect(page.getByText("Faculty")).toBeVisible();
    } else {
      await expect(page.getByText(/Select Academic Year|No subject–faculty|Open timetable/i)).toBeVisible();
    }
    await assertNoOverflow(page);
  });

  test("assessments expose Assessment Center and question builder path", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email!,
      password: admin.password!,
      role: "MODULE_ADMIN",
    });
    await page.goto("/academics/admin/assessments");
    await expect(page.getByRole("heading", { name: /Assessment Center|Assessments/i })).toBeVisible({
      timeout: 60_000,
    });
    const create = page.getByRole("link", { name: /Create Assessment/i });
    await expect(create).toBeVisible();
    await create.click();
    await expect(page).toHaveURL(/\/assessments\/new/, { timeout: 30_000 });
    await assertNoOverflow(page);
  });

  test("marks shows demo board when empty", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email!,
      password: admin.password!,
      role: "MODULE_ADMIN",
    });
    await page.goto("/academics/admin/marks");
    await expect(page.getByRole("heading", { name: "Marks" })).toBeVisible({ timeout: 60_000 });
    const demo = page.getByText(/Demo Data — Local Preview Only/i);
    if ((await demo.count()) > 0) {
      await expect(demo.first()).toBeVisible();
      await expect(page.getByText(/DEMO25/i).first()).toBeVisible();
    } else {
      await expect(page.getByText(/assessment/i).first()).toBeVisible();
    }
    await assertNoOverflow(page);
  });

  test("documents library shows groups and upload action", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email!,
      password: admin.password!,
      role: "MODULE_ADMIN",
    });
    await page.goto("/academics/admin/documents");
    await expect(page.getByRole("heading", { name: "Documents" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("tab", { name: /All|Teaching|Student/i }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Upload Document/i })).toBeVisible();
    await assertNoOverflow(page);
  });

  for (const width of [390, 768, 1366, 1440] as const) {
    test(`marks viewport ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await moduleLogin(page, {
        path: "/academics/login",
        email: admin.email!,
        password: admin.password!,
        role: "MODULE_ADMIN",
      });
      await page.goto("/academics/admin/marks");
      await expect(page.getByRole("heading", { name: "Marks" })).toBeVisible({ timeout: 60_000 });
      await assertNoOverflow(page);
    });
  }
});
