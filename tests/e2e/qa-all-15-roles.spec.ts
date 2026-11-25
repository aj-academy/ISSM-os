import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { globalSuperAdminLogin, logoutToGateway, moduleLogin } from "../helpers/e2e-login";

function loadCanonicalQaIdentities() {
  const file = path.resolve(process.cwd(), ".env.qa-identities.local");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const eq = trimmed.indexOf("=");
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined && value) {
      process.env[key] = value;
    }
  }
}

loadCanonicalQaIdentities();

const ROLE_CASES = [
  {
    label: "Global Super Admin",
    prefix: "QA_GLOBAL_SUPER_ADMIN",
    mode: "gsa" as const,
    expectedUrl: /\/super-admin/,
  },
  {
    label: "Admissions Admin",
    prefix: "QA_ADMISSIONS_ADMIN",
    loginPath: "/admissions/login" as const,
    expectedUrl: /\/admissions/,
  },
  {
    label: "Admissions Manager",
    prefix: "QA_ADMISSIONS_MANAGER",
    loginPath: "/admissions/login" as const,
    expectedUrl: /\/admissions/,
  },
  {
    label: "Admissions Officer",
    prefix: "QA_ADMISSIONS_OFFICER",
    loginPath: "/admissions/login" as const,
    expectedUrl: /\/admissions/,
  },
  {
    label: "Admissions Counsellor",
    prefix: "QA_ADMISSIONS_COUNSELLOR",
    loginPath: "/admissions/login" as const,
    expectedUrl: /\/admissions/,
  },
  {
    label: "Application Reviewer",
    prefix: "QA_APPLICATION_REVIEWER",
    loginPath: "/admissions/login" as const,
    expectedUrl: /\/admissions/,
  },
  {
    label: "Interview Panel Member",
    prefix: "QA_PANEL_MEMBER",
    loginPath: "/admissions/login" as const,
    expectedUrl: /\/admissions/,
  },
  {
    label: "Academics Admin",
    prefix: "QA_ACADEMICS_ADMIN",
    loginPath: "/academics/login" as const,
    expectedUrl: /\/academics\/admin/,
    extraAllowedPath: "/academics/admin/students",
  },
  {
    label: "Faculty Coordinator",
    prefix: "QA_COORDINATOR",
    loginPath: "/academics/login" as const,
    expectedUrl: /\/academics\/coordinator/,
    deniedPath: "/academics/admin/students",
  },
  {
    label: "Faculty",
    prefix: "QA_FACULTY",
    loginPath: "/academics/login" as const,
    expectedUrl: /\/academics\/faculty|\/faculty/,
    deniedPath: "/academics/admin/students",
  },
  {
    label: "Class Teacher",
    prefix: "QA_CLASS_TEACHER",
    loginPath: "/academics/login" as const,
    expectedUrl: /\/academics\/faculty|\/faculty/,
    deniedPath: "/academics/admin/students",
  },
  {
    label: "Academics Student",
    prefix: "QA_ACADEMICS_STUDENT",
    loginPath: "/academics/login" as const,
    expectedUrl: /\/academics\/student|\/student/,
    deniedPath: "/academics/admin/students",
  },
  {
    label: "Placement Head / Admin",
    prefix: "QA_PLACEMENTS_ADMIN",
    loginPath: "/placements/login" as const,
    expectedUrl: /\/placements/,
    deniedPath: "/academics/admin/students",
  },
  {
    label: "Placement Coordinator",
    prefix: "QA_PLACEMENTS_COORDINATOR",
    loginPath: "/placements/login" as const,
    expectedUrl: /\/placements/,
    deniedPath: "/academics/admin/students",
  },
  {
    label: "Placements Student",
    prefix: "QA_PLACEMENTS_STUDENT",
    loginPath: "/placements/login" as const,
    expectedUrl: /\/placements/,
    deniedPath: "/academics/admin/students",
  },
];

test.describe("All 15 QA role logins and workflow isolation", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(300_000);

  test.skip(
    !process.env.QA_ACADEMICS_ADMIN_EMAIL || !process.env.QA_ACADEMICS_ADMIN_PASSWORD,
    "Canonical .env.qa-identities.local credentials not configured",
  );

  for (const roleCase of ROLE_CASES) {
    test(`logs in cleanly and enforces module permissions: ${roleCase.label}`, async ({ page }) => {
      const email = process.env[`${roleCase.prefix}_EMAIL`] ?? "";
      const password = process.env[`${roleCase.prefix}_PASSWORD`] ?? "";
      expect(email).toBeTruthy();
      expect(password).toBeTruthy();

      if (roleCase.mode === "gsa") {
        await globalSuperAdminLogin(page, email, password, "/super-admin/dashboard");
      } else {
        await moduleLogin(page, {
          path: roleCase.loginPath,
          email,
          password,
        });
      }

      await expect(page).toHaveURL(roleCase.expectedUrl, { timeout: 60_000 });
      await expect(page.locator("body")).toBeVisible();

      if (roleCase.extraAllowedPath) {
        await page.goto(roleCase.extraAllowedPath, { waitUntil: "domcontentloaded" });
        await expect(page).toHaveURL(new RegExp(roleCase.extraAllowedPath), { timeout: 45_000 });
      }

      if (roleCase.deniedPath) {
        await page.goto(roleCase.deniedPath, { waitUntil: "domcontentloaded" });
        await expect(page).not.toHaveURL(new RegExp(roleCase.deniedPath));
      }

      await logoutToGateway(page);
    });
  }
});
