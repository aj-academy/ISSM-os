import { expect, type Page } from "@playwright/test";

export type ModuleLoginPath = "/academics/login" | "/admissions/login" | "/placements/login";

/** Selectable role codes submitted as requestedRole (never authorization). */
export type ModuleLoginRole =
  | "MODULE_ADMIN"
  | "FACULTY_COORDINATOR"
  | "FACULTY"
  | "STUDENT"
  | "ADMISSIONS_ADMIN"
  | "PLACEMENT_COORDINATOR";

/**
 * Module login with explicit requested role. Defaults must not silently elevate.
 */
export async function moduleLogin(
  page: Page,
  opts: {
    path: ModuleLoginPath;
    email: string;
    password: string;
    role: ModuleLoginRole;
  },
) {
  await page.goto(opts.path);
  const emailField = page.getByLabel("Official email");
  if (!(await emailField.isVisible().catch(() => false))) {
    const signOut = page.getByRole("button", { name: "Sign out" });
    if (await signOut.isVisible().catch(() => false)) {
      await signOut.click();
      await expect(page.getByRole("heading", { name: "ISSM College OS" })).toBeVisible({
        timeout: 30_000,
      });
    }
    await page.goto(opts.path);
  }
  await page.getByLabel("Official email").fill(opts.email);
  await page.getByLabel("Password").fill(opts.password);
  await page.getByLabel("Sign in as").selectOption(opts.role);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function globalSuperAdminLogin(page: Page, email: string, password: string) {
  await page.goto("/super-admin/login");
  await page.getByLabel("Official email").fill(email);
  await page.getByLabel("Password").fill(password);
  await expect(page.getByLabel("Sign in as")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function logoutToGateway(page: Page) {
  const signOut = page.getByRole("button", { name: "Sign out" });
  if (await signOut.isVisible().catch(() => false)) {
    await Promise.all([
      page.waitForURL((url) => {
        const path = url.pathname;
        return path === "/" || path === "/academics/login" || path.endsWith("/login");
      }, { timeout: 30_000 }),
      signOut.click({ force: true }),
    ]);
  }
}

export function firstEnv(...keys: string[]) {
  for (const key of keys) {
    const value = process.env[key];
    if (value && value.length > 0) return value;
  }
  return "";
}

export function envCred(emailKeys: string[], passwordKeys: string[]) {
  return {
    email: firstEnv(...emailKeys),
    password: firstEnv(...passwordKeys),
  };
}
