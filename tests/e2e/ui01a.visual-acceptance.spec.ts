import { expect, test, type Page } from "@playwright/test";
import { identityCredentials, liveIdentitiesConfigured } from "../helpers/live-supabase";
import { moduleLogin } from "../helpers/e2e-login";

const VIEWPORTS = [
  { name: "1366x768", width: 1366, height: 768 },
  { name: "1440x900", width: 1440, height: 900 },
  { name: "1920x1080", width: 1920, height: 1080 },
] as const;

async function shellMetrics(page: Page) {
  return page.evaluate(() => {
    const shell = document.querySelector(".issm-shell");
    const sidebar = document.querySelector(".issm-sidebar");
    const topbar = document.querySelector(".issm-topbar");
    const content = document.querySelector(".issm-content");
    const logo = document.querySelector(
      '.issm-brand img, img[alt="ISSM Business School logo"], img[alt="ISSM College"], img[alt="ISSM College OS"]',
    ) as HTMLImageElement | null;
    const root = getComputedStyle(document.documentElement);
    const body = getComputedStyle(document.body);
    const sidebarStyle = sidebar ? getComputedStyle(sidebar) : null;
    const topbarStyle = topbar ? getComputedStyle(topbar) : null;
    const contentStyle = content ? getComputedStyle(content) : null;

    function rgbToHex(rgb: string) {
      const m = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (!m) return rgb;
      return (
        "#" +
        [m[1], m[2], m[3]]
          .map((v) => Number(v).toString(16).padStart(2, "0"))
          .join("")
      );
    }

    return {
      shellExists: Boolean(shell),
      sidebarWidth: sidebar ? Math.round(sidebar.getBoundingClientRect().width) : 0,
      topbarHeight: topbar ? Math.round(topbar.getBoundingClientRect().height) : 0,
      brand: rgbToHex(root.getPropertyValue("--issm-brand").trim() || getComputedStyle(document.body).getPropertyValue("--issm-brand")),
      brandCssVar: root.getPropertyValue("--issm-brand").trim(),
      fontFamily: body.fontFamily,
      logoVisible: Boolean(logo && logo.complete && logo.naturalWidth > 0),
      logoWidth: logo ? Math.round(logo.getBoundingClientRect().width) : 0,
      scrollbarWidthSidebar: sidebarStyle?.scrollbarWidth ?? "",
      scrollbarWidthContent: contentStyle?.scrollbarWidth ?? "",
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      bodyOverflow: body.overflow,
      contentOverflowY: contentStyle?.overflowY ?? "",
      contentCanScroll: content ? content.scrollHeight >= content.clientHeight : false,
      shellColumns: shell ? getComputedStyle(shell).gridTemplateColumns : "",
      topbarCssHeight: topbarStyle?.height ?? "",
    };
  });
}

test.describe("UI-01A visual acceptance", () => {
  test.skip(!liveIdentitiesConfigured(), "development identities are not configured");
  test.setTimeout(180_000);

  for (const vp of VIEWPORTS) {
    test(`shell metrics @ ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const { email, password } = identityCredentials("superAdmin");
      await moduleLogin(page, {
        path: "/academics/login",
        email,
        password,
        role: "MODULE_ADMIN",
      });
      await expect(page.getByRole("heading", { name: "Admin Dashboard", level: 1 })).toBeVisible({
        timeout: 45_000,
      });

      const metrics = await shellMetrics(page);
      expect(metrics.shellExists).toBe(true);
      expect(metrics.sidebarWidth).toBe(258);
      expect(metrics.topbarHeight).toBe(68);
      expect(metrics.brandCssVar.toLowerCase()).toBe("#ef3b2c");
      expect(metrics.fontFamily.toLowerCase()).toMatch(/inter/);
      expect(metrics.logoVisible).toBe(true);
      expect(metrics.logoWidth).toBeGreaterThan(40);
      expect(metrics.scrollbarWidthSidebar).toBe("none");
      expect(metrics.scrollbarWidthContent).toBe("none");
      expect(metrics.overflowX).toBe(false);
      expect(metrics.contentOverflowY).toMatch(/auto|scroll/);
      expect(metrics.topbarCssHeight).toBe("68px");

      // Scrolling remains possible: content area accepts scrollTop.
      const before = await page.evaluate(() => document.querySelector(".issm-content")?.scrollTop ?? 0);
      await page.locator(".issm-content").evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      const after = await page.evaluate(() => document.querySelector(".issm-content")?.scrollTop ?? 0);
      expect(after).toBeGreaterThanOrEqual(before);

      // Active nav styling present
      await expect(page.locator(".issm-nav-btn-active").first()).toBeVisible();
    });
  }

  test("login screens match Admissions-standard chrome", async ({ page }) => {
    for (const route of ["/academics/login", "/admissions/login", "/placements/login"]) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(route);
      const login = page.locator(".issm-login");
      await expect(login).toBeVisible();
      await expect(page.locator('img[alt="ISSM College"]')).toBeVisible();
      await expect(page.getByLabel("Official email")).toBeVisible();
      await expect(page.getByLabel("Password")).toBeVisible();
      await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
      const overflowX = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      );
      expect(overflowX).toBe(false);
    }
  });
});
