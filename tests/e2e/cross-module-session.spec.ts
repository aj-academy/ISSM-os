import { expect, test, type Page } from "@playwright/test";
import {
  envCred,
  globalSuperAdminLogin,
  logoutToGateway,
  moduleLogin,
} from "../helpers/e2e-login";

async function assertSessionSurvivesRefresh(page: Page, urlPattern: RegExp) {
  await expect(page).toHaveURL(urlPattern, { timeout: 30_000 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(urlPattern, { timeout: 30_000 });
  await expect(page).not.toHaveURL(/\/login/);
}

test.describe("Cross-module session after shared cookie fix", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(180_000);

  const gsa = envCred(
    ["DEV_GSA_EMAIL", "SECURITY_E2E_GSA_EMAIL"],
    ["DEV_GSA_PASSWORD", "SECURITY_E2E_GSA_PASSWORD"],
  );
  const academicsAdmin = envCred(["DEV_ACADEMICS_ADMIN_EMAIL"], ["DEV_ACADEMICS_ADMIN_PASSWORD"]);
  const academicsCoordinator = envCred(
    ["DEV_ACADEMICS_COORDINATOR_EMAIL", "SECURITY_E2E_COORDINATOR_A_EMAIL"],
    ["DEV_ACADEMICS_COORDINATOR_PASSWORD", "SECURITY_E2E_COORDINATOR_A_PASSWORD"],
  );
  const academicsFaculty = envCred(
    ["DEV_ACADEMICS_FACULTY_EMAIL", "SECURITY_E2E_FACULTY_A_EMAIL"],
    ["DEV_ACADEMICS_FACULTY_PASSWORD", "SECURITY_E2E_FACULTY_A_PASSWORD"],
  );
  const academicsStudent = envCred(
    ["DEV_ACADEMICS_STUDENT_EMAIL", "SECURITY_E2E_STUDENT_A_EMAIL"],
    ["DEV_ACADEMICS_STUDENT_PASSWORD", "SECURITY_E2E_STUDENT_A_PASSWORD"],
  );
  const admissionsAdmin = envCred(["DEV_ADMISSIONS_ADMIN_EMAIL"], ["DEV_ADMISSIONS_ADMIN_PASSWORD"]);
  const admissionsOfficer = envCred(
    ["DEV_ADMISSIONS_OFFICER_EMAIL"],
    ["DEV_ADMISSIONS_OFFICER_PASSWORD"],
  );
  const placementsHead = envCred(
    ["DEV_PLACEMENTS_HEAD_EMAIL", "DEV_PLACEMENTS_ADMIN_EMAIL"],
    ["DEV_PLACEMENTS_HEAD_PASSWORD", "DEV_PLACEMENTS_ADMIN_PASSWORD"],
  );
  const placementsCoordinator = envCred(
    ["DEV_PLACEMENTS_COORDINATOR_EMAIL"],
    ["DEV_PLACEMENTS_COORDINATOR_PASSWORD"],
  );
  const placementsStudent = envCred(
    ["DEV_PLACEMENTS_STUDENT_EMAIL", "SECURITY_E2E_STUDENT_A_EMAIL"],
    ["DEV_PLACEMENTS_STUDENT_PASSWORD", "SECURITY_E2E_STUDENT_A_PASSWORD"],
  );

  test("XMOD-SESSION-01 Global Super Admin login / refresh / nav / sign out", async ({ page }) => {
    test.skip(!gsa.email || !gsa.password, "GSA credentials not configured");
    await globalSuperAdminLogin(page, gsa.email, gsa.password);
    await assertSessionSurvivesRefresh(page, /\/super-admin\/dashboard/);
    await page.goto("/super-admin/users");
    await expect(page).toHaveURL(/\/super-admin\/users/, { timeout: 30_000 });
    await expect(page).not.toHaveURL(/\/login/);
    await logoutToGateway(page);
    await page.goto("/super-admin/dashboard");
    await expect(page).toHaveURL(/\/super-admin\/login/, { timeout: 30_000 });
  });

  test("XMOD-SESSION-02 Academics Admin session", async ({ page }) => {
    test.skip(!academicsAdmin.email || !academicsAdmin.password, "academics admin missing");
    await moduleLogin(page, {
      path: "/academics/login",
      email: academicsAdmin.email,
      password: academicsAdmin.password,
      role: "MODULE_ADMIN",
    });
    await assertSessionSurvivesRefresh(page, /\/academics\/admin\/?$/);
    await page.goto("/academics/admin/academic");
    await expect(page).toHaveURL(/\/academics\/admin\/academic/, { timeout: 30_000 });
    await expect(page).not.toHaveURL(/\/academics\/login/);
    await logoutToGateway(page);
  });

  test("XMOD-SESSION-03 Academics Coordinator session", async ({ page }) => {
    test.skip(
      !academicsCoordinator.email || !academicsCoordinator.password,
      "academics coordinator missing",
    );
    await moduleLogin(page, {
      path: "/academics/login",
      email: academicsCoordinator.email,
      password: academicsCoordinator.password,
      role: "FACULTY_COORDINATOR",
    });
    await assertSessionSurvivesRefresh(page, /\/academics\/coordinator/);
    await page.goto("/academics/coordinator");
    await expect(page).toHaveURL(/\/academics\/coordinator/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("XMOD-SESSION-04 Academics Faculty session", async ({ page }) => {
    test.skip(!academicsFaculty.email || !academicsFaculty.password, "academics faculty missing");
    await moduleLogin(page, {
      path: "/academics/login",
      email: academicsFaculty.email,
      password: academicsFaculty.password,
      role: "FACULTY",
    });
    await assertSessionSurvivesRefresh(page, /\/academics\/faculty/);
    await page.goto("/academics/faculty");
    await expect(page).toHaveURL(/\/academics\/faculty/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("XMOD-SESSION-05 Academics Student session", async ({ page }) => {
    test.skip(!academicsStudent.email || !academicsStudent.password, "academics student missing");
    await moduleLogin(page, {
      path: "/academics/login",
      email: academicsStudent.email,
      password: academicsStudent.password,
      role: "STUDENT",
    });
    await assertSessionSurvivesRefresh(page, /\/academics\/student/);
    await page.goto("/academics/student");
    await expect(page).toHaveURL(/\/academics\/student/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("XMOD-SESSION-06 Admissions Admin session", async ({ page }) => {
    test.skip(!admissionsAdmin.email || !admissionsAdmin.password, "admissions admin missing");
    await moduleLogin(page, {
      path: "/admissions/login",
      email: admissionsAdmin.email,
      password: admissionsAdmin.password,
      role: "MODULE_ADMIN",
    });
    await assertSessionSurvivesRefresh(page, /\/admissions\/admin/);
    await page.goto("/admissions/admin");
    await expect(page).toHaveURL(/\/admissions\/admin/, { timeout: 30_000 });
    await expect(page).not.toHaveURL(/\/admissions\/login/);
    await logoutToGateway(page);
  });

  test("XMOD-SESSION-07 Admissions Officer session", async ({ page }) => {
    test.skip(!admissionsOfficer.email || !admissionsOfficer.password, "admissions officer missing");
    await moduleLogin(page, {
      path: "/admissions/login",
      email: admissionsOfficer.email,
      password: admissionsOfficer.password,
      role: "ADMISSIONS_ADMIN",
    });
    await assertSessionSurvivesRefresh(page, /\/admissions\/dashboard/);
    await page.goto("/admissions/dashboard");
    await expect(page).toHaveURL(/\/admissions\/dashboard/, { timeout: 30_000 });
    await expect(page).not.toHaveURL(/\/admissions\/login/);
    // Officer must not land on Admissions Admin workspace via isolation.
    await page.goto("/admissions/admin");
    await expect(page).not.toHaveURL(/\/admissions\/admin\/?$/);
    await logoutToGateway(page);
  });

  test("XMOD-SESSION-08 Placement Head session", async ({ page }) => {
    test.skip(!placementsHead.email || !placementsHead.password, "placement head missing");
    await moduleLogin(page, {
      path: "/placements/login",
      email: placementsHead.email,
      password: placementsHead.password,
      role: "MODULE_ADMIN",
    });
    await assertSessionSurvivesRefresh(page, /\/placements\/admin/);
    await page.goto("/placements/admin");
    await expect(page).toHaveURL(/\/placements\/admin/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("XMOD-SESSION-09 Placement Coordinator session + cannot publish/admin", async ({ page }) => {
    test.skip(
      !placementsCoordinator.email || !placementsCoordinator.password,
      "placement coordinator missing",
    );
    await moduleLogin(page, {
      path: "/placements/login",
      email: placementsCoordinator.email,
      password: placementsCoordinator.password,
      role: "PLACEMENT_COORDINATOR",
    });
    await assertSessionSurvivesRefresh(page, /\/placements\/coordinator/);
    await page.goto("/placements/admin");
    await expect(page.getByRole("heading", { name: /Access denied|unauthorized/i })).toBeVisible({
      timeout: 30_000,
    });
    await logoutToGateway(page);
  });

  test("XMOD-SESSION-10 Placement Student session + cannot access operator pages", async ({
    page,
  }) => {
    test.skip(!placementsStudent.email || !placementsStudent.password, "placement student missing");
    await moduleLogin(page, {
      path: "/placements/login",
      email: placementsStudent.email,
      password: placementsStudent.password,
      role: "STUDENT",
    });
    await expect(page).toHaveURL(/\/placements\/my-drives/, { timeout: 30_000 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/placements\/my-drives/, { timeout: 30_000 });
    await expect(page).not.toHaveURL(/\/placements\/login/);

    // Stay on the student workspace; avoid a redundant full navigation that can race
    // with cookie refresh on some local runs.
    await page.goto("/placements/admin", { waitUntil: "domcontentloaded" });
    await expect(page).not.toHaveURL(/\/placements\/admin\/?$/);
    await expect(page.getByRole("heading", { name: /Access denied|unauthorized|Sign in/i })).toBeVisible({
      timeout: 30_000,
    });
    await logoutToGateway(page);
  });

  test("XMOD-SESSION-11 auth callback without code redirects safely", async ({ page }) => {
    const response = await page.goto("/auth/callback?next=/academics/login", {
      waitUntil: "domcontentloaded",
    });
    expect(response?.status() ?? 0).toBeLessThan(500);
    await expect(page).toHaveURL(/\/academics\/login/, { timeout: 30_000 });
  });

  test("XMOD-SESSION-12 forgot-password recovery page remains reachable", async ({ page }) => {
    await page.goto("/forgot-password?module=ACADEMICS");
    await expect(page.getByRole("heading", { name: /forgot|reset/i })).toBeVisible();
    await expect(page.getByLabel("Official email")).toBeVisible();
  });
});
