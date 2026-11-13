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

  test("timetable is calendar-first with blank cells and Assign Timetable", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email!,
      password: admin.password!,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\//, { timeout: 60_000 });
    await page.goto("/academics/admin/timetable");
    await expect(page.locator("[data-timetable-context]")).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('[data-timetable-surface="calendar"]')).toBeVisible();
    await expect(page.getByText("Timetable").first()).toBeVisible();
    await expect(page.locator("nav").getByText("Academic Scheduling")).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Assign periods" })).toHaveCount(0);
    await expect(page.getByText("Assign periods")).toHaveCount(0);
    const viewToolbar = page.getByRole("toolbar", { name: "Timetable view" });
    await expect(viewToolbar.getByRole("button", { name: "Day", exact: true })).toBeVisible();
    await expect(viewToolbar.getByRole("button", { name: "Week", exact: true })).toBeVisible();
    await expect(viewToolbar.getByRole("button", { name: "Month", exact: true })).toBeVisible();
    await expect(viewToolbar.getByRole("button", { name: "Calendar", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Clear", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Previous", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Today", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Next", exact: true })).toHaveCount(0);
    await expect(page.locator('[data-action="ASSIGN_TIMETABLE"]')).toBeVisible();
    await expect(page.locator('[data-action="ASSIGN_TIMETABLE"]')).toBeDisabled();
    await expect(page.getByText("Click to assign")).toHaveCount(0);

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

    const emptySlot = page.getByRole("button", { name: /Empty timetable slot/i }).first();
    if ((await emptySlot.count()) > 0) {
      await emptySlot.click();
      await expect(page.getByText(/Assign class|Edit pending allocation/i)).toBeVisible();
      await expect(page.locator("#subjectId")).toBeVisible();
      await expect(page.locator("#facultyAssignmentId")).toBeVisible();
      await expect(page.locator("#duration")).toBeVisible();
      const durationOptions = await page.locator("#duration option").allTextContents();
      expect(durationOptions.some((label) => /90 minutes|120 minutes/.test(label))).toBe(true);
      await page.getByRole("button", { name: "Cancel" }).click();
    } else {
      await expect(
        page.getByText(/Select Programme|No subject–faculty|No classes scheduled/i).first(),
      ).toBeVisible();
    }
    await assertNoOverflow(page);
  });

  for (const width of [390, 768, 1366, 1440] as const) {
    test(`timetable viewport ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await moduleLogin(page, {
        path: "/academics/login",
        email: admin.email!,
        password: admin.password!,
        role: "MODULE_ADMIN",
      });
      await page.goto("/academics/admin/timetable");
      await expect(page.locator('[data-timetable-surface="calendar"]')).toBeVisible({
        timeout: 60_000,
      });
      await expect(page.locator('[data-action="ASSIGN_TIMETABLE"]')).toBeVisible();
      await assertNoOverflow(page);
    });
  }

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
    await expect(page.getByRole("tablist", { name: "Assessment category" })).toHaveCount(0);
    const create = page.getByRole("link", { name: /Create Assessment/i });
    await expect(create).toBeVisible();
    await create.click();
    await expect(page).toHaveURL(/\/assessments\/new/, { timeout: 30_000 });
    await expect(page.getByText("Questions & Assessment Method")).toBeVisible();
    await expect(page.getByRole("button", { name: "Upload Questions" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Google Forms Link" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Create Questions Manually" })).toBeVisible();
    await page.getByRole("button", { name: "Upload Questions" }).click();
    await expect(page.locator("[data-question-file='spreadsheet']")).toBeVisible();
    await expect(page.locator("[data-question-file='pdf']")).toBeVisible();
    await expect(page.getByRole("button", { name: "Download CSV template" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Download Excel template" })).toBeVisible();
    await page.getByRole("button", { name: "Google Forms Link" }).click();
    await expect(page.locator("#google-form-url")).toBeVisible();
    await page.locator("#google-form-url").fill("not a url");
    await expect(page.getByRole("alert").first()).toBeVisible();
    await page.getByRole("button", { name: "Create Questions Manually" }).click();
    await page.getByRole("button", { name: "Add Question" }).click();
    await expect(page.locator("#create-prompt-1")).toBeVisible();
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
    await expect(page.getByRole("tablist", { name: "Marks category" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Internal" })).toBeVisible();
    await expect(page.getByRole("button", { name: "PGPM" })).toBeVisible();
    await expect(page.getByRole("button", { name: "MBA" })).toBeVisible();
    const demo = page.getByText(/Demo Data — Local Preview Only/i);
    if ((await demo.count()) > 0) {
      await expect(demo.first()).toBeVisible();
      await expect(page.getByText(/DEMO25/i).first()).toBeVisible();
      await page.getByRole("button", { name: "PGPM" }).click();
      await expect(page.getByText(/PGPM/i).first()).toBeVisible();
      await page.getByRole("button", { name: "MBA" }).click();
      await expect(page.getByText(/MBA/i).first()).toBeVisible();
    } else {
      await expect(page.getByRole("tablist", { name: "Marks category" })).toBeVisible();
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
    await expect(page.getByRole("link", { name: "Request Document" }).or(page.getByRole("button", { name: "Request Document" }))).toBeVisible();
    await expect(page.getByRole("tablist", { name: "Document status" })).toBeVisible();
    await expect(page.getByText(/Teaching Materials/i)).toHaveCount(0);
    const demo = page.locator("[data-documents-collection='demo']");
    if ((await demo.count()) > 0) {
      await page.getByRole("button", { name: "Request Document" }).click();
      await page.getByRole("button", { name: "Create request" }).click();
      await expect(page.getByText("DEMO25004")).toBeVisible();
      await page.getByRole("button", { name: "Preview recipient upload" }).click();
      await page.getByRole("button", { name: "Upload requested file" }).first().click();
      await page.getByRole("button", { name: "Received" }).click();
      await expect(page.getByText("RECEIVED").first()).toBeVisible();
    }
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
