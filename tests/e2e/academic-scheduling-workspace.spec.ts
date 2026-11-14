import { expect, test, type Page } from "@playwright/test";
import { envCred, logoutToGateway, moduleLogin } from "../helpers/e2e-login";

/**
 * Read-only Academic Scheduling acceptance.
 * Selects a class in the browser and walks steps. Does not save assignments or publish.
 */
test.describe("Academic Scheduling workspace acceptance", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(180_000);

  const admin = envCred(
    ["DEV_ACADEMICS_ADMIN_EMAIL", "DEV_GSA_EMAIL"],
    ["DEV_ACADEMICS_ADMIN_PASSWORD", "DEV_GSA_PASSWORD"],
  );
  const coordinator = envCred(
    ["DEV_ACADEMICS_COORDINATOR_EMAIL", "SECURITY_E2E_COORDINATOR_A_EMAIL"],
    ["DEV_ACADEMICS_COORDINATOR_PASSWORD", "SECURITY_E2E_COORDINATOR_A_PASSWORD"],
  );
  const faculty = envCred(
    ["DEV_ACADEMICS_FACULTY_EMAIL", "SECURITY_E2E_FACULTY_A_EMAIL"],
    ["DEV_ACADEMICS_FACULTY_PASSWORD", "SECURITY_E2E_FACULTY_A_PASSWORD"],
  );

  test.skip(
    !admin.email || !admin.password || !coordinator.email || !coordinator.password || !faculty.email || !faculty.password,
    "Academics scheduling identities are not configured",
  );

  async function assertNoPageOverflow(page: Page) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  }

  async function assertSelectorsDoNotOverlap(page: Page) {
    const boxes = await page.locator("[data-class-context-grid] select").evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return { top: rect.top, left: rect.left, right: rect.right, bottom: rect.bottom };
      }),
    );
    expect(boxes.length).toBeGreaterThan(1);
    for (let index = 0; index < boxes.length; index += 1) {
      for (let other = index + 1; other < boxes.length; other += 1) {
        const a = boxes[index]!;
        const b = boxes[other]!;
        const separated =
          a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
        expect(separated).toBe(true);
      }
    }
  }

  async function chooseSelect(page: Page, name: string) {
    const select = page
      .locator("label", { has: page.locator("span", { hasText: new RegExp(`^${name}$`) }) })
      .locator("select");
    await expect(select).toBeEnabled({ timeout: 15_000 });
    await expect
      .poll(async () => select.locator("option").count(), { timeout: 15_000 })
      .toBeGreaterThan(1);
    const value = await select.locator("option").evaluateAll((options) => {
      const match = options.find((option) => (option as HTMLOptionElement).value);
      return (match as HTMLOptionElement | undefined)?.value ?? "";
    });
    expect(value).not.toEqual("");
    await select.selectOption(value);
  }

  async function selectClass(page: Page) {
    await chooseSelect(page, "Programme");
    await chooseSelect(page, "Academic year");
    const batch = page.locator("label", { has: page.locator("span", { hasText: /^Batch$/ }) });
    if ((await batch.count()) > 0) {
      await chooseSelect(page, "Batch");
    }
    await chooseSelect(page, "Semester");
    await chooseSelect(page, "Section");
    await page.getByRole("button", { name: "Continue to allocation" }).click();
    await expect(page).toHaveURL(/step=allocate/, { timeout: 60_000 });
    await expect(page).toHaveURL(/sectionId=/);
    await expect(page).toHaveURL(/batchId=/);
    await expect(page).toHaveURL(/semesterId=/);
  }

  async function walkScheduling(page: Page, path: string) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Academic Scheduling" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Select class" })).toBeVisible();
    await assertSelectorsDoNotOverlap(page);
    await selectClass(page);

    await expect(page.getByRole("heading", { name: "Subject & faculty allocation" })).toBeVisible();
    await expect(page.locator("[data-subject-allocation-grid]")).toBeVisible();
    await expect(page.getByRole("button", { name: "Assign class teacher" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Class Teacher" })).toHaveCount(0);
    await expect(page.locator("label").filter({ hasText: /^Programme$/ })).toHaveCount(0);

    await page.getByRole("link", { name: /Continue to timetable/ }).click();
    await expect(page).toHaveURL(/step=timetable/, { timeout: 60_000 });
    await expect(page).toHaveURL(/sectionId=/);
    const timetable = page.locator("[data-timetable-context='locked']");
    await expect(timetable).toBeVisible();
    await expect(timetable.getByText("Programme", { exact: true })).toHaveCount(0);
    await expect(page.locator("[data-weekly-draft-grid]")).toBeVisible();
    await expect(page.getByRole("button", { name: "View Timetable" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);

    await expect(page.getByRole("button", { name: "Validate changes" })).toBeVisible();
    await page.getByRole("button", { name: "Validate changes" }).click();
    await expect(page.getByText("No unsaved periods to validate.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);

    const scrollport = page.locator("[data-weekly-draft-grid]").first();
    await expect(scrollport).toBeVisible();
    const overflowY = await scrollport.evaluate((node) => getComputedStyle(node).overflowY);
    expect(overflowY).toBe("clip");
    const desktop = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    await assertNoPageOverflow(page);
    await expect(page.locator("[data-weekly-draft-grid]")).toBeVisible();
    if (desktop) await page.setViewportSize(desktop);

    await page.getByRole("link", { name: /Review summary/ }).click();
    await expect(page).toHaveURL(/step=review/, { timeout: 60_000 });
    await expect(page).toHaveURL(/programmeId=/);
    await expect(page).toHaveURL(/academicYearId=/);
    await expect(page.getByRole("heading", { name: "Review class schedule" })).toBeVisible();
    await expect(page.getByText("Publishing stays on the timetable class controls.")).toBeVisible();
  }

  test("admin keeps class context across allocation and timetable", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email,
      password: admin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\/admin/, { timeout: 60_000 });
    await walkScheduling(page, "/academics/admin/scheduling");
    await assertNoPageOverflow(page);

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(page.url());
    await expect(page.getByRole("heading", { name: "Review class schedule" })).toBeVisible();
    await assertNoPageOverflow(page);

    for (const viewport of [
      { width: 1366, height: 768 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/academics/admin/scheduling");
      await expect(page.getByRole("heading", { name: "Select class" })).toBeVisible();
      await assertSelectorsDoNotOverlap(page);
      await assertNoPageOverflow(page);
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.getByRole("link", { name: "Academic Scheduling", exact: true }).click();
    await expect(page).toHaveURL(/\/academics\/admin\/scheduling/);
    await assertNoPageOverflow(page);
    await logoutToGateway(page);
  });

  test("coordinator allocates without class-teacher controls", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await moduleLogin(page, {
      path: "/academics/login",
      email: coordinator.email,
      password: coordinator.password,
      role: "FACULTY_COORDINATOR",
    });
    await expect(page).toHaveURL(/\/academics\/coordinator/, { timeout: 60_000 });
    await walkScheduling(page, "/academics/coordinator/scheduling");
    await expect(page.getByRole("link", { name: "Academic Scheduling", exact: true })).toBeVisible();
    await logoutToGateway(page);
  });

  test("faculty scheduling is read-only and outside the admin workspace", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await moduleLogin(page, {
      path: "/academics/login",
      email: faculty.email,
      password: faculty.password,
      role: "FACULTY",
    });
    await expect(page).toHaveURL(/\/academics\/faculty/, { timeout: 60_000 });
    await page.goto("/academics/admin/scheduling");
    await expect(page).toHaveURL(/\/unauthorized/);
    await page.goto("/academics/coordinator/scheduling");
    await expect(page).toHaveURL(/\/unauthorized/);
    await page.goto("/academics/faculty/classes");
    await expect(page).toHaveURL(/\/academics\/faculty\/classes$/);
    await expect(
      page.getByText("No active class assignments yet").or(page.getByRole("columnheader", { name: "Subject" })),
    ).toBeVisible();
    await page.goto("/academics/faculty/timetable");
    await expect(page.getByRole("heading", { name: "My Timetable" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Academic Scheduling", exact: true })).toHaveCount(0);
    await assertNoPageOverflow(page);
  });
});
