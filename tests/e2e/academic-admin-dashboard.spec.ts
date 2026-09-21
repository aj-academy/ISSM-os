import { expect, test } from "@playwright/test";
import { envCred, moduleLogin } from "../helpers/e2e-login";

test.describe("Academic Admin dashboard chrome + routes", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(180_000);

  const admin = envCred(
    ["DEV_ACADEMICS_ADMIN_EMAIL", "DEV_GSA_EMAIL", "SECURITY_E2E_GSA_EMAIL"],
    ["DEV_ACADEMICS_ADMIN_PASSWORD", "DEV_GSA_PASSWORD", "SECURITY_E2E_GSA_PASSWORD"],
  );
  const configured = Boolean(admin.email && admin.password);
  test.skip(!configured, "Academic Admin identity is not configured");

  test("AA-DASH-01 sidebar logo-only; no Admin Dashboard title; bell present; Sign out in sidebar", async ({
    page,
  }) => {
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
    await expect(page.getByRole("heading", { name: "Admin Dashboard", level: 1 })).toHaveCount(0);
    await expect(page.locator(".issm-brand").getByText("Academic Operations")).toHaveCount(0);
    await expect(page.locator(".issm-brand").getByText("ISSM College OS")).toHaveCount(0);

    const topbarModules = page.locator("header.issm-topbar").getByRole("link", { name: "Modules" });
    await expect(topbarModules).toHaveCount(0);
    await expect(page.locator("header.issm-topbar")).toHaveCount(0);
    await expect(page.getByLabel(/^Notifications/i)).toBeVisible();
    const sidebarSignOut = page.locator(".issm-side-user").getByRole("button", { name: "Sign out" });
    await expect(sidebarSignOut).toBeVisible();
  });

  test("AA-DASH-02 structure + people tiles; navigation stays authenticated", async ({ page }) => {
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
    await expect(page.getByRole("heading", { name: "People & Academic Operations" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Latest Records" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Today's Classes" })).toBeVisible();

    await page.getByRole("link", { name: "Programmes" }).first().click();
    await expect(page).toHaveURL(/\/academics\/admin\/academic/, { timeout: 30_000 });
    await expect(page).not.toHaveURL(/\/academics\/login/);
    await expect(page.getByRole("heading", { name: "Academic Setup", level: 1 })).toBeVisible({
      timeout: 30_000,
    });

    const routes: Array<{ label: string; heading: RegExp | string }> = [
      { label: "Dashboard", heading: "Academic Structure" },
      { label: "Academic Setup", heading: "Academic Setup" },
      { label: "Students", heading: "Students" },
      { label: "Faculty", heading: "Faculty" },
      { label: "Faculty & Subject Mapping", heading: /Faculty & Subject Mapping|Mappings/i },
      { label: "Pending Assignments", heading: /Pending/i },
      { label: "Access Scope", heading: /Scope/i },
      { label: "Timetable", heading: "Timetable" },
      { label: "Notifications", heading: "Notifications" },
    ];

    for (const route of routes) {
      await page.locator(".issm-sidebar").getByRole("link", { name: route.label, exact: true }).click();
      await expect(page).not.toHaveURL(/\/academics\/login/);
      await expect(page.getByRole("heading", { name: route.heading, level: route.label === "Dashboard" ? 2 : 1 })).toBeVisible({
        timeout: 30_000,
      });
    }

    await expect(page.locator(".issm-content").getByText("Quick actions")).toHaveCount(0);
  });

  test("AA-DASH-03 sidebar Sign out works", async ({ page }) => {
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
    await Promise.all([
      page.waitForURL((url) => url.pathname === "/" || url.pathname.endsWith("/login"), {
        timeout: 30_000,
      }),
      page.locator(".issm-side-user form").evaluate((form: HTMLFormElement) => form.requestSubmit()),
    ]);
  });
});
