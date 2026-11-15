import { expect, test, type Page } from "@playwright/test";

const LOGIN_SURFACES = [
  { path: "/login", emailLabel: "Email or username" },
  { path: "/academics/login", emailLabel: "Email or username" },
  { path: "/admissions/login", emailLabel: "Email or username" },
  { path: "/placements/login", emailLabel: "Email or username" },
  { path: "/super-admin/login", emailLabel: "Official email" },
  { path: "/vendor/login", emailLabel: "Email or username" },
] as const;

async function assertNoLegacySelector(page: Page) {
  await expect(page.getByText("Choose an authorized module to continue.")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Enter Academics" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Enter Admissions" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Enter Placements" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Back to Module Selection" })).toHaveCount(0);
}

async function assertNoOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(1);
}

test.describe("legacy login selector stays retired", () => {
  test.describe.configure({ timeout: 120_000 });
  test("invalid credentials stay on each login surface", async ({ page }) => {
    for (const surface of LOGIN_SURFACES) {
      await page.goto(surface.path, { waitUntil: "domcontentloaded" });
      await page.getByLabel(surface.emailLabel).fill("nobody-invalid@example.com");
      await page.getByLabel("Password").fill("not-a-real-password");
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByRole("alert")).toBeVisible({ timeout: 30_000 });
      await expect(page).toHaveURL(new RegExp(surface.path.replace(/\//g, "\\/")));
      await assertNoLegacySelector(page);
    }
  });

  test("missing sessions use the current module login", async ({ page }) => {
    const cases = [
      ["/academics/admin/timetable", /\/academics\/login/, "/academics/admin/timetable"],
      ["/admissions/dashboard", /\/admissions\/login/, "/admissions/dashboard"],
      ["/placements/dashboard", /\/placements\/login/, "/placements/dashboard"],
      ["/faculty/documents", /\/academics\/login/, "/academics/faculty/documents"],
      ["/student/timetable", /\/academics\/login/, "/academics/student/timetable"],
      ["/super-admin/dashboard", /\/super-admin\/login/, "/super-admin/dashboard"],
      ["/vendor/dashboard", /\/vendor\/login/, "/vendor/dashboard"],
    ] as const;
    for (const [path, login, returnPath] of cases) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(login, { timeout: 30_000 });
      const next = new URL(page.url()).searchParams.get("next") ?? "";
      expect(next.startsWith(returnPath)).toBeTruthy();
      expect(next.startsWith("//")).toBeFalsy();
      await assertNoLegacySelector(page);
    }
  });

  test("access denied, not found, and the public home do not show the module chooser", async ({ page }) => {
    await page.goto("/unauthorized", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Back" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
    await assertNoLegacySelector(page);

    await page.goto("/modules/denied?module=ADMISSIONS", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /You do not have access to this ISSM module/i })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
    await assertNoLegacySelector(page);

    await page.goto("/this-route-does-not-exist", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await assertNoLegacySelector(page);

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
    await assertNoLegacySelector(page);
  });

  test("an invalid return URL does not leave the login page", async ({ page }) => {
    await page.goto("/login?next=https://evil.example/phish", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/login/);
    await page.getByLabel("Email or username").fill("nobody-invalid@example.com");
    await page.getByLabel("Password").fill("not-a-real-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/127\.0\.0\.1:3000\/login/);
    await expect(page.locator("input[name='next']")).toHaveValue("");
    await assertNoLegacySelector(page);
  });

  test("missing sessions preserve safe query context and strip secrets from next", async ({ page }) => {
    await page.goto("/academics/admin/timetable?week=2026-11-13&token=secret-value", {
      waitUntil: "domcontentloaded",
    });
    await expect(page).toHaveURL(/\/academics\/login/, { timeout: 30_000 });
    const next = new URL(page.url()).searchParams.get("next") ?? "";
    expect(next).toContain("/academics/admin/timetable");
    expect(next).toContain("week=2026-11-13");
    expect(next).not.toContain("token=");
    expect(next).not.toContain("secret-value");
    await expect(page.locator("input[name='next']")).toHaveValue(next);
    await assertNoLegacySelector(page);
  });

  for (const width of [390, 1366] as const) {
    test(`error screens fit viewport ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/unauthorized", { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
      await assertNoLegacySelector(page);
      await assertNoOverflow(page);

      await page.goto("/academics/login", { waitUntil: "domcontentloaded" });
      await page.getByLabel("Email or username").fill("nobody-invalid@example.com");
      await page.getByLabel("Password").fill("not-a-real-password");
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByRole("alert")).toBeVisible({ timeout: 30_000 });
      await assertNoLegacySelector(page);
      await assertNoOverflow(page);
    });
  }
});
