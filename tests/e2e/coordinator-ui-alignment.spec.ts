import { expect, test } from "@playwright/test";
import { envCred, moduleLogin } from "../helpers/e2e-login";

test.describe("Coordinator UI matches Academic Admin shell", () => {
  test.setTimeout(180_000);

  const admin = envCred(
    ["DEV_ACADEMICS_ADMIN_EMAIL", "DEV_GSA_EMAIL", "SECURITY_E2E_GSA_EMAIL"],
    ["DEV_ACADEMICS_ADMIN_PASSWORD", "DEV_GSA_PASSWORD", "SECURITY_E2E_GSA_PASSWORD"],
  );
  const coordinator = envCred(
    ["DEV_ACADEMICS_COORDINATOR_EMAIL", "SECURITY_E2E_COORDINATOR_A_EMAIL", "E2E_COORDINATOR_A_EMAIL"],
    [
      "DEV_ACADEMICS_COORDINATOR_PASSWORD",
      "SECURITY_E2E_COORDINATOR_A_PASSWORD",
      "E2E_COORDINATOR_A_PASSWORD",
    ],
  );
  test.skip(!admin.email || !admin.password || !coordinator.email || !coordinator.password, "Identities not configured");

  test("COORD visual shell parity Admin vs Coordinator", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email,
      password: admin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\/admin/, { timeout: 60_000 });
    await page.goto("/academics/admin/students");
    await expect(page.locator(".issm-shell-academics")).toBeVisible({ timeout: 30_000 });

    const adminMetrics = await page.evaluate(() => {
      const sidebar = document.querySelector(".issm-sidebar") as HTMLElement | null;
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      const brand = document.querySelector(".issm-brand");
      const cs = content ? getComputedStyle(content) : null;
      return {
        sidebarWidth: sidebar?.getBoundingClientRect().width ?? 0,
        contentPadding: cs ? `${cs.paddingTop} ${cs.paddingRight} ${cs.paddingBottom} ${cs.paddingLeft}` : "",
        contentFont: cs?.fontSize ?? "",
        logoOnly: Boolean(brand?.classList.contains("issm-brand-logo-only")),
        hasTopbar: Boolean(document.querySelector("header.issm-topbar")),
        hasSidebarSignOut: Boolean(
          document.querySelector(".issm-side-user")?.textContent?.includes("Sign out"),
        ),
      };
    });

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/(academics\/login)?$/, { timeout: 30_000 }).catch(async () => {
      await page.goto("/academics/login");
    });

    await moduleLogin(page, {
      path: "/academics/login",
      email: coordinator.email,
      password: coordinator.password,
      role: "FACULTY_COORDINATOR",
    });
    await expect(page).toHaveURL(/\/academics\/coordinator/, { timeout: 60_000 });
    await page.goto("/academics/coordinator/enrolments");
    await expect(page.locator(".issm-shell-academics")).toBeVisible({ timeout: 30_000 });

    const coordMetrics = await page.evaluate(() => {
      const sidebar = document.querySelector(".issm-sidebar") as HTMLElement | null;
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      const brand = document.querySelector(".issm-brand");
      const cs = content ? getComputedStyle(content) : null;
      const navIconSlots = Array.from(document.querySelectorAll(".issm-nav-btn .issm-nav-ico"));
      const navIcons = navIconSlots.map((el) => el.textContent?.trim() ?? "");
      const navHasLucide = navIconSlots.every((el) => Boolean(el.querySelector("svg")));
      return {
        sidebarWidth: sidebar?.getBoundingClientRect().width ?? 0,
        contentPadding: cs ? `${cs.paddingTop} ${cs.paddingRight} ${cs.paddingBottom} ${cs.paddingLeft}` : "",
        contentFont: cs?.fontSize ?? "",
        logoOnly: Boolean(brand?.classList.contains("issm-brand-logo-only")),
        hasTopbar: Boolean(document.querySelector("header.issm-topbar")),
        hasSidebarSignOut: Boolean(
          document.querySelector(".issm-side-user")?.textContent?.includes("Sign out"),
        ),
        navIcons,
        navHasLucide,
        roleLabel: document.querySelector(".issm-side-user small")?.textContent?.trim() ?? "",
      };
    });

    expect(Math.round(coordMetrics.sidebarWidth)).toBe(Math.round(adminMetrics.sidebarWidth));
    expect(coordMetrics.sidebarWidth).toBeGreaterThanOrEqual(210);
    expect(coordMetrics.sidebarWidth).toBeLessThanOrEqual(230);
    expect(coordMetrics.contentPadding).toBe(adminMetrics.contentPadding);
    expect(coordMetrics.contentFont).toBe(adminMetrics.contentFont);
    expect(coordMetrics.contentFont).toBe("13px");
    expect(coordMetrics.logoOnly).toBe(true);
    expect(adminMetrics.logoOnly).toBe(true);
    expect(coordMetrics.hasTopbar).toBe(false);
    expect(adminMetrics.hasTopbar).toBe(false);
    expect(coordMetrics.hasSidebarSignOut).toBe(true);
    expect(coordMetrics.roleLabel).toBe("Faculty Coordinator");
    expect(coordMetrics.navIcons.length).toBeGreaterThan(0);
    expect(coordMetrics.navHasLucide || coordMetrics.navIcons.every((icon) => icon && icon !== "•")).toBe(true);

    const table = page.locator(".academic-table").first();
    if (await table.count()) {
      const bodySize = await table.locator("tbody td").first().evaluate((el) => getComputedStyle(el).fontSize);
      const headerSize = await table.locator("thead th").first().evaluate((el) => getComputedStyle(el).fontSize);
      expect(bodySize).toBe("13px");
      expect(["11px", "12px"]).toContain(headerSize);
    }

    await page.goto("/academics/coordinator/mappings");
    await expect(page.locator(".academic-pagination")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByLabel("Previous page")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Academic Mapping", level: 1 })).toBeVisible();
  });
});
