import { expect, test } from "@playwright/test";
import { envCred, moduleLogin, logoutToGateway } from "../helpers/e2e-login";

/**
 * Phase 8 Step 4 targeted E2E — UI smoke against live DEV identities.
 * Does not mutate interview data; verifies route access and privacy shell.
 */
test.describe("Phase 8 interview workspace E2E", () => {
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

  const configured = Boolean(head.email && head.password && student.email && student.password);
  test.skip(!configured, "Placement review identities are not configured");

  test("Head can open Interviews tab on a real drive", async ({ page }) => {
    await moduleLogin(page, {
      path: "/placements/login",
      email: head.email,
      password: head.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/placements\/dashboard/, { timeout: 30_000 });

    // Prefer known DEMO_OPEN_2026 from DEV UAT fixtures; fall back to drives list.
    await page.goto("/placements/drives");
    await expect(page).toHaveURL(/\/placements\/drives/, { timeout: 30_000 });
    const demoRow = page.getByRole("link", { name: /DEMO_OPEN_2026/i }).first();
    let driveHref: string | null = null;
    if (await demoRow.isVisible().catch(() => false)) {
      driveHref = await demoRow.getAttribute("href");
    } else {
      const any = page.locator('a[href*="/placements/drives/"]').first();
      driveHref = await any.getAttribute("href");
    }
    expect(driveHref).toBeTruthy();
    await page.goto(driveHref!);
    await expect(page).toHaveURL(/\/placements\/drives\/[^/]+$/, { timeout: 30_000 });

    const interviewsTab = page.getByRole("link", { name: "Interviews" });
    await expect(interviewsTab).toBeVisible({ timeout: 30_000 });
    await interviewsTab.click();
    await expect(page).toHaveURL(/\/interviews/, { timeout: 30_000 });
    await expect(
      page.getByText(/Interview operations|Interview sessions|No interview sessions|selection stage/i).first(),
    ).toBeVisible({ timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("Coordinator can open the same Interviews workspace", async ({ page }) => {
    test.skip(!coordinator.email || !coordinator.password, "coordinator identity missing");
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
    await page.getByRole("link", { name: "Interviews" }).click();
    await expect(page).toHaveURL(/\/interviews/, { timeout: 30_000 });
    await expect(page.getByText(/Interview/i).first()).toBeVisible();
    await logoutToGateway(page);
  });

  test("Student My Selection Status has no private recommendation fields and no My Interviews nav", async ({
    page,
  }) => {
    await moduleLogin(page, {
      path: "/placements/login",
      email: student.email,
      password: student.password,
      role: "STUDENT",
    });
    await expect(page).toHaveURL(/\/placements\/(dashboard|my-drives)/, { timeout: 30_000 });
    await page.goto("/placements/my-selection-status");
    await expect(page.getByRole("heading", { name: /My Placement Journey/i })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("navigation", { name: /Student placement journey/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /My Interviews/i })).toHaveCount(0);
    const body = await page.locator("body").innerText();
    expect(body).not.toMatch(/RECOMMEND_PROGRESS|overall rating|technical rating|strengths|concerns/i);
    expect(body).not.toMatch(/panel-private|@example\.com/i);
    expect(body).not.toMatch(/Recommended for next round/i);
    await logoutToGateway(page);
  });

  test("No-placement faculty is denied Interviews route", async ({ page }) => {
    test.skip(!faculty.email || !faculty.password, "faculty identity missing");
    await moduleLogin(page, {
      path: "/academics/login",
      email: faculty.email,
      password: faculty.password,
      role: "FACULTY",
    });
    await page.goto("/placements/drives");
    // Should be redirected or denied — not land on interviews as operator
    await page.waitForTimeout(1500);
    const url = page.url();
    expect(url).not.toMatch(/\/placements\/drives\/.+\/interviews/);
    if (url.includes("/placements/")) {
      // Module access alone without placement role should still block ops pages
      const denied = await page.getByText(/do not have access|Unauthorized|denied|Ask an administrator/i).count();
      const login = url.includes("/login");
      expect(denied > 0 || login || url.includes("/dashboard")).toBeTruthy();
    }
  });
});
