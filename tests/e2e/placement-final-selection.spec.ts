import { expect, test } from "@playwright/test";
import { envCred, moduleLogin, logoutToGateway } from "../helpers/e2e-login";

/**
 * Phase 9 Step 2 targeted E2E — Final Selection staff workspace smoke.
 * Verifies route access and tab presence; does not mutate production-like data.
 */
test.describe("Phase 9 final selection workspace E2E", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(180_000);

  const head = envCred(
    ["DEV_PLACEMENTS_HEAD_EMAIL", "DEV_PLACEMENTS_ADMIN_EMAIL"],
    ["DEV_PLACEMENTS_HEAD_PASSWORD", "DEV_PLACEMENTS_ADMIN_PASSWORD"],
  );
  const coordinator = envCred(
    ["DEV_PLACEMENTS_COORDINATOR_EMAIL"],
    ["DEV_PLACEMENTS_COORDINATOR_PASSWORD"],
  );
  const student = envCred(
    ["DEV_PLACEMENTS_STUDENT_EMAIL"],
    ["DEV_PLACEMENTS_STUDENT_PASSWORD"],
  );
  const faculty = envCred(["DEV_ACADEMICS_FACULTY_EMAIL"], ["DEV_ACADEMICS_FACULTY_PASSWORD"]);

  const configured = Boolean(head.email && head.password);
  test.skip(!configured, "Placement review identities are not configured");

  test("Head can open Final Selection tab on a real drive", async ({ page }) => {
    await moduleLogin(page, {
      path: "/placements/login",
      email: head.email,
      password: head.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/placements\/dashboard/, { timeout: 30_000 });

    await page.goto("/placements/drives");
    await expect(page).toHaveURL(/\/placements\/drives/, { timeout: 30_000 });

    const demoLink = page.getByRole("link", { name: /DEMO_OPEN_2026/i }).first();
    if (await demoLink.count()) {
      await demoLink.click();
    } else {
      const firstDrive = page.locator('a[href*="/placements/drives/"]').first();
      await expect(firstDrive).toBeVisible({ timeout: 30_000 });
      await firstDrive.click();
    }

    await expect(page).toHaveURL(/\/placements\/drives\/[^/]+/, { timeout: 30_000 });
    await page.getByRole("link", { name: "Final Selection" }).click();
    await expect(page).toHaveURL(/\/final-selection/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { level: 2, name: "Final Selection" })).toBeVisible();
    await logoutToGateway(page);
  });

  test("Coordinator can open the same Final Selection workspace", async ({ page }) => {
    test.skip(!coordinator.email || !coordinator.password, "Coordinator identity missing");
    await moduleLogin(page, {
      path: "/placements/login",
      email: coordinator.email,
      password: coordinator.password,
      role: "PLACEMENT_COORDINATOR",
    });
    await expect(page).toHaveURL(/\/placements\/dashboard/, { timeout: 30_000 });
    await page.goto("/placements/drives");
    const demo = page.getByRole("link", { name: /DEMO_OPEN_2026/i }).first();
    if (await demo.isVisible().catch(() => false)) {
      await demo.click();
    } else {
      await page.locator('a[href*="/placements/drives/"]').first().click();
    }
    await page.getByRole("link", { name: "Final Selection" }).click();
    await expect(page).toHaveURL(/\/final-selection/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { level: 2, name: "Final Selection" })).toBeVisible();
    await logoutToGateway(page);
  });

  test("Student My Selection Status loads without Offer UI or new Final Selection nav", async ({
    page,
  }) => {
    test.skip(!student.email || !student.password, "Student identity missing");
    await moduleLogin(page, {
      path: "/placements/login",
      email: student.email,
      password: student.password,
      role: "STUDENT",
    });
    await expect(page).toHaveURL(/\/placements\/(dashboard|my-drives)/, { timeout: 30_000 });
    await page.goto("/placements/my-selection-status");
    await expect(page).toHaveURL(/\/placements\/my-selection-status/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { name: /My selection status/i })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("navigation", { name: /Student placement journey/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /My Final Selection|My Offers/i })).toHaveCount(0);
    const body = await page.locator("body").innerText();
    expect(body).not.toMatch(/Accept Offer|Decline Offer|Offered CTC|View Offer|Download Offer/i);
    expect(body).not.toMatch(/correction reason|corrected by|staff remarks/i);
    expect(body).not.toMatch(/RECOMMEND_PROGRESS/i);
    await logoutToGateway(page);
  });

  test("Student cannot open Final Selection staff route", async ({ page }) => {
    test.skip(!student.email || !student.password, "Student identity missing");
    await moduleLogin(page, {
      path: "/placements/login",
      email: student.email,
      password: student.password,
      role: "STUDENT",
    });
    await expect(page).toHaveURL(/\/placements\/(dashboard|my-drives)/, { timeout: 30_000 });
    await page.goto("/placements/drives/00000000-0000-4000-8000-000000000001/final-selection");
    await page.waitForTimeout(1500);
    expect(page.url()).not.toMatch(/\/placements\/drives\/.+\/final-selection/);
    await logoutToGateway(page);
  });

  test("No-placement faculty is denied Final Selection staff route", async ({ page }) => {
    test.skip(!faculty.email || !faculty.password, "Faculty identity missing");
    await moduleLogin(page, {
      path: "/academics/login",
      email: faculty.email,
      password: faculty.password,
      role: "FACULTY",
    });
    await page.goto("/placements/drives");
    await page.waitForTimeout(1500);
    const url = page.url();
    expect(url).not.toMatch(/\/placements\/drives\/.+\/final-selection/);
    if (url.includes("/placements/")) {
      const denied = await page
        .getByText(/do not have access|Unauthorized|denied|Ask an administrator/i)
        .count();
      const login = url.includes("/login");
      expect(denied > 0 || login || url.includes("/dashboard")).toBeTruthy();
    }
  });
});
