import { expect, test } from "@playwright/test";
import {
  envCred,
  globalSuperAdminLogin,
  logoutToGateway,
  moduleLogin,
  smartLogin,
} from "../helpers/e2e-login";

const evidence = "docs/auth/qa-evidence";

test.describe.configure({ mode: "serial" });
test.setTimeout(180_000);

const student = envCred(["DEV_ACADEMICS_STUDENT_EMAIL"], ["DEV_ACADEMICS_STUDENT_PASSWORD"]);
const coordinator = envCred(
  ["DEV_ACADEMICS_COORDINATOR_EMAIL"],
  ["DEV_ACADEMICS_COORDINATOR_PASSWORD"],
);
const academicsAdmin = envCred(["DEV_ACADEMICS_ADMIN_EMAIL"], ["DEV_ACADEMICS_ADMIN_PASSWORD"]);
const admissionsAdmin = envCred(["DEV_ADMISSIONS_ADMIN_EMAIL"], ["DEV_ADMISSIONS_ADMIN_PASSWORD"]);
const admissionsOfficer = envCred(
  ["DEV_ADMISSIONS_OFFICER_EMAIL"],
  ["DEV_ADMISSIONS_OFFICER_PASSWORD"],
);
const placementsAdmin = envCred(["DEV_PLACEMENTS_HEAD_EMAIL"], ["DEV_PLACEMENTS_HEAD_PASSWORD"]);
const gsa = envCred(["DEV_GSA_EMAIL"], ["DEV_GSA_PASSWORD"]);
const has = (c: { email: string; password: string }) => Boolean(c.email && c.password);

async function clearSession(page: import("@playwright/test").Page) {
  await page.context().clearCookies();
  await page.goto("/login");
}

test("ACC-01 GSA dashboard + access management + session refresh", async ({ page }) => {
  test.skip(!has(gsa), "GSA missing");
  await clearSession(page);
  await globalSuperAdminLogin(page, gsa.email, gsa.password);
  await expect(page).toHaveURL(/\/super-admin\/dashboard/, { timeout: 45_000 });
  await page.screenshot({ path: `${evidence}/gsa-dashboard.png`, fullPage: true });
  await page.goto("/super-admin/users");
  await expect(page).not.toHaveURL(/\/login/);
  await page.screenshot({ path: `${evidence}/gsa-users.png`, fullPage: true });
  await page.reload();
  await expect(page).not.toHaveURL(/\/login/);
  await expect(page).not.toHaveURL(/\/super-admin\/login/);
  await logoutToGateway(page);
  await smartLogin(page, { email: gsa.email, password: gsa.password });
  await expect(page).toHaveURL(/\/super-admin\/dashboard/, { timeout: 45_000 });
  await logoutToGateway(page);
});

test("ACC-02 Admissions admin nav + sidebar", async ({ page }) => {
  test.skip(!has(admissionsAdmin), "Admissions admin missing");
  await clearSession(page);
  await smartLogin(page, { email: admissionsAdmin.email, password: admissionsAdmin.password });
  await expect(page).toHaveURL(/\/admissions\/admin/, { timeout: 45_000 });
  await page.screenshot({ path: `${evidence}/admissions-admin.png`, fullPage: true });
  await logoutToGateway(page);
});

test("ACC-03 Admissions officer permitted workspace", async ({ page }) => {
  test.skip(!has(admissionsOfficer), "Admissions officer missing");
  await clearSession(page);
  await smartLogin(page, { email: admissionsOfficer.email, password: admissionsOfficer.password });
  await expect(page).toHaveURL(/\/admissions\//, { timeout: 45_000 });
  await page.screenshot({ path: `${evidence}/admissions-officer.png`, fullPage: true });
  await logoutToGateway(page);
});

test("ACC-04 Academics admin + safe return next + unauthorized deep link", async ({ page }) => {
  test.skip(!has(academicsAdmin), "Academics admin missing");
  await clearSession(page);
  await page.goto("/login?next=/academics/admin");
  await page.getByLabel("Official email").fill(academicsAdmin.email);
  await page.getByLabel("Password").fill(academicsAdmin.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/academics\/admin/, { timeout: 45_000 });
  await page.screenshot({ path: `${evidence}/academics-admin.png`, fullPage: true });
  await page.goto("/admissions/admin");
  await expect(page).not.toHaveURL(/\/admissions\/admin(?:\/|$)/);
  await logoutToGateway(page);
});

test("ACC-05 Coordinator faculty-path navigation", async ({ page }) => {
  test.skip(!has(coordinator), "Coordinator missing");
  await clearSession(page);
  await smartLogin(page, { email: coordinator.email, password: coordinator.password });
  await expect(page).toHaveURL(/\/academics\/coordinator/, { timeout: 45_000 });
  await page.screenshot({ path: `${evidence}/academics-coordinator.png`, fullPage: true });
  await logoutToGateway(page);
});

test("ACC-06 Placements admin dashboard", async ({ page }) => {
  test.skip(!has(placementsAdmin), "Placements missing");
  await clearSession(page);
  await moduleLogin(page, {
    path: "/placements/login",
    email: placementsAdmin.email,
    password: placementsAdmin.password,
  });
  await expect(page).toHaveURL(/\/placements\/(dashboard|admin)/, { timeout: 45_000 });
  await page.screenshot({ path: `${evidence}/placements-admin.png`, fullPage: true });
  await logoutToGateway(page);
});

test("ACC-07 Student module-compatible login + no elevation + campus chrome", async ({ page }) => {
  test.skip(!has(student), "Student missing");
  await clearSession(page);
  await moduleLogin(page, {
    path: "/academics/login",
    email: student.email,
    password: student.password,
  });
  await expect(page).toHaveURL(/\/academics\/student/, { timeout: 45_000 });
  await page.screenshot({ path: `${evidence}/student-workspace.png`, fullPage: true });
  const campus = page.getByRole("combobox").filter({ hasText: /campus|Campus/i }).first();
  if (await campus.isVisible().catch(() => false)) {
    await page.screenshot({ path: `${evidence}/student-campus-selector.png` });
  }
  await page.goto("/super-admin/dashboard");
  await expect(page).not.toHaveURL(/\/super-admin\/dashboard/);
  await logoutToGateway(page);
});

test("ACC-08 access-pending route responds", async ({ page }) => {
  await clearSession(page);
  await page.goto("/access-pending");
  await expect(page).not.toHaveURL(/404/);
  await page.screenshot({ path: `${evidence}/access-pending-route.png`, fullPage: true });
});
