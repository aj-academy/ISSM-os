import { expect, test } from "@playwright/test";
import { envCred, moduleLogin } from "../helpers/e2e-login";

test.describe("Academic Admin login session stability", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(180_000);

  const admin = envCred(
    ["DEV_ACADEMICS_ADMIN_EMAIL", "DEV_GSA_EMAIL", "SECURITY_E2E_GSA_EMAIL"],
    ["DEV_ACADEMICS_ADMIN_PASSWORD", "DEV_GSA_PASSWORD", "SECURITY_E2E_GSA_PASSWORD"],
  );
  const configured = Boolean(admin.email && admin.password);
  test.skip(!configured, "Academic Admin identity is not configured");

  test("LOGIN-SESSION-01 Academic Admin login succeeds", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email,
      password: admin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\/admin\/?$/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { name: "Academic Structure" })).toBeVisible({
      timeout: 60_000,
    });
  });

  test("LOGIN-SESSION-02 authenticated Academic Admin navigation retains session", async ({
    page,
  }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email,
      password: admin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\/admin\/?$/, { timeout: 30_000 });

    const routes = [
      { label: "Academic Masters", assert: /\/academics\/admin\/academic/ },
      { label: "Students", assert: /\/academics\/admin\/students/ },
      { label: "Faculty", assert: /\/academics\/admin\/faculty/ },
      { label: "Dashboard", assert: /\/academics\/admin\/?$/ },
    ];

    for (const route of routes) {
      await page.locator(".issm-sidebar").getByRole("link", { name: route.label, exact: true }).click();
      await expect(page).toHaveURL(route.assert, { timeout: 30_000 });
      await expect(page).not.toHaveURL(/\/academics\/login/);
    }
  });

  test("LOGIN-SESSION-03 hard browser refresh retains session", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email,
      password: admin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\/admin\/?$/, { timeout: 30_000 });
    await page.reload();
    await expect(page).toHaveURL(/\/academics\/admin\/?$/, { timeout: 30_000 });
    await expect(page).not.toHaveURL(/\/academics\/login/);
    await expect(page.getByRole("heading", { name: "Academic Structure" })).toBeVisible({
      timeout: 60_000,
    });
  });

  test("LOGIN-SESSION-04 Dashboard ↔ Academic Masters retains session", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email,
      password: admin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\/admin\/?$/, { timeout: 30_000 });

    await page.locator(".issm-sidebar").getByRole("link", { name: "Academic Masters", exact: true }).click();
    await expect(page).toHaveURL(/\/academics\/admin\/academic/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { name: "Academic Masters", level: 1 })).toBeVisible({
      timeout: 30_000,
    });

    await page.getByRole("link", { name: "Batches" }).click();
    await expect(page).toHaveURL(/tab=batches/, { timeout: 15_000 });
    await expect(page).not.toHaveURL(/\/academics\/login/);

    await page.locator(".issm-sidebar").getByRole("link", { name: "Dashboard", exact: true }).click();
    await expect(page).toHaveURL(/\/academics\/admin\/?$/, { timeout: 30_000 });
    await expect(page).not.toHaveURL(/\/academics\/login/);
  });

  test("LOGIN-SESSION-06 explicit Sign out terminates session", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email,
      password: admin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\/admin\/?$/, { timeout: 30_000 });
    await Promise.all([
      page.waitForURL((url) => url.pathname === "/" || url.pathname.endsWith("/login"), {
        timeout: 30_000,
      }),
      page.locator(".issm-side-user form").evaluate((form: HTMLFormElement) => form.requestSubmit()),
    ]);
    await page.goto("/academics/admin");
    await expect(page).toHaveURL(/\/academics\/login/, { timeout: 30_000 });
  });
});
