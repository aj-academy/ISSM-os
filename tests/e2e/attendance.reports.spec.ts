import { expect, test } from "@playwright/test";
import { envCred, moduleLogin } from "../helpers/e2e-login";

/**
 * Phase 9E report/workspace smoke. Uses the same login wait pattern as
 * attendance.policy-roles / attendance.faculty-marking (await post-login URL).
 * Parallel workers start unauthenticated — do not logoutToGateway first.
 */
test.describe("Attendance reports Phase 9E", () => {
  test.setTimeout(240_000);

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
  const admin = envCred(
    ["DEV_ACADEMICS_ADMIN_EMAIL", "SECURITY_E2E_MODULE_ADMIN_EMAIL", "E2E_MODULE_ADMIN_EMAIL"],
    [
      "DEV_ACADEMICS_ADMIN_PASSWORD",
      "SECURITY_E2E_MODULE_ADMIN_PASSWORD",
      "E2E_MODULE_ADMIN_PASSWORD",
    ],
  );
  const student = envCred(
    ["DEV_ACADEMICS_STUDENT_EMAIL", "SECURITY_E2E_STUDENT_A_EMAIL", "E2E_STUDENT_A_EMAIL"],
    ["DEV_ACADEMICS_STUDENT_PASSWORD", "SECURITY_E2E_STUDENT_A_PASSWORD", "E2E_STUDENT_A_PASSWORD"],
  );
  const faculty = envCred(
    ["DEV_ACADEMICS_FACULTY_EMAIL", "SECURITY_E2E_FACULTY_A_EMAIL", "E2E_FACULTY_A_EMAIL"],
    ["DEV_ACADEMICS_FACULTY_PASSWORD", "SECURITY_E2E_FACULTY_A_PASSWORD", "E2E_FACULTY_A_PASSWORD"],
  );

  test("ATT-REPORT browser: Admin shortage + export controls", async ({ page }) => {
    test.skip(!admin.email || !admin.password, "Admin identity not configured");
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email,
      password: admin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\/admin/, { timeout: 60_000 });
    await page.goto("/academics/admin/attendance?tab=shortage");
    await expect(page.locator(".issm-shell-academics")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("heading", { name: /^Attendance$/i }).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("tab", { name: "Shortage" })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Export CSV" }).or(page.getByRole("button", { name: "Export CSV" })),
    ).toBeVisible();
  });

  test("ATT-REPORT browser: Coordinator pending + shortage tabs", async ({ page }) => {
    test.skip(!coordinator.email || !coordinator.password, "Coordinator identity not configured");
    await moduleLogin(page, {
      path: "/academics/login",
      email: coordinator.email,
      password: coordinator.password,
      role: "FACULTY_COORDINATOR",
    });
    await expect(page).toHaveURL(/\/academics\/coordinator/, { timeout: 60_000 });
    await page.goto("/academics/coordinator/attendance?tab=pending");
    await expect(page.locator(".issm-shell-academics")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("heading", { name: /^Attendance$/i }).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("tab", { name: "Pending" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("tab", { name: "Shortage" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Corrections" })).toBeVisible();
  });

  test("ATT-REPORT browser: Faculty own summary", async ({ page }) => {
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
    await expect(page.getByText(/My classes attendance/i).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/Assigned classes:/i).first()).toBeVisible();
  });

  test("ATT-REPORT browser: Student academic vs daily presence", async ({ page }) => {
    test.skip(!student.email || !student.password, "Student identity not configured");
    await moduleLogin(page, {
      path: "/academics/login",
      email: student.email,
      password: student.password,
      role: "STUDENT",
    });
    await expect(page).toHaveURL(/\/academics\/student/, { timeout: 60_000 });
    await page.goto("/academics/student/attendance");
    await expect(page.locator(".issm-shell-academics")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("heading", { name: /My Attendance/i }).first()).toBeVisible({
      timeout: 30_000,
    });
    // Academic vs daily remain separate sections even when DEV student has no profile row yet.
    await expect(page.getByRole("heading", { name: "Subject-wise" })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Daily presence \(Morning \/ Afternoon\)/i }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
    const academicBlock = page.getByText(/Academic attendance/i);
    const profileMissing = page.getByText(/Student profile was not found|attendance could not be loaded/i);
    await expect(academicBlock.or(profileMissing).first()).toBeVisible({ timeout: 15_000 });
  });
});
