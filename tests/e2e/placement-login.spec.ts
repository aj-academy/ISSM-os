import { expect, test } from "@playwright/test";
import { envCred, moduleLogin, logoutToGateway } from "../helpers/e2e-login";

test.describe("PLACEMENT-LOGIN UI", () => {
  test("PLACEMENT-LOGIN-01 placements login is email/password only (no role dropdown)", async ({
    page,
  }) => {
    await page.goto("/placements/login");
    await expect(page.getByLabel("Official email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();
    await expect(page.getByLabel("Sign in as")).toHaveCount(0);
  });
});

test.describe("PLACEMENT-LOGIN live", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(120_000);

  const head = envCred(
    ["DEV_PLACEMENTS_HEAD_EMAIL", "DEV_PLACEMENTS_ADMIN_EMAIL"],
    ["DEV_PLACEMENTS_HEAD_PASSWORD", "DEV_PLACEMENTS_ADMIN_PASSWORD"],
  );
  const coordinator = envCred(
    ["DEV_PLACEMENTS_COORDINATOR_EMAIL"],
    ["DEV_PLACEMENTS_COORDINATOR_PASSWORD"],
  );
  const student = envCred(
    ["DEV_PLACEMENTS_STUDENT_EMAIL", "SECURITY_E2E_STUDENT_A_EMAIL", "E2E_STUDENT_A_EMAIL"],
    ["DEV_PLACEMENTS_STUDENT_PASSWORD", "SECURITY_E2E_STUDENT_A_PASSWORD", "E2E_STUDENT_A_PASSWORD"],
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
  const gsa = envCred(
    ["DEV_GSA_EMAIL", "SECURITY_E2E_GSA_EMAIL"],
    ["DEV_GSA_PASSWORD", "SECURITY_E2E_GSA_PASSWORD"],
  );

  const configured = Boolean(head.email && head.password && student.email && student.password);

  test.skip(!configured, "Placement review identities are not configured");

  test("PLACEMENT-LOGIN-05 Placement Head enters Placement dashboard", async ({ page }) => {
    await moduleLogin(page, {
      path: "/placements/login",
      email: head.email,
      password: head.password,
    });
    await expect(page).toHaveURL(/\/placements\/dashboard/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("PLACEMENT-LOGIN-06 Placement Coordinator enters Placement dashboard", async ({
    page,
  }) => {
    test.skip(!coordinator.email || !coordinator.password, "coordinator identity missing");
    await moduleLogin(page, {
      path: "/placements/login",
      email: coordinator.email,
      password: coordinator.password,
    });
    await expect(page).toHaveURL(/\/placements\/dashboard/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("PLACEMENT-LOGIN-07 Student auto-lands without Placement Head elevation", async ({
    page,
  }) => {
    await moduleLogin(page, {
      path: "/placements/login",
      email: student.email,
      password: student.password,
    });
    await expect(page).toHaveURL(/\/placements\/(my-drives|dashboard)/, { timeout: 30_000 });
    await page.goto("/placements/admin");
    await expect(page).not.toHaveURL(/\/placements\/admin(?:\/|$)/);
    await logoutToGateway(page);
  });

  test("PLACEMENT-LOGIN-08 Coordinator cannot open Placement Head admin", async ({ page }) => {
    test.skip(!coordinator.email || !coordinator.password, "coordinator identity missing");
    await moduleLogin(page, {
      path: "/placements/login",
      email: coordinator.email,
      password: coordinator.password,
    });
    await expect(page).toHaveURL(/\/placements\/dashboard/, { timeout: 30_000 });
    await page.goto("/placements/admin");
    await expect(page.getByRole("heading", { name: /Access denied|unauthorized/i })).toBeVisible({
      timeout: 30_000,
    });
    await logoutToGateway(page);
  });

  test("PLACEMENT-LOGIN-09 Academic Admin cannot enter Placement Head", async ({ page }) => {
    test.skip(!academicsAdmin.email || !academicsAdmin.password, "academics admin missing");
    await moduleLogin(page, {
      path: "/placements/login",
      email: academicsAdmin.email,
      password: academicsAdmin.password,
    });
    await expect(
      page.getByText(/do not have access to this module|Invalid credentials/i),
    ).toBeVisible({ timeout: 30_000 });
  });

  test("PLACEMENT-LOGIN-10 / ADMISSION-LOGIN-03 Admissions Admin cannot enter Placement admin", async ({
    page,
  }) => {
    test.skip(!admissionsAdmin.email || !admissionsAdmin.password, "admissions admin missing");
    await moduleLogin(page, {
      path: "/placements/login",
      email: admissionsAdmin.email,
      password: admissionsAdmin.password,
    });
    await expect(
      page.getByText(/do not have access to this module|Invalid credentials/i),
    ).toBeVisible({ timeout: 30_000 });
  });

  test("PLACEMENT-LOGIN-11 Placement Head cannot become Global Super Admin", async ({ page }) => {
    await moduleLogin(page, {
      path: "/placements/login",
      email: head.email,
      password: head.password,
    });
    await expect(page).toHaveURL(/\/placements\/dashboard/, { timeout: 30_000 });
    await page.goto("/super-admin/dashboard");
    await expect(page).toHaveURL(/\/(super-admin\/login|unauthorized|login)/);
  });

  test("PLACEMENT-LOGIN-12 forged requestedRole cannot elevate privileges", async ({ page }) => {
    await page.goto("/placements/login");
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
    await expect(page).toHaveURL(/\/placements\/(my-drives|dashboard)/, { timeout: 30_000 });
    await expect(page).not.toHaveURL(/\/placements\/admin/);
    await logoutToGateway(page);
  });

  test("ADMISSION-LOGIN-01 Admissions Admin temp identity authenticates", async ({ page }) => {
    test.skip(!admissionsAdmin.email || !admissionsAdmin.password, "admissions admin missing");
    await moduleLogin(page, {
      path: "/admissions/login",
      email: admissionsAdmin.email,
      password: admissionsAdmin.password,
    });
    await expect(page).toHaveURL(/\/admissions\/admin/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("ADMISSION-LOGIN-02 Admissions Officer authenticates to dashboard", async ({ page }) => {
    test.skip(!admissionsOfficer.email || !admissionsOfficer.password, "officer identity missing");
    await moduleLogin(page, {
      path: "/admissions/login",
      email: admissionsOfficer.email,
      password: admissionsOfficer.password,
    });
    await expect(page).toHaveURL(/\/admissions\/dashboard/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("PLACEMENT-LOGIN-13 GSA can use placements login then lands on GSA dashboard", async ({
    page,
  }) => {
    test.skip(!gsa.email || !gsa.password, "GSA identity missing");
    await moduleLogin(page, {
      path: "/placements/login",
      email: gsa.email,
      password: gsa.password,
    });
    await expect(page).toHaveURL(/\/super-admin\/dashboard/, { timeout: 45_000 });
    await logoutToGateway(page);
  });
});
