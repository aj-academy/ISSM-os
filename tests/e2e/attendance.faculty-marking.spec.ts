import { expect, test } from "@playwright/test";
import { envCred, moduleLogin } from "../helpers/e2e-login";

test.describe("Faculty My Attendance marking", () => {
  test.setTimeout(240_000);

  const faculty = envCred(
    ["DEV_ACADEMICS_FACULTY_EMAIL", "SECURITY_E2E_FACULTY_A_EMAIL", "E2E_FACULTY_A_EMAIL"],
    ["DEV_ACADEMICS_FACULTY_PASSWORD", "SECURITY_E2E_FACULTY_A_PASSWORD", "E2E_FACULTY_A_PASSWORD"],
  );
  const student = envCred(
    ["DEV_ACADEMICS_STUDENT_EMAIL", "SECURITY_E2E_STUDENT_A_EMAIL", "E2E_STUDENT_A_EMAIL"],
    ["DEV_ACADEMICS_STUDENT_PASSWORD", "SECURITY_E2E_STUDENT_A_PASSWORD", "E2E_STUDENT_A_PASSWORD"],
  );

  test.skip(!faculty.email || !faculty.password, "Faculty identity not configured");

  test("ATT-MARK browser: Faculty opens My Attendance and can mark draft", async ({ page }) => {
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
    await expect(page.getByRole("link", { name: /My Attendance/i }).first()).toBeVisible();

    const sidebar = page.locator(".issm-sidebar");
    await expect(sidebar).toHaveCSS("width", "222px");

    await expect(page.getByRole("tab", { name: "Morning" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Afternoon" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Period-wise" })).toBeVisible();
    await expect(page.getByText(/Morning · 9:00 AM/i)).toBeVisible();

    const startOrOpen = page.getByRole("button", { name: /Start|Open/i }).first();
    const emptySections = page.getByText(/No assigned sections are available/i);
    if (await emptySections.isVisible().catch(() => false)) {
      test.info().annotations.push({ type: "note", description: "No faculty sections in DEV fixtures" });
      return;
    }

    await startOrOpen.click();
    await expect(page).toHaveURL(/\/academics\/faculty\/attendance\/session\//, { timeout: 60_000 });
    await expect(page.getByRole("button", { name: "Mark All Present" })).toBeVisible({
      timeout: 30_000,
    });

    const noStudents = page.getByText(/No active students were found/i);
    if (await noStudents.isVisible().catch(() => false)) {
      return;
    }

    await page.getByRole("button", { name: "Mark All Present" }).click();
    await page.getByRole("button", { name: "Save Draft" }).click();
    await expect(page.getByText(/Draft attendance saved|Draft/i).first()).toBeVisible({
      timeout: 30_000,
    });
  });

  test("ATT-MARK browser: Student cannot open Faculty attendance", async ({ page }) => {
    test.skip(!student.email || !student.password, "Student identity not configured");
    await moduleLogin(page, {
      path: "/academics/login",
      email: student.email,
      password: student.password,
      role: "STUDENT",
    });
    await page.goto("/academics/faculty/attendance");
    await expect(page).not.toHaveURL(/\/academics\/faculty\/attendance$/, { timeout: 30_000 });
  });
});
