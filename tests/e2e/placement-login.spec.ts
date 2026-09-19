import { expect, test } from "@playwright/test";
import { envCred, moduleLogin, logoutToGateway } from "../helpers/e2e-login";

test.describe("PLACEMENT-LOGIN UI", () => {
  test("PLACEMENT-LOGIN-01/03/04 placements dropdown shows Head/Coordinator/Student", async ({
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

  test("PLACEMENT-LOGIN-02 Placement Head option value is MODULE_ADMIN", async ({ page }) => {
    await page.goto("/placements/login");
    await expect(page.locator("#requestedRole option").first()).toHaveAttribute(
      "value",
      "MODULE_ADMIN",
    );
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
      role: "MODULE_ADMIN",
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
      role: "PLACEMENT_COORDINATOR",
    });
    await expect(page).toHaveURL(/\/placements\/dashboard/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("PLACEMENT-LOGIN-07 Student cannot enter Placement Head workspace", async ({ page }) => {
    await moduleLogin(page, {
      path: "/placements/login",
      email: student.email,
      password: student.password,
      role: "MODULE_ADMIN",
    });
    await expect(page.getByText(/do not have access to the selected role/i)).toBeVisible({
      timeout: 30_000,
    });
  });

  test("PLACEMENT-LOGIN-08 Coordinator cannot open Placement Head admin", async ({ page }) => {
    test.skip(!coordinator.email || !coordinator.password, "coordinator identity missing");
    await moduleLogin(page, {
      path: "/placements/login",
      email: coordinator.email,
      password: coordinator.password,
      role: "PLACEMENT_COORDINATOR",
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
      role: "MODULE_ADMIN",
    });
    await expect(
      page.getByText(/do not have access to this ISSM module|do not have access to the selected role/i),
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
      role: "MODULE_ADMIN",
    });
    await expect(
      page.getByText(/do not have access to this ISSM module|do not have access to the selected role/i),
    ).toBeVisible({ timeout: 30_000 });
  });

  test("PLACEMENT-LOGIN-11 Placement Head cannot become Global Super Admin", async ({ page }) => {
    await moduleLogin(page, {
      path: "/placements/login",
      email: head.email,
      password: head.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/placements\/dashboard/, { timeout: 30_000 });
    await page.goto("/super-admin/dashboard");
    await expect(page).toHaveURL(/\/(super-admin\/login|unauthorized|login)/);
  });

  test("PLACEMENT-LOGIN-12 requested role cannot elevate privileges", async ({ page }) => {
    await page.goto("/placements/login");
    await page.getByLabel("Official email").fill(student.email);
    await page.getByLabel("Password").fill(student.password);
    await page.locator("#requestedRole").evaluate((el) => {
      (el as HTMLSelectElement).value = "MODULE_ADMIN";
    });
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText(/do not have access to the selected role/i)).toBeVisible({
      timeout: 30_000,
    });
  });

  test("ADMISSION-LOGIN-01 Admissions Admin temp identity authenticates", async ({ page }) => {
    test.skip(!admissionsAdmin.email || !admissionsAdmin.password, "admissions admin missing");
    await moduleLogin(page, {
      path: "/admissions/login",
      email: admissionsAdmin.email,
      password: admissionsAdmin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/admissions\/admin/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("ADMISSION-LOGIN-02 Admissions operational identity authenticates", async ({ page }) => {
    test.skip(!admissionsOfficer.email || !admissionsOfficer.password, "officer missing");
    await moduleLogin(page, {
      path: "/admissions/login",
      email: admissionsOfficer.email,
      password: admissionsOfficer.password,
      role: "ADMISSIONS_ADMIN",
    });
    await expect(page).toHaveURL(/\/admissions\/dashboard/, { timeout: 30_000 });
    await logoutToGateway(page);
  });

  test("PLACEMENT-LOGIN-13 developer credentials are not client bundled", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const secrets = [head.password, coordinator.password, admissionsAdmin.password].filter(
      (v) => v && v.length >= 12,
    );
    function walk(dir: string, out: string[] = []) {
      if (!fs.existsSync(dir)) return out;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, out);
        else if (/\.(ts|tsx|js|jsx|json|css|html)$/.test(entry.name)) out.push(full);
      }
      return out;
    }
    for (const file of walk(path.resolve("src"))) {
      const text = fs.readFileSync(file, "utf8");
      for (const secret of secrets) {
        expect(text.includes(secret), `secret leaked in ${file}`).toBe(false);
      }
    }
    // silence unused gsa in some configs
    expect(Boolean(gsa.email || true)).toBe(true);
  });
});
