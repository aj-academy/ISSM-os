import { expect, test } from "@playwright/test";
import { envCred as cred, firstEnv, moduleLogin, type ModuleLoginRole } from "../helpers/e2e-login";

test.use({ screenshot: "off", video: "off", trace: "off" });

const SUPER_ADMIN = {
  email: ["SECURITY_E2E_GSA_EMAIL", "DEV_GSA_EMAIL", "E2E_SUPER_ADMIN_EMAIL", "E2E_GLOBAL_SUPER_ADMIN_EMAIL"],
  password: [
    "SECURITY_E2E_GSA_PASSWORD",
    "DEV_GSA_PASSWORD",
    "E2E_SUPER_ADMIN_PASSWORD",
    "E2E_GLOBAL_SUPER_ADMIN_PASSWORD",
  ],
};
const COORDINATOR_A = {
  email: ["SECURITY_E2E_COORDINATOR_A_EMAIL", "E2E_COORDINATOR_A_EMAIL"],
  password: ["SECURITY_E2E_COORDINATOR_A_PASSWORD", "E2E_COORDINATOR_A_PASSWORD"],
};
const FACULTY_A = {
  email: ["SECURITY_E2E_FACULTY_A_EMAIL", "E2E_FACULTY_A_EMAIL"],
  password: ["SECURITY_E2E_FACULTY_A_PASSWORD", "E2E_FACULTY_A_PASSWORD"],
};
const STUDENT_A = {
  email: ["SECURITY_E2E_STUDENT_A_EMAIL", "E2E_STUDENT_A_EMAIL"],
  password: ["SECURITY_E2E_STUDENT_A_PASSWORD", "E2E_STUDENT_A_PASSWORD"],
};
const INACTIVE_STUDENT = {
  email: ["SECURITY_E2E_INACTIVE_STUDENT_EMAIL", "E2E_INACTIVE_STUDENT_EMAIL"],
  password: ["SECURITY_E2E_INACTIVE_STUDENT_PASSWORD", "E2E_INACTIVE_STUDENT_PASSWORD"],
};

const configured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
    firstEnv(...SUPER_ADMIN.email) &&
    firstEnv(...SUPER_ADMIN.password) &&
    firstEnv(...COORDINATOR_A.email) &&
    firstEnv(...COORDINATOR_A.password) &&
    firstEnv(...FACULTY_A.email) &&
    firstEnv(...FACULTY_A.password) &&
    firstEnv(...STUDENT_A.email) &&
    firstEnv(...STUDENT_A.password) &&
    firstEnv(...INACTIVE_STUDENT.email) &&
    firstEnv(...INACTIVE_STUDENT.password),
);

async function login(
  page: import("@playwright/test").Page,
  email: string,
  password: string,
  role: ModuleLoginRole,
) {
  await moduleLogin(page, { path: "/academics/login", email, password, role });
}

async function logout(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "ISSM College OS" })).toBeVisible({
    timeout: 30_000,
  });
}

function pageHeading(page: import("@playwright/test").Page, name: string) {
  return page.getByRole("heading", { name, level: 1 });
}

test.describe("authenticated development dashboards", () => {
  test.skip(!configured, "development identities are not configured");
  test.setTimeout(240_000);

  test("Super Admin can open academic, people, mapping, timetable, and notification pages", async ({
    page,
  }) => {
    const { email, password } = cred(SUPER_ADMIN.email, SUPER_ADMIN.password);
    await login(page, email, password, "MODULE_ADMIN");
    await expect(pageHeading(page, "Admin Dashboard")).toBeVisible({ timeout: 30_000 });

    await page.goto("/academics/admin/academic");
    await expect(pageHeading(page, "Academic Masters")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/admin/students");
    await expect(pageHeading(page, "Students")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/admin/faculty");
    await expect(pageHeading(page, "Faculty")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/admin/mappings");
    await expect(pageHeading(page, "Faculty-class mappings")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/admin/timetable");
    await expect(pageHeading(page, "Timetable")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/admin/notifications");
    await expect(pageHeading(page, "Notifications")).toBeVisible({ timeout: 30_000 });

    await logout(page);
  });

  test("Coordinator, faculty, and student land on their dashboards and cannot open Super Admin", async ({
    page,
  }) => {
    const coordinator = cred(COORDINATOR_A.email, COORDINATOR_A.password);
    await login(page, coordinator.email, coordinator.password, "FACULTY_COORDINATOR");
    await expect(pageHeading(page, "Coordinator Dashboard")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/coordinator/enrolments");
    await expect(pageHeading(page, "Scoped enrolments")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/coordinator/mappings");
    await expect(pageHeading(page, "Scoped faculty mappings")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/coordinator/timetable");
    await expect(pageHeading(page, "Scoped timetable")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/admin");
    await expect(pageHeading(page, "Access denied")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/coordinator");
    await logout(page);

    const faculty = cred(FACULTY_A.email, FACULTY_A.password);
    await login(page, faculty.email, faculty.password, "FACULTY");
    await expect(pageHeading(page, "My Dashboard")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/faculty/classes");
    await expect(pageHeading(page, "My classes")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/faculty/timetable");
    await expect(pageHeading(page, "My timetable")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/admin");
    await expect(pageHeading(page, "Access denied")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/faculty");
    await logout(page);

    const student = cred(STUDENT_A.email, STUDENT_A.password);
    await login(page, student.email, student.password, "STUDENT");
    await expect(pageHeading(page, "Home")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/student/profile");
    await expect(pageHeading(page, "My profile")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/student/timetable");
    await expect(pageHeading(page, "My timetable")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/student/notifications");
    await expect(pageHeading(page, "Notifications")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/admin");
    await expect(pageHeading(page, "Access denied")).toBeVisible({ timeout: 30_000 });
  });

  test("inactive account cannot use protected routes", async ({ page }) => {
    const inactive = cred(INACTIVE_STUDENT.email, INACTIVE_STUDENT.password);
    await login(page, inactive.email, inactive.password, "STUDENT");
    await expect(page.getByText(/disabled/i)).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/login/);
  });
});

test("password reset route is reachable without exposing accounts", async ({ page }) => {
  await page.goto("/forgot-password");
  await expect(page.getByRole("heading", { name: /forgot|reset/i })).toBeVisible();
});
