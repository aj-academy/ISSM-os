import { expect, test, type Page } from "@playwright/test";
import { firstEnv, globalSuperAdminLogin, moduleLogin } from "../helpers/e2e-login";

function gsaCreds() {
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
  return { email, password };
}

async function loginGsa(page: Page) {
  const { email, password } = gsaCreds();
  test.skip(!email || !password, "GSA credentials not configured");
  await globalSuperAdminLogin(page, email!, password!);
  await expect(page).toHaveURL(/\/super-admin\/dashboard/, { timeout: 45_000 });
}

async function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    const text = String(error);
    if (/favicon/i.test(text)) return;
    errors.push(text);
  });
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (/favicon|Download the React DevTools|404 \(Not Found\)/i.test(text)) return;
    if (/hydration|Minified React error #418/i.test(text)) {
      errors.push(`HYDRATION: ${text}`);
      return;
    }
    errors.push(text);
  });
  return () => errors;
}

test.describe("Super Admin final release golden walkthrough", () => {
  test.describe.configure({ mode: "serial" });

  test("desktop walkthrough across redesign destinations", async ({ page }) => {
    test.setTimeout(180_000);
    const getErrors = await collectErrors(page);
    await loginGsa(page);

    const stops: Array<{ path: string; assert: () => Promise<void> }> = [
      {
        path: "/super-admin/users",
        assert: async () => {
          await expect(page.getByRole("heading", { name: /Users/i }).first()).toBeVisible({
            timeout: 45_000,
          });
          await expect(page.getByRole("tab").first()).toBeVisible();
        },
      },
      {
        path: "/super-admin/data",
        assert: async () => {
          await expect(page.getByTestId("data-workspace-nav")).toBeVisible({ timeout: 45_000 });
        },
      },
      {
        path: "/super-admin/data/admissions",
        assert: async () => {
          await expect(page.getByRole("tab", { name: "Leads" })).toBeVisible({ timeout: 45_000 });
        },
      },
      {
        path: "/super-admin/data/academics?dataset=students",
        assert: async () => {
          await expect(page.getByRole("tab", { name: "Students" })).toBeVisible({
            timeout: 45_000,
          });
        },
      },
      {
        path: "/super-admin/data/placements?dataset=companies",
        assert: async () => {
          await expect(page.getByRole("tab", { name: "Companies" })).toBeVisible({
            timeout: 45_000,
          });
        },
      },
      {
        path: "/super-admin/roles",
        assert: async () => {
          await expect(page.getByRole("heading", { name: /Roles/i }).first()).toBeVisible({
            timeout: 45_000,
          });
        },
      },
      {
        path: "/super-admin/roles?tab=permissions",
        assert: async () => {
          await expect(page.getByText(/Permission Matrix|Matrix/i).first()).toBeVisible({
            timeout: 45_000,
          });
        },
      },
      {
        path: "/super-admin/roles?tab=modules",
        assert: async () => {
          await expect(page.getByText(/ACADEMICS|Academic/i).first()).toBeVisible({
            timeout: 45_000,
          });
        },
      },
      {
        path: "/super-admin/audit",
        assert: async () => {
          await expect(page.getByRole("heading", { name: /Audit Trail/i })).toBeVisible({
            timeout: 45_000,
          });
          await expect(page.getByRole("tab", { name: "Campus / Organization" })).toBeVisible();
        },
      },
      {
        path: "/super-admin/organization",
        assert: async () => {
          await expect(page.getByRole("heading", { name: /^Organization$/i })).toBeVisible({
            timeout: 45_000,
          });
          await expect(page.getByText(/\(institution\)/i).first()).toBeVisible();
        },
      },
      {
        path: "/super-admin/storage",
        assert: async () => {
          await expect(page.getByRole("heading", { name: /Storage/i }).first()).toBeVisible({
            timeout: 45_000,
          });
        },
      },
      {
        path: "/super-admin/data-protection/trash",
        assert: async () => {
          await expect(
            page.getByRole("heading", { name: /Trash|Deleted|Recovery/i }).first(),
          ).toBeVisible({ timeout: 45_000 });
        },
      },
    ];

    for (const stop of stops) {
      await page.goto(stop.path, { waitUntil: "domcontentloaded" });
      await stop.assert();
    }

    // Legacy redirects
    await page.goto("/super-admin/module-access", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/super-admin\/users/, { timeout: 20_000 });
    await page.goto("/super-admin/admins", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/category=module-admins/, { timeout: 20_000 });
    await page.goto("/super-admin/modules", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/super-admin\/roles\?tab=modules/, { timeout: 20_000 });
    await page.goto("/super-admin/permissions", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/super-admin\/roles\?tab=permissions/, { timeout: 20_000 });
    await page.goto("/super-admin/campuses", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/super-admin\/organization/, { timeout: 20_000 });

    // Nav must not expose merged standalone concepts as primary labels
    await page.goto("/super-admin/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("link", { name: "Module Access" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Module Administration" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^Campuses$/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Audit Trail" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Organization" })).toBeVisible();

    const errors = getErrors();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("mobile users/data/audit/organization remain usable", async ({ page }) => {
    test.setTimeout(90_000);
    await loginGsa(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/super-admin/users", { waitUntil: "domcontentloaded" });
    await expect(page.getByLabel(/Search/i).first()).toBeVisible({ timeout: 45_000 });
    await page.goto("/super-admin/data/admissions", { waitUntil: "domcontentloaded" });
    await expect(page.getByLabel("Search")).toBeVisible({ timeout: 45_000 });
    await page.goto("/super-admin/audit", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("tab", { name: "All" })).toBeVisible({ timeout: 45_000 });
    await page.goto("/super-admin/organization", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Campuses" })).toBeVisible({
      timeout: 45_000,
    });
  });

  test("non-GSA denied on redesign routes", async ({ page }) => {
    test.setTimeout(90_000);
    const email = firstEnv("DEV_ADMISSIONS_ADMIN_EMAIL", "E2E_ADMISSIONS_ADMIN_EMAIL");
    const password = firstEnv(
      "DEV_ADMISSIONS_ADMIN_PASSWORD",
      "E2E_ADMISSIONS_ADMIN_PASSWORD",
    );
    test.skip(!email || !password, "Non-GSA credentials not configured");
    await moduleLogin(page, {
      path: "/admissions/login",
      email: email!,
      password: password!,
      role: "ADMISSIONS_ADMIN",
    });
    await page.waitForURL(/\/admissions/, { timeout: 45_000 }).catch(() => undefined);

    for (const path of [
      "/super-admin/users",
      "/super-admin/data",
      "/super-admin/roles",
      "/super-admin/audit",
      "/super-admin/organization",
    ]) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(/unauthorized|login|admissions/i, { timeout: 20_000 });
      await expect(page.getByRole("heading", { name: /Users|Audit Trail|Organization/i })).toHaveCount(
        0,
      );
    }
  });
});
