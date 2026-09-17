import { expect, test } from "@playwright/test";
import { firstEnv, globalSuperAdminLogin } from "../helpers/e2e-login";

test("legacy academics super-admin URL redirects to academics admin", async ({ page }) => {
  await page.goto("/academics/super-admin");
  await expect(page).toHaveURL(/\/(academics\/admin|login)/);
});

test("global super admin routes stay protected", async ({ page }) => {
  for (const route of [
    "/super-admin/dashboard",
    "/super-admin/users",
    "/super-admin/modules",
    "/super-admin/module-access",
  ]) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/(super-admin\/login|login)/);
  }
});

test("GSA can open platform dashboard when credentials exist", async ({ page }) => {
  const email = firstEnv(
    "SECURITY_E2E_GSA_EMAIL",
    "DEV_GSA_EMAIL",
    "E2E_GLOBAL_SUPER_ADMIN_EMAIL",
    "E2E_SUPER_ADMIN_EMAIL",
  );
  const password = firstEnv(
    "SECURITY_E2E_GSA_PASSWORD",
    "DEV_GSA_PASSWORD",
    "E2E_GLOBAL_SUPER_ADMIN_PASSWORD",
    "E2E_SUPER_ADMIN_PASSWORD",
  );
  test.skip(!email || !password, "GSA credentials not configured");

  await globalSuperAdminLogin(page, email, password);
  await expect(page).toHaveURL(/\/super-admin\/dashboard/, { timeout: 45_000 });
});
