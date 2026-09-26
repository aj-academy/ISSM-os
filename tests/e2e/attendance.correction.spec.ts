import { expect, test } from "@playwright/test";
import { envCred, moduleLogin } from "../helpers/e2e-login";

test.describe("Attendance correction UI routes", () => {
  test.setTimeout(180_000);

  const faculty = envCred(
    ["DEV_ACADEMICS_FACULTY_EMAIL", "SECURITY_E2E_FACULTY_A_EMAIL", "E2E_FACULTY_A_EMAIL"],
    ["DEV_ACADEMICS_FACULTY_PASSWORD", "SECURITY_E2E_FACULTY_A_PASSWORD", "E2E_FACULTY_A_PASSWORD"],
  );
  const coordinator = envCred(
    [
      "DEV_ACADEMICS_COORDINATOR_EMAIL",
      "SECURITY_E2E_COORDINATOR_A_EMAIL",
      "E2E_COORDINATOR_A_EMAIL",
    ],
    [
      "DEV_ACADEMICS_COORDINATOR_PASSWORD",
      "SECURITY_E2E_COORDINATOR_A_PASSWORD",
      "E2E_COORDINATOR_A_PASSWORD",
    ],
  );

  test("ATT-CORR browser: Coordinator sees Attendance corrections page", async ({ page }) => {
    test.skip(!coordinator.email || !coordinator.password, "Coordinator identity not configured");
    await moduleLogin(page, {
      path: "/academics/login",
      email: coordinator.email,
      password: coordinator.password,
      role: "FACULTY_COORDINATOR",
    });
    await expect(page).toHaveURL(/\/academics\/coordinator/, { timeout: 60_000 });

    await page.goto("/academics/coordinator/attendance");
    await expect(page.locator(".issm-shell-academics")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("heading", { name: /^Attendance$/i }).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("tab", { name: "Overview" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Corrections" })).toBeVisible();
    await expect(page.getByRole("link", { name: /^Attendance$/i }).first()).toBeVisible();
  });

  test("ATT-CORR browser: Faculty attendance page still loads", async ({ page }) => {
    test.skip(!faculty.email || !faculty.password, "Faculty identity not configured");
    await moduleLogin(page, {
      path: "/academics/login",
      email: faculty.email,
      password: faculty.password,
      role: "FACULTY",
    });
    await expect(page).toHaveURL(/\/academics\/faculty/, { timeout: 60_000 });

    await page.goto("/academics/faculty/attendance");
    await expect(page.locator(".issm-shell-academics")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("heading", { name: /My Attendance/i }).first()).toBeVisible({
      timeout: 30_000,
    });
  });
});
