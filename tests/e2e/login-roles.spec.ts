import { expect, test } from "@playwright/test";
import {
  envCred,
  firstEnv,
  globalSuperAdminLogin,
  logoutToGateway,
  moduleLogin,
} from "../helpers/e2e-login";

test.describe("LOGIN-ROLE UI", () => {
  test("LOGIN-ROLE-01 academics login displays Admin/Coordinator/Faculty/Student", async ({
    page,
  }) => {
    await page.goto("/academics/login");
    const select = page.getByLabel("Sign in as");
    await expect(select).toBeVisible();
    await expect(select.locator("option")).toHaveText([
      "Admin",
      "Faculty Coordinator",
      "Faculty",
      "Student",
    ]);
  });

  test("LOGIN-ROLE-02 admissions login displays Admin and Admissions Officer", async ({ page }) => {
    await page.goto("/admissions/login");
    const select = page.getByLabel("Sign in as");
    await expect(select).toBeVisible();
    await expect(select.locator("option")).toHaveText(["Admin", "Admissions Officer"]);
  });

  test("LOGIN-ROLE-03 placements login displays Placement Head/Coordinator/Student", async ({
    page,
  }) => {
    await page.goto("/placements/login");
    const select = page.getByLabel("Sign in as");
    await expect(select).toBeVisible();
    await expect(select.locator("option")).toHaveText([
      "Placement Head",
      "Placement Coordinator",
      "Student",
    ]);
  });

  test("LOGIN-ROLE-04 / LOGIN-ROLE-05 global login has no role dropdown and is not on gateway", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: /Global Super Admin/i })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /super-admin/i })).toHaveCount(0);

    await page.goto("/super-admin/login");
    await expect(page.getByLabel("Official email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();
    await expect(page.getByLabel("Sign in as")).toHaveCount(0);
  });
});

test.describe("LOGIN-ROLE live authorization", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(120_000);

  const student = envCred(
    ["SECURITY_E2E_STUDENT_A_EMAIL", "E2E_STUDENT_A_EMAIL"],
    ["SECURITY_E2E_STUDENT_A_PASSWORD", "E2E_STUDENT_A_PASSWORD"],
  );
  const faculty = envCred(
    ["SECURITY_E2E_FACULTY_A_EMAIL", "E2E_FACULTY_A_EMAIL"],
    ["SECURITY_E2E_FACULTY_A_PASSWORD", "E2E_FACULTY_A_PASSWORD"],
  );
  const coordinator = envCred(
    ["SECURITY_E2E_COORDINATOR_A_EMAIL", "E2E_COORDINATOR_A_EMAIL"],
    ["SECURITY_E2E_COORDINATOR_A_PASSWORD", "E2E_COORDINATOR_A_PASSWORD"],
  );
  const inactive = envCred(
    ["SECURITY_E2E_INACTIVE_STUDENT_EMAIL", "E2E_INACTIVE_STUDENT_EMAIL"],
    ["SECURITY_E2E_INACTIVE_STUDENT_PASSWORD", "E2E_INACTIVE_STUDENT_PASSWORD"],
  );
  const academicsAdmin = envCred(
    ["DEV_ACADEMICS_ADMIN_EMAIL"],
    ["DEV_ACADEMICS_ADMIN_PASSWORD"],
  );
  const academicsCoordinator = envCred(
    ["DEV_ACADEMICS_COORDINATOR_EMAIL"],
    ["DEV_ACADEMICS_COORDINATOR_PASSWORD"],
  );
  const academicsFaculty = envCred(
    ["DEV_ACADEMICS_FACULTY_EMAIL"],
    ["DEV_ACADEMICS_FACULTY_PASSWORD"],
  );
  const academicsStudent = envCred(
    ["DEV_ACADEMICS_STUDENT_EMAIL"],
    ["DEV_ACADEMICS_STUDENT_PASSWORD"],
  );
  const admissionsAdmin = envCred(
    ["DEV_ADMISSIONS_ADMIN_EMAIL"],
    ["DEV_ADMISSIONS_ADMIN_PASSWORD"],
  );
  const placementsAdmin = envCred(
    ["DEV_PLACEMENTS_HEAD_EMAIL", "DEV_PLACEMENTS_ADMIN_EMAIL"],
    ["DEV_PLACEMENTS_HEAD_PASSWORD", "DEV_PLACEMENTS_ADMIN_PASSWORD"],
  );
  const gsa = envCred(
    ["DEV_GSA_EMAIL", "SECURITY_E2E_GSA_EMAIL"],
    ["DEV_GSA_PASSWORD", "SECURITY_E2E_GSA_PASSWORD"],
  );

  const configured = Boolean(
    student.email &&
      student.password &&
      faculty.email &&
      faculty.password &&
      coordinator.email &&
      coordinator.password &&
      inactive.email &&
      inactive.password &&
      academicsAdmin.email &&
      academicsAdmin.password &&
      admissionsAdmin.email &&
      admissionsAdmin.password &&
      placementsAdmin.email &&
      placementsAdmin.password,
  );

  test.skip(!configured, "DEV_* / SECURITY_E2E_* identities are not configured");

  test("LOGIN-ROLE-06 student selecting Admin is denied", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: student.email,
      password: student.password,
      role: "MODULE_ADMIN",
    });
    await expect(page.getByText(/do not have access to the selected role/i)).toBeVisible({
      timeout: 30_000,
    });
    await expect(page).toHaveURL(/\/academics\/login/);
  });

  test("LOGIN-ROLE-07 faculty selecting Coordinator without role is denied", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: faculty.email,
      password: faculty.password,
      role: "FACULTY_COORDINATOR",
    });
    await expect(page.getByText(/do not have access to the selected role/i)).toBeVisible({
      timeout: 30_000,
    });
  });

  test("LOGIN-ROLE-08 valid Academic Admin selection succeeds", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: academicsAdmin.email,
      password: academicsAdmin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\/admin/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("LOGIN-ROLE-09 valid Coordinator selection succeeds", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: academicsCoordinator.email || coordinator.email,
      password: academicsCoordinator.password || coordinator.password,
      role: "FACULTY_COORDINATOR",
    });
    await expect(page).toHaveURL(/\/academics\/coordinator/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("LOGIN-ROLE-10 valid Faculty selection succeeds", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: academicsFaculty.email || faculty.email,
      password: academicsFaculty.password || faculty.password,
      role: "FACULTY",
    });
    await expect(page).toHaveURL(/\/academics\/faculty/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("LOGIN-ROLE-11 valid Student selection succeeds", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: academicsStudent.email || student.email,
      password: academicsStudent.password || student.password,
      role: "STUDENT",
    });
    await expect(page).toHaveURL(/\/academics\/student/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("LOGIN-ROLE-12 Admission Admin selection succeeds", async ({ page }) => {
    await moduleLogin(page, {
      path: "/admissions/login",
      email: admissionsAdmin.email,
      password: admissionsAdmin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/admissions\/admin/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("LOGIN-ROLE-13 Placement Head selection succeeds", async ({ page }) => {
    await moduleLogin(page, {
      path: "/placements/login",
      email: placementsAdmin.email,
      password: placementsAdmin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/placements\/admin/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("LOGIN-ROLE-14 cross-module role selection denied", async ({ page }) => {
    await moduleLogin(page, {
      path: "/admissions/login",
      email: academicsAdmin.email,
      password: academicsAdmin.password,
      role: "MODULE_ADMIN",
    });
    await expect(
      page.getByText(/do not have access to this ISSM module|do not have access to the selected role/i),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page).not.toHaveURL(/\/admissions\/admin/);
  });

  test("LOGIN-ROLE-15 inactive user denied", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: inactive.email,
      password: inactive.password,
      role: "STUDENT",
    });
    await expect(page.getByText(/disabled|inactive|not active|cannot sign in/i)).toBeVisible({
      timeout: 30_000,
    });
  });

  test("LOGIN-ROLE-16 browser role value cannot elevate privileges", async ({ page }) => {
    await page.goto("/academics/login");
    await page.getByLabel("Official email").fill(student.email);
    await page.getByLabel("Password").fill(student.password);
    await page.evaluate(() => {
      const select = document.getElementById("requestedRole") as HTMLSelectElement | null;
      if (!select) return;
      const option = document.createElement("option");
      option.value = "MODULE_ADMIN";
      option.text = "Injected Admin";
      select.appendChild(option);
      select.value = "MODULE_ADMIN";
    });
    // Force a forged value even if the option list is constrained.
    await page.locator("#requestedRole").evaluate((el) => {
      (el as HTMLSelectElement).value = "MODULE_ADMIN";
    });
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText(/do not have access to the selected role/i)).toBeVisible({
      timeout: 30_000,
    });
  });

  test("LOGIN-ROLE-17 old compromised identities no longer authenticate", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: "student-a@issm.test",
      password: "must-fail-old-identity-removed-xx",
      role: "STUDENT",
    });
    await expect(page.getByText(/Invalid email or password/i)).toBeVisible({ timeout: 30_000 });
  });

  test("LOGIN-ROLE-18 new development identities authenticate", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: academicsAdmin.email,
      password: academicsAdmin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\/admin/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("LOGIN-ROLE-18b GSA development identity authenticates", async ({ page }) => {
    test.skip(!gsa.email || !gsa.password, "GSA credentials not configured");
    await globalSuperAdminLogin(page, gsa.email, gsa.password);
    await expect(page).toHaveURL(/\/super-admin\/dashboard/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("LOGIN-ROLE-19 A/B isolation security identities still authenticate", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: student.email,
      password: student.password,
      role: "STUDENT",
    });
    await expect(page).toHaveURL(/\/academics\/student/, { timeout: 30_000 });
    await logoutToGateway(page);

    const studentB = envCred(
      ["SECURITY_E2E_STUDENT_B_EMAIL", "E2E_STUDENT_B_EMAIL"],
      ["SECURITY_E2E_STUDENT_B_PASSWORD", "E2E_STUDENT_B_PASSWORD"],
    );
    test.skip(!studentB.email || !studentB.password, "student B not configured");
    await moduleLogin(page, {
      path: "/academics/login",
      email: studentB.email,
      password: studentB.password,
      role: "STUDENT",
    });
    await expect(page).toHaveURL(/\/academics\/student/, { timeout: 30_000 });
  });
});

test("LOGIN-ROLE-20 no test password enters client bundle", async () => {
  // Static gate: passwords must only live in env / local secrets, never in shipped sources.
  const fs = await import("node:fs");
  const path = await import("node:path");
  const roots = ["src", "public"].map((p) => path.resolve(p));
  const forbidden = [
    firstEnv("DEV_ACADEMICS_ADMIN_PASSWORD"),
    firstEnv("SECURITY_E2E_STUDENT_A_PASSWORD"),
    firstEnv("DEV_GSA_PASSWORD"),
  ].filter((v) => v.length >= 12);

  function walk(dir: string, out: string[] = []) {
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, out);
      else if (/\.(ts|tsx|js|jsx|json|css|html)$/.test(entry.name)) out.push(full);
    }
    return out;
  }

  for (const root of roots) {
    for (const file of walk(root)) {
      const text = fs.readFileSync(file, "utf8");
      for (const secret of forbidden) {
        expect(text.includes(secret), `secret leaked in ${file}`).toBe(false);
      }
    }
  }
});
