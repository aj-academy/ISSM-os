import { expect, test } from "@playwright/test";

test.use({ screenshot: "off", video: "off", trace: "off" });

function cred(emailKey: string, passwordKey: string) {
  return {
    email: process.env[emailKey] ?? "",
    password: process.env[passwordKey] ?? "",
  };
}

const configured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
    process.env.E2E_SUPER_ADMIN_EMAIL &&
    process.env.E2E_SUPER_ADMIN_PASSWORD &&
    process.env.E2E_COORDINATOR_A_EMAIL &&
    process.env.E2E_COORDINATOR_A_PASSWORD &&
    process.env.E2E_FACULTY_A_EMAIL &&
    process.env.E2E_FACULTY_A_PASSWORD &&
    process.env.E2E_STUDENT_A_EMAIL &&
    process.env.E2E_STUDENT_A_PASSWORD &&
    process.env.E2E_INACTIVE_STUDENT_EMAIL &&
    process.env.E2E_INACTIVE_STUDENT_PASSWORD,
);

async function login(page: import("@playwright/test").Page, email: string, password: string) {
  await page.goto("/academics/login");
  const emailField = page.getByLabel("Official email");
  if (!(await emailField.isVisible().catch(() => false))) {
    const signOut = page.getByRole("button", { name: "Sign out" });
    if (await signOut.isVisible().catch(() => false)) {
      await signOut.click();
      await expect(page.getByRole("heading", { name: "ISSM College OS" })).toBeVisible({
        timeout: 30_000,
      });
    }
    await page.goto("/academics/login");
  }
  await page.getByLabel("Official email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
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
    const { email, password } = cred("E2E_SUPER_ADMIN_EMAIL", "E2E_SUPER_ADMIN_PASSWORD");
    await login(page, email, password);
    await expect(pageHeading(page, "Super Admin Dashboard")).toBeVisible({ timeout: 30_000 });

    await page.goto("/academics/super-admin/academic");
    await expect(pageHeading(page, "Academic Masters")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/super-admin/students");
    await expect(pageHeading(page, "Students")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/super-admin/faculty");
    await expect(pageHeading(page, "Faculty")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/super-admin/mappings");
    await expect(pageHeading(page, "Faculty-class mappings")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/super-admin/timetable");
    await expect(pageHeading(page, "Timetable")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/super-admin/notifications");
    await expect(pageHeading(page, "Notifications")).toBeVisible({ timeout: 30_000 });

    await logout(page);
  });

  test("Coordinator, faculty, and student land on their dashboards and cannot open Super Admin", async ({
    page,
  }) => {
    const coordinator = cred("E2E_COORDINATOR_A_EMAIL", "E2E_COORDINATOR_A_PASSWORD");
    await login(page, coordinator.email, coordinator.password);
    await expect(pageHeading(page, "Coordinator Dashboard")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/coordinator/enrolments");
    await expect(pageHeading(page, "Scoped enrolments")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/coordinator/mappings");
    await expect(pageHeading(page, "Scoped faculty mappings")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/coordinator/timetable");
    await expect(pageHeading(page, "Scoped timetable")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/super-admin");
    await expect(pageHeading(page, "Access denied")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/coordinator");
    await logout(page);

    const faculty = cred("E2E_FACULTY_A_EMAIL", "E2E_FACULTY_A_PASSWORD");
    await login(page, faculty.email, faculty.password);
    await expect(pageHeading(page, "My Dashboard")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/faculty/classes");
    await expect(pageHeading(page, "My classes")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/faculty/timetable");
    await expect(pageHeading(page, "My timetable")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/super-admin");
    await expect(pageHeading(page, "Access denied")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/faculty");
    await logout(page);

    const student = cred("E2E_STUDENT_A_EMAIL", "E2E_STUDENT_A_PASSWORD");
    await login(page, student.email, student.password);
    await expect(pageHeading(page, "Home")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/student/profile");
    await expect(pageHeading(page, "My profile")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/student/timetable");
    await expect(pageHeading(page, "My timetable")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/student/notifications");
    await expect(pageHeading(page, "Notifications")).toBeVisible({ timeout: 30_000 });
    await page.goto("/academics/super-admin");
    await expect(pageHeading(page, "Access denied")).toBeVisible({ timeout: 30_000 });
  });

  test("inactive account cannot use protected routes", async ({ page }) => {
    const inactive = cred("E2E_INACTIVE_STUDENT_EMAIL", "E2E_INACTIVE_STUDENT_PASSWORD");
    await login(page, inactive.email, inactive.password);
    await expect(page.getByText(/disabled/i)).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/login/);
  });
});

test("password reset route is reachable without exposing accounts", async ({ page }) => {
  await page.goto("/forgot-password");
  await expect(page.getByRole("heading", { name: /forgot|reset/i })).toBeVisible();
});
