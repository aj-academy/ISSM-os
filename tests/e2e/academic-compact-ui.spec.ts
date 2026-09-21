import { expect, test } from "@playwright/test";
import { envCred, moduleLogin } from "../helpers/e2e-login";

test.describe("Academics strict compact UI visual contracts", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(180_000);

  const admin = envCred(
    ["DEV_ACADEMICS_ADMIN_EMAIL", "DEV_GSA_EMAIL", "SECURITY_E2E_GSA_EMAIL"],
    ["DEV_ACADEMICS_ADMIN_PASSWORD", "DEV_GSA_PASSWORD", "SECURITY_E2E_GSA_PASSWORD"],
  );
  const configured = Boolean(admin.email && admin.password);
  test.skip(!configured, "Academic Admin identity is not configured");

  async function login(page: import("@playwright/test").Page) {
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email,
      password: admin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\/admin/, { timeout: 60_000 });
  }

  test("ACADEMIC-COMPACT visual Students + Faculty density", async ({ page }) => {
    await login(page);
    await page.goto("/academics/admin/students");
    await expect(page).toHaveURL(/\/academics\/admin\/students/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { name: "Students", level: 1 })).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.locator("h2.academic-section-title")).toHaveCount(0);
    await expect(page.getByText("Search and pagination run on the server")).toHaveCount(0);

    const shell = page.locator(".issm-shell-academics");
    await expect(shell).toBeVisible();
    const sidebarWidth = await shell.locator(".issm-sidebar").evaluate((el) => el.getBoundingClientRect().width);
    expect(sidebarWidth).toBeGreaterThanOrEqual(210);
    expect(sidebarWidth).toBeLessThanOrEqual(230);

    const table = page.locator(".issm-table-wrap table").first();
    if (await table.count()) {
      const bodySize = await table.locator("tbody td").first().evaluate((el) => getComputedStyle(el).fontSize);
      const headerSize = await table.locator("thead th").first().evaluate((el) => getComputedStyle(el).fontSize);
      const headerBg = await table.locator("thead th").first().evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(bodySize).toBe("13px");
      expect(["11px", "12px"]).toContain(headerSize);
      expect(headerBg).toMatch(/rgb\(255,\s*255,\s*255\)|#fff/i);
    }

    await expect(page.getByRole("link", { name: "Import Students" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Student" })).toBeVisible();
    await expect(page.locator(".academic-pagination")).toBeVisible();
    await expect(page.getByLabel("Previous page")).toBeVisible();
    await expect(page.getByLabel("Next page")).toBeVisible();
    await expect(page.getByRole("button", { name: "Previous", exact: true })).toHaveCount(0);

    await page.goto("/academics/admin/faculty");
    await expect(page.getByRole("heading", { name: "Faculty", level: 1 })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.locator("h2.academic-section-title")).toHaveCount(0);
    await expect(page.getByText("Academic placement is not stored on these profiles")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Import Faculty" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Faculty" })).toBeVisible();

    const facultyTable = page.locator(".issm-table-wrap table").first();
    if (await facultyTable.count()) {
      const bodySize = await facultyTable.locator("tbody td").first().evaluate((el) => getComputedStyle(el).fontSize);
      expect(bodySize).toBe("13px");
    }

    for (const path of [
      "/academics/admin/academic",
      "/academics/admin/mappings",
      "/academics/admin/pending-mappings",
    ]) {
      await page.goto(path);
      await expect(page.locator(".issm-shell-academics")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText("Search and pagination run on the server")).toHaveCount(0);
      await expect(page.getByText("Server-side filters")).toHaveCount(0);
    }
  });
});
