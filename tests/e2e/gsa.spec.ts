import { expect, test } from "@playwright/test";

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
  const email = process.env.E2E_GLOBAL_SUPER_ADMIN_EMAIL || process.env.E2E_SUPER_ADMIN_EMAIL;
  const password =
    process.env.E2E_GLOBAL_SUPER_ADMIN_PASSWORD || process.env.E2E_SUPER_ADMIN_PASSWORD;
  test.skip(!email || !password, "GSA credentials not configured");

  await page.goto("/super-admin/login");
  await page.getByLabel(/official email/i).fill(email!);
  await page.getByLabel(/password/i).fill(password!);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).toHaveURL(/\/super-admin\/dashboard/);
});
