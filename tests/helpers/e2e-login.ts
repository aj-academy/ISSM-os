import { expect, type Page } from "@playwright/test";

export type ModuleLoginPath =
  | "/login"
  | "/academics/login"
  | "/admissions/login"
  | "/placements/login";

/** Legacy selectable role codes — ignored by smart login; kept for call-site compatibility. */
export type ModuleLoginRole =
  | "MODULE_ADMIN"
  | "FACULTY_COORDINATOR"
  | "FACULTY"
  | "STUDENT"
  | "ADMISSIONS_ADMIN"
  | "ADMISSIONS_MANAGER"
  | "COUNSELLOR"
  | "APPLICATION_REVIEWER"
  | "PANEL_MEMBER"
  | "PLACEMENT_COORDINATOR";

/**
 * Smart login (email + password). Role argument is accepted for backward
 * compatibility with older specs but is never submitted — the server resolves
 * landing from verified grants only.
 */
export async function moduleLogin(
  page: Page,
  opts: {
    path: ModuleLoginPath;
    email: string;
    password: string;
    role?: ModuleLoginRole;
  },
) {
  await page.goto(opts.path);
  const emailField = page.getByLabel(/Official email|Email or username|Email/i).first();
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
  await page.getByRole("textbox", { name: /Email or username|Official email|Email/i }).fill(opts.email);
  await page.getByLabel("Password").fill(opts.password);
  await expect(page.getByLabel("Sign in as")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page
    .waitForURL((url) => !url.pathname.endsWith("/login"), { timeout: 45_000 })
    .catch(async () => {
      const alert = page.getByRole("alert");
      const message = (await alert.textContent().catch(() => null)) ?? "Sign-in did not leave the login page.";
      throw new Error(message);
    });
}

export async function globalSuperAdminLogin(
  page: Page,
  email: string,
  password: string,
  nextPath = "/super-admin/dashboard",
) {
  const next = encodeURIComponent(nextPath);
  await page.goto(`/super-admin/login?next=${next}`);
  await page.getByLabel("Official email").fill(email);
  await page.getByLabel("Password").fill(password);
  await expect(page.getByLabel("Sign in as")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/super-admin\/login(?:\?|$)/, { timeout: 45_000 });
}

export async function smartLogin(
  page: Page,
  opts: { email: string; password: string; next?: string },
) {
  const qs = opts.next ? `?next=${encodeURIComponent(opts.next)}` : "";
  await page.goto(`/login${qs}`);
  await page.getByLabel("Official email").fill(opts.email);
  await page.getByLabel("Password").fill(opts.password);
  await expect(page.getByLabel("Sign in as")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function logoutToGateway(page: Page) {
  // Prefer sidebar Sign out (Academics / Placement ops chrome); fall back to topbar.
  await page.keyboard.press("Escape").catch(() => undefined);
  const sidebarSignOut = page.locator(".issm-side-user").getByRole("button", { name: "Sign out" });
  const anySignOut = page.getByRole("button", { name: "Sign out" });
  const signOut = (await sidebarSignOut.count()) > 0 ? sidebarSignOut.first() : anySignOut.first();

  if (await signOut.isVisible().catch(() => false)) {
    try {
      await Promise.all([
        page.waitForURL((url) => {
          const path = url.pathname;
          return path === "/" || path === "/login" || path.endsWith("/login");
        }, { timeout: 20_000 }),
        signOut.click(),
      ]);
      return;
    } catch {
      // Next.js Dev overlay can flake server-action redirects; recover below.
    }
  }

  // Best-effort recovery so serial E2E suites can continue after a flaky sign-out.
  await page.context().clearCookies();
  await page.goto("/");
  await page.waitForURL((url) => {
    const path = url.pathname;
    return path === "/" || path.endsWith("/login");
  }, { timeout: 30_000 }).catch(() => undefined);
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
