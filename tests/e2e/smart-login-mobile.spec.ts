import { expect, test } from "@playwright/test";
import { envCred, logoutToGateway, smartLogin } from "../helpers/e2e-login";

const evidence = "docs/auth/qa-evidence";
const student = envCred(["DEV_ACADEMICS_STUDENT_EMAIL"], ["DEV_ACADEMICS_STUDENT_PASSWORD"]);
const admissionsAdmin = envCred(["DEV_ADMISSIONS_ADMIN_EMAIL"], ["DEV_ADMISSIONS_ADMIN_PASSWORD"]);

// Chromium mobile viewport (project uses chrome channel; avoid webkit device presets).
test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
test.setTimeout(120_000);

test("MOBILE-01 admissions admin login + nav", async ({ page }) => {
  test.skip(!(admissionsAdmin.email && admissionsAdmin.password), "missing");
  await page.context().clearCookies();
  await smartLogin(page, { email: admissionsAdmin.email, password: admissionsAdmin.password });
  await expect(page).toHaveURL(/\/admissions\//, { timeout: 45_000 });
  await page.screenshot({ path: `${evidence}/mobile-admissions-admin.png`, fullPage: true });
  await logoutToGateway(page);
});

test("MOBILE-02 student login", async ({ page }) => {
  test.skip(!(student.email && student.password), "missing");
  await page.context().clearCookies();
  await smartLogin(page, { email: student.email, password: student.password });
  await expect(page).toHaveURL(/\/academics\/student/, { timeout: 45_000 });
  await page.screenshot({ path: `${evidence}/mobile-student.png`, fullPage: true });
  await logoutToGateway(page);
});
