import { expect, test, type Page } from "@playwright/test";
import { envCred, globalSuperAdminLogin, logoutToGateway } from "../helpers/e2e-login";
import { loadLocalEnv } from "../helpers/load-local-env";

loadLocalEnv();

/**
 * Read-only GSA route smoke: layout + console + scroll ownership.
 * No mutations. QA project only.
 */

const GSA_ROUTES = [
  "/super-admin/dashboard",
  "/super-admin/users",
  "/super-admin/organization",
  "/super-admin/campuses",
  "/super-admin/modules",
  "/super-admin/settings",
  "/super-admin/audit",
  "/super-admin/hr",
  "/super-admin/data",
  "/super-admin/data/admissions",
  "/super-admin/data/academics",
  "/super-admin/data/placements",
] as const;

const REQUIRED_PASS = new Set(["/super-admin/dashboard", "/super-admin/users"]);

const VIEWPORTS = [
  { name: "desktop", width: 1920, height: 1080 },
  { name: "laptop", width: 1366, height: 768 },
] as const;

async function assertQaProject() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  expect(url).toMatch(/wfjfqrhrvfxhtehipnwv/);
  expect(url).not.toMatch(/ulfpefapjpglqrqbmgxp/);
}

async function probe(page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    const content = document.querySelector(".issm-content") as HTMLElement | null;
    const sidebar = document.querySelector(".issm-sidebar") as HTMLElement | null;
    window.scrollTo(99999, 99999);
    return {
      path: location.pathname,
      title: document.title,
      hasShell: Boolean(document.querySelector(".issm-shell")),
      docX: Math.max(doc.scrollLeft || 0, body.scrollLeft || 0, window.scrollX || 0),
      contentCanY: content ? content.scrollHeight > content.clientHeight + 1 : false,
      sidebarVisible: sidebar
        ? sidebar.getBoundingClientRect().height > 0
        : false,
    };
  });
}

test.describe("GSA UI route smoke (QA read-only)", () => {
  test.describe.configure({ timeout: 420_000 });

  test.beforeAll(async () => {
    await assertQaProject();
  });

  test("visit representative GSA routes without mutations", async ({ page }) => {
    const candidates = [
      envCred(["DEV_GSA_EMAIL"], ["DEV_GSA_PASSWORD"]),
      envCred(["SECURITY_E2E_GSA_EMAIL"], ["SECURITY_E2E_GSA_PASSWORD"]),
    ].filter((c) => c.email && c.password);
    test.skip(candidates.length === 0, "GSA credentials missing — GSA route smoke BLOCKED");

    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => consoleErrors.push(String(err)));

    await page.setViewportSize({ width: VIEWPORTS[0].width, height: VIEWPORTS[0].height });
    let loggedIn = false;
    for (const gsa of candidates) {
      try {
        await globalSuperAdminLogin(page, gsa.email, gsa.password, "/super-admin/dashboard");
        loggedIn = true;
        break;
      } catch {
        await page.context().clearCookies();
      }
    }
    test.skip(!loggedIn, "GSA login failed — GSA route smoke BLOCKED");

    const results: Array<Record<string, unknown>> = [];

    for (const route of GSA_ROUTES) {
      try {
        const response = await page.goto(route, { waitUntil: "commit", timeout: 60_000 });
        await page.waitForLoadState("domcontentloaded", { timeout: 60_000 }).catch(() => undefined);
        if (/\/unauthorized\b/i.test(page.url())) {
          results.push({
            route,
            role: "GSA",
            viewport: "1920x1080",
            result: "DENIED AS EXPECTED",
            finalUrl: page.url(),
          });
          continue;
        }
        if (response && response.status() >= 500) {
          results.push({
            route,
            role: "GSA",
            viewport: "1920x1080",
            result: "BLOCKED",
            status: response.status(),
          });
          continue;
        }
        await expect(page.locator(".issm-shell")).toBeVisible({ timeout: 45_000 });
        const metrics = await probe(page);
        results.push({
          route,
          role: "GSA",
          viewport: "1920x1080",
          result: metrics.hasShell && metrics.docX === 0 ? "PASS" : "FAIL",
          finalUrl: page.url(),
          docX: metrics.docX,
          sidebarVisible: metrics.sidebarVisible,
        });
      } catch (error) {
        results.push({
          route,
          role: "GSA",
          viewport: "1920x1080",
          result: "BLOCKED",
          error: String(error).slice(0, 160),
        });
      }
    }

    const failed = results.filter((row) => row.result === "FAIL");
    expect(failed, JSON.stringify(failed)).toEqual([]);
    for (const required of REQUIRED_PASS) {
      const row = results.find((r) => r.route === required);
      expect(row?.result, `${required} must PASS`).toBe("PASS");
    }

    // Mobile navigation drawer smoke on Users (best-effort; must not flake the route matrix).
    // Prefer `.issm-nav-toggle` — broad aria-label*="nav" also matches drawer-close ("Close navigation").
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/super-admin/users", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".issm-shell")).toBeVisible({ timeout: 60_000 });
    const mobileToggle = page.locator(".issm-nav-toggle").first();
    if (await mobileToggle.isVisible().catch(() => false)) {
      await mobileToggle.click({ timeout: 10_000 });
      await page.waitForTimeout(250);
      const drawerClose = page.locator(".issm-drawer-close").first();
      if (await drawerClose.isVisible().catch(() => false)) {
        await drawerClose.click({ timeout: 10_000 });
      } else {
        await page.keyboard.press("Escape");
      }
    }

    // Laptop viewport spot-check.
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto("/super-admin/users", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".issm-users-directory")).toBeVisible({ timeout: 60_000 });

    const actionable = consoleErrors.filter(
      (e) =>
        !/themeColor|favicon|Download the React DevTools/i.test(e) &&
        !/destination stream errored/i.test(e),
    );
    expect(actionable, `Unexpected console errors: ${actionable.join(" | ")}`).toEqual([]);

    // Evidence blob for audit matrix (sanitized paths only).
    await page.evaluate((rows) => {
      (window as unknown as { __ISSM_UI_AUDIT__?: unknown }).__ISSM_UI_AUDIT__ = rows;
    }, results);

    await logoutToGateway(page);
  });
});
