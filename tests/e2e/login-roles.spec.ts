import { expect, test } from "@playwright/test";
import {
  envCred,
  globalSuperAdminLogin,
  logoutToGateway,
  moduleLogin,
  smartLogin,
} from "../helpers/e2e-login";

test.describe("SMART LOGIN UI", () => {
  test("SMART-01 unified and module logins have email/password only (no role dropdown)", async ({
    page,
  }) => {
    for (const path of ["/login", "/academics/login", "/admissions/login", "/placements/login"]) {
      await page.goto(path);
      await expect(page.getByLabel("Official email")).toBeVisible();
      await expect(page.getByLabel("Password")).toBeVisible();
      await expect(page.getByLabel("Sign in as")).toHaveCount(0);
      await expect(page.getByRole("button", { name: /Show|Hide/i })).toBeVisible();
    }
  });

  test("SMART-02 / LOGIN-ROLE-04 global login has no role dropdown and is not on gateway", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: /Global Super Admin/i })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /super-admin/i })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^Sign in$/i })).toBeVisible();

    await page.goto("/super-admin/login");
    await expect(page.getByLabel("Official email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();
    await expect(page.getByLabel("Sign in as")).toHaveCount(0);
  });
});

test.describe("SMART LOGIN live authorization", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(120_000);

  // Prefer DEV_* UI identities (known QA Auth winners) over SECURITY_E2E_* packs.
  const student = envCred(
    ["DEV_ACADEMICS_STUDENT_EMAIL", "SECURITY_E2E_STUDENT_A_EMAIL", "E2E_STUDENT_A_EMAIL"],
    ["DEV_ACADEMICS_STUDENT_PASSWORD", "SECURITY_E2E_STUDENT_A_PASSWORD", "E2E_STUDENT_A_PASSWORD"],
  );
  const faculty = envCred(
    ["DEV_ACADEMICS_FACULTY_EMAIL", "SECURITY_E2E_FACULTY_A_EMAIL", "E2E_FACULTY_A_EMAIL"],
    ["DEV_ACADEMICS_FACULTY_PASSWORD", "SECURITY_E2E_FACULTY_A_PASSWORD", "E2E_FACULTY_A_PASSWORD"],
  );
  const coordinator = envCred(
    ["DEV_ACADEMICS_COORDINATOR_EMAIL", "SECURITY_E2E_COORDINATOR_A_EMAIL", "E2E_COORDINATOR_A_EMAIL"],
    [
      "DEV_ACADEMICS_COORDINATOR_PASSWORD",
      "SECURITY_E2E_COORDINATOR_A_PASSWORD",
      "E2E_COORDINATOR_A_PASSWORD",
    ],
  );
  const inactive = envCred(
    ["SECURITY_E2E_INACTIVE_STUDENT_EMAIL", "E2E_INACTIVE_STUDENT_EMAIL"],
    ["SECURITY_E2E_INACTIVE_STUDENT_PASSWORD", "E2E_INACTIVE_STUDENT_PASSWORD"],
  );
  const academicsAdmin = envCred(
    ["DEV_ACADEMICS_ADMIN_EMAIL"],
    ["DEV_ACADEMICS_ADMIN_PASSWORD"],
  );
  const admissionsAdmin = envCred(
    ["DEV_ADMISSIONS_ADMIN_EMAIL"],
    ["DEV_ADMISSIONS_ADMIN_PASSWORD"],
  );
  const admissionsOfficer = envCred(
    ["DEV_ADMISSIONS_OFFICER_EMAIL"],
    ["DEV_ADMISSIONS_OFFICER_PASSWORD"],
  );
  const placementsAdmin = envCred(
    ["DEV_PLACEMENTS_HEAD_EMAIL", "DEV_PLACEMENTS_ADMIN_EMAIL"],
    ["DEV_PLACEMENTS_HEAD_PASSWORD", "DEV_PLACEMENTS_ADMIN_PASSWORD"],
  );
  const gsa = envCred(
    ["DEV_GSA_EMAIL", "SECURITY_E2E_GSA_EMAIL"],
    ["DEV_GSA_PASSWORD", "SECURITY_E2E_GSA_PASSWORD"],
  );

  const hasCred = (c: { email: string; password: string }) => Boolean(c.email && c.password);

  test("SMART-03 student auto-lands on student workspace (no elevation)", async ({ page }) => {
    test.skip(!hasCred(student), "Student identity not configured");
    await smartLogin(page, { email: student.email, password: student.password });
    await expect(page).toHaveURL(/\/academics\/student/, { timeout: 30_000 });
    await page.goto("/academics/admin");
    await expect(page).not.toHaveURL(/\/academics\/admin(?:\/|$)/);
    await logoutToGateway(page);
  });

  test("SMART-04 faculty auto-lands on faculty workspace", async ({ page }) => {
    test.skip(!hasCred(faculty), "Faculty identity not configured");
    await smartLogin(page, { email: faculty.email, password: faculty.password });
    await expect(page).toHaveURL(/\/academics\/faculty/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("SMART-05 coordinator auto-lands on coordinator workspace", async ({ page }) => {
    test.skip(!hasCred(coordinator), "Coordinator identity not configured");
    await smartLogin(page, { email: coordinator.email, password: coordinator.password });
    await expect(page).toHaveURL(/\/academics\/coordinator/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("SMART-06 Academic Admin auto-lands on admin workspace", async ({ page }) => {
    test.skip(!hasCred(academicsAdmin), "Academics Admin identity not configured");
    await smartLogin(page, {
      email: academicsAdmin.email,
      password: academicsAdmin.password,
    });
    await expect(page).toHaveURL(/\/academics\/admin/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("SMART-07 Admissions Admin auto-lands on admissions admin", async ({ page }) => {
    test.skip(!hasCred(admissionsAdmin), "Admissions Admin identity not configured");
    await smartLogin(page, {
      email: admissionsAdmin.email,
      password: admissionsAdmin.password,
    });
    await expect(page).toHaveURL(/\/admissions\/admin/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("SMART-07b Admissions Officer auto-lands on admissions workspace", async ({ page }) => {
    test.skip(!hasCred(admissionsOfficer), "Admissions Officer identity not configured");
    await smartLogin(page, {
      email: admissionsOfficer.email,
      password: admissionsOfficer.password,
    });
    await expect(page).toHaveURL(/\/admissions\//, { timeout: 30_000 });
    await expect(page).not.toHaveURL(/\/login/);
    await logoutToGateway(page);
  });

  test("SMART-08 Placement Head auto-lands on placements workspace", async ({ page }) => {
    test.skip(!hasCred(placementsAdmin), "Placements identity not configured");
    await smartLogin(page, {
      email: placementsAdmin.email,
      password: placementsAdmin.password,
    });
    await expect(page).toHaveURL(/\/placements\/(dashboard|admin)/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("SMART-09 cross-module login page denies unauthorized module", async ({ page }) => {
    test.skip(!hasCred(academicsAdmin), "Academics Admin identity not configured");
    await moduleLogin(page, {
      path: "/admissions/login",
      email: academicsAdmin.email,
      password: academicsAdmin.password,
    });
    await expect(
      page.getByText(/do not have access to this module|Invalid credentials/i),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page).not.toHaveURL(/\/admissions\/admin/);
  });

  test("SMART-10 inactive user denied", async ({ page }) => {
    test.skip(!hasCred(inactive), "Inactive student identity not configured");
    await smartLogin(page, {
      email: inactive.email,
      password: inactive.password,
    });
    await expect(page.getByText(/disabled|inactive|not active|cannot sign in|Contact the administrator/i)).toBeVisible({
      timeout: 30_000,
    });
  });

  test("SMART-11 forged requestedRole hidden field cannot elevate", async ({ page }) => {
    test.skip(!hasCred(student), "Student identity not configured");
    await page.goto("/login");
    await page.getByLabel("Official email").fill(student.email);
    await page.getByLabel("Password").fill(student.password);
    await page.evaluate(() => {
      const form = document.querySelector("form");
      if (!form) return;
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = "requestedRole";
      input.value = "MODULE_ADMIN";
      form.appendChild(input);
    });
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/academics\/student/, { timeout: 30_000 });
    await expect(page).not.toHaveURL(/\/academics\/admin/);
    await logoutToGateway(page);
  });

  test("SMART-12 invalid credentials stay safe", async ({ page }) => {
    await smartLogin(page, {
      email: "student-a@issm.test",
      password: "must-fail-old-identity-removed-xx",
    });
    await expect(page.getByText(/Invalid email or password/i)).toBeVisible({ timeout: 30_000 });
  });

  test("SMART-13 malicious next is ignored (open redirect blocked)", async ({ page }) => {
    test.skip(!hasCred(academicsAdmin), "Academics Admin identity not configured");
    await page.goto("/login?next=https://evil.example");
    await page.getByLabel("Official email").fill(academicsAdmin.email);
    await page.getByLabel("Password").fill(academicsAdmin.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/academics\/admin/, { timeout: 30_000 });
    await expect(page).not.toHaveURL(/evil\.example/);
    await logoutToGateway(page);
  });

  test("SMART-14 GSA lands on super-admin dashboard", async ({ page }) => {
    test.skip(!hasCred(gsa), "GSA identity not configured");
    await globalSuperAdminLogin(page, gsa.email, gsa.password);
    await expect(page).toHaveURL(/\/super-admin\/dashboard/, { timeout: 45_000 });
    await logoutToGateway(page);
  });
});
