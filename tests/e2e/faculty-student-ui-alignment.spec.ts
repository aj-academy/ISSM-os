import { expect, test } from "@playwright/test";
import { envCred, moduleLogin, logoutToGateway } from "../helpers/e2e-login";

test.describe("Faculty + Student shell parity with Academic Admin", () => {
  test.setTimeout(240_000);

  const admin = envCred(
    ["DEV_ACADEMICS_ADMIN_EMAIL", "DEV_GSA_EMAIL", "SECURITY_E2E_GSA_EMAIL"],
    ["DEV_ACADEMICS_ADMIN_PASSWORD", "DEV_GSA_PASSWORD", "SECURITY_E2E_GSA_PASSWORD"],
  );
  const faculty = envCred(
    ["DEV_ACADEMICS_FACULTY_EMAIL", "SECURITY_E2E_FACULTY_A_EMAIL", "E2E_FACULTY_A_EMAIL"],
    ["DEV_ACADEMICS_FACULTY_PASSWORD", "SECURITY_E2E_FACULTY_A_PASSWORD", "E2E_FACULTY_A_PASSWORD"],
  );
  const student = envCred(
    ["DEV_ACADEMICS_STUDENT_EMAIL", "SECURITY_E2E_STUDENT_A_EMAIL", "E2E_STUDENT_A_EMAIL"],
    ["DEV_ACADEMICS_STUDENT_PASSWORD", "SECURITY_E2E_STUDENT_A_PASSWORD", "E2E_STUDENT_A_PASSWORD"],
  );

  test.skip(
    !admin.email ||
      !admin.password ||
      !faculty.email ||
      !faculty.password ||
      !student.email ||
      !student.password,
    "Identities not configured",
  );

  async function captureShell(page: import("@playwright/test").Page) {
    return page.evaluate(() => {
      const sidebar = document.querySelector(".issm-sidebar") as HTMLElement | null;
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      const brand = document.querySelector(".issm-brand");
      const cs = content ? getComputedStyle(content) : null;
      const navIconSlots = Array.from(document.querySelectorAll(".issm-nav-btn .issm-nav-ico"));
      const navIcons = navIconSlots.map((el) => el.textContent?.trim() ?? "");
      const navHasLucide = navIconSlots.every((el) => Boolean(el.querySelector("svg")));
      return {
        sidebarWidth: sidebar?.getBoundingClientRect().width ?? 0,
        contentPadding: cs
          ? `${cs.paddingTop} ${cs.paddingRight} ${cs.paddingBottom} ${cs.paddingLeft}`
          : "",
        contentFont: cs?.fontSize ?? "",
        logoOnly: Boolean(brand?.classList.contains("issm-brand-logo-only")),
        hasTopbar: Boolean(document.querySelector("header.issm-topbar")),
        hasSidebarSignOut: Boolean(
          document.querySelector(".issm-side-user")?.textContent?.includes("Sign out"),
        ),
        roleLabel: document.querySelector(".issm-side-user small")?.textContent?.trim() ?? "",
        navIcons,
        navHasLucide,
      };
    });
  }

  test("FACULTY+STUDENT visual shell matches Admin", async ({ page }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email,
      password: admin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\/admin/, { timeout: 60_000 });
    await page.goto("/academics/admin/students");
    await expect(page.locator(".issm-shell-academics")).toBeVisible({ timeout: 30_000 });
    const adminMetrics = await captureShell(page);

    await logoutToGateway(page);
    await page.goto("/academics/login");

    await moduleLogin(page, {
      path: "/academics/login",
      email: faculty.email,
      password: faculty.password,
      role: "FACULTY",
    });
    await expect(page).toHaveURL(/\/academics\/faculty/, { timeout: 60_000 });
    await page.goto("/academics/faculty/classes");
    await expect(page.locator(".issm-shell-academics")).toBeVisible({ timeout: 30_000 });
    const facultyMetrics = await captureShell(page);

    expect(Math.round(facultyMetrics.sidebarWidth)).toBe(Math.round(adminMetrics.sidebarWidth));
    expect(facultyMetrics.contentPadding).toBe(adminMetrics.contentPadding);
    expect(facultyMetrics.contentFont).toBe("13px");
    expect(facultyMetrics.logoOnly).toBe(true);
    expect(facultyMetrics.hasTopbar).toBe(false);
    expect(facultyMetrics.hasSidebarSignOut).toBe(true);
    expect(facultyMetrics.roleLabel).toBe("Faculty");
    expect(facultyMetrics.navHasLucide || facultyMetrics.navIcons.every((icon) => icon && icon !== "•")).toBe(
      true,
    );

    const facultyTable = page.locator(".academic-table").first();
    if (await facultyTable.count()) {
      const bodySize = await facultyTable
        .locator("tbody td")
        .first()
        .evaluate((el) => getComputedStyle(el).fontSize);
      expect(bodySize).toBe("13px");
    }

    await logoutToGateway(page);
    await page.goto("/academics/login");

    await moduleLogin(page, {
      path: "/academics/login",
      email: student.email,
      password: student.password,
      role: "STUDENT",
    });
    await expect(page).toHaveURL(/\/academics\/student/, { timeout: 60_000 });
    await page.goto("/academics/student/profile");
    await expect(page.locator(".issm-shell-academics")).toBeVisible({ timeout: 30_000 });
    const studentMetrics = await captureShell(page);

    expect(Math.round(studentMetrics.sidebarWidth)).toBe(Math.round(adminMetrics.sidebarWidth));
    expect(studentMetrics.contentPadding).toBe(adminMetrics.contentPadding);
    expect(studentMetrics.contentFont).toBe("13px");
    expect(studentMetrics.logoOnly).toBe(true);
    expect(studentMetrics.hasTopbar).toBe(false);
    expect(studentMetrics.hasSidebarSignOut).toBe(true);
    expect(studentMetrics.roleLabel).toBe("Student");
    expect(studentMetrics.navHasLucide || studentMetrics.navIcons.every((icon) => icon && icon !== "•")).toBe(
      true,
    );
  });
});
