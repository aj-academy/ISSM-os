import { expect, test } from "@playwright/test";
import { envCred, moduleLogin, logoutToGateway } from "../helpers/e2e-login";

test.describe("Attendance policy role pages (Phase 9D)", () => {
  test.setTimeout(240_000);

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
  const student = envCred(
    ["DEV_ACADEMICS_STUDENT_EMAIL", "SECURITY_E2E_STUDENT_A_EMAIL", "E2E_STUDENT_A_EMAIL"],
    ["DEV_ACADEMICS_STUDENT_PASSWORD", "SECURITY_E2E_STUDENT_A_PASSWORD", "E2E_STUDENT_A_PASSWORD"],
  );
  const admin = envCred(
    ["DEV_ACADEMICS_ADMIN_EMAIL", "SECURITY_E2E_MODULE_ADMIN_EMAIL", "E2E_MODULE_ADMIN_EMAIL"],
    [
      "DEV_ACADEMICS_ADMIN_PASSWORD",
      "SECURITY_E2E_MODULE_ADMIN_PASSWORD",
      "E2E_MODULE_ADMIN_PASSWORD",
    ],
  );

  test("ATT-POL roles: Faculty My Attendance", async ({ page }) => {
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
    await expect(page.getByRole("tab", { name: "Period-wise" })).toBeVisible();
  });

  test("ATT-POL roles: Coordinator Attendance overview", async ({ page }) => {
    test.skip(!coordinator.email || !coordinator.password, "Coordinator identity not configured");
    await logoutToGateway(page);
    await moduleLogin(page, {
      path: "/academics/login",
      email: coordinator.email,
      password: coordinator.password,
      role: "FACULTY_COORDINATOR",
    });
    await expect(page).toHaveURL(/\/academics\/coordinator/, { timeout: 60_000 });
    await page.goto("/academics/coordinator/attendance");
    await expect(page.getByRole("heading", { name: /^Attendance$/i }).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("tab", { name: "Overview" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("tab", { name: "Corrections" })).toBeVisible();
  });

  test("ATT-POL roles: Student My Attendance", async ({ page }) => {
    test.skip(!student.email || !student.password, "Student identity not configured");
    await logoutToGateway(page);
    await moduleLogin(page, {
      path: "/academics/login",
      email: student.email,
      password: student.password,
      role: "STUDENT",
    });
    await expect(page).toHaveURL(/\/academics\/student/, { timeout: 60_000 });
    await page.goto("/academics/student/attendance");
    await expect(page.getByRole("heading", { name: /My Attendance/i }).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("link", { name: /My Attendance/i }).first()).toBeVisible();
  });

  test("ATT-POL roles: Admin Attendance oversight", async ({ page }) => {
    test.skip(!admin.email || !admin.password, "Admin identity not configured");
    await logoutToGateway(page);
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email,
      password: admin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\/admin/, { timeout: 60_000 });
    await page.goto("/academics/admin/attendance");
    await expect(page.getByRole("heading", { name: /^Attendance$/i }).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("link", { name: /^Attendance$/i }).first()).toBeVisible();
  });
});
