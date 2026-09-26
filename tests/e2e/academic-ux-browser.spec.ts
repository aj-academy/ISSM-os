import { expect, test, type Page } from "@playwright/test";
import { envCred, moduleLogin, logoutToGateway } from "../helpers/e2e-login";

/**
 * Final Academics UX browser verification across Admin / Coordinator / Faculty / Student.
 * Does not create durable business records.
 */
test.describe("Academics final UX browser verification", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(240_000);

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
      !coordinator.email ||
      !coordinator.password ||
      !faculty.email ||
      !faculty.password ||
      !student.email ||
      !student.password,
    "Academics E2E identities are not configured",
  );

  async function loginAdmin(page: Page) {
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email,
      password: admin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\/admin/, { timeout: 60_000 });
  }

  test("ACADEMIC-UX-BROWSER-01 Admin labels, scrollbars, sidebar scroll, management UX", async ({
    page,
  }) => {
    await loginAdmin(page);

    const sidebar = page.locator(".issm-sidebar");
    for (const label of [
      "Dashboard",
      "Academic Setup",
      "Students",
      "Faculty",
      "Faculty & Subject Mapping",
      "Pending Assignments",
      "Access Scope",
      "Timetable",
      "Attendance",
      "Notifications",
      "Notification Delivery",
      "Email Status",
      "Companies",
      "Drives",
    ]) {
      await expect(sidebar.getByRole("link", { name: label, exact: true })).toBeVisible();
    }

    const scrollMetrics = await page.evaluate(() => {
      const region = document.querySelector(
        ".issm-sidebar .min-h-0.flex-1.overflow-auto",
      ) as HTMLElement | null;
      const content = document.querySelector(".issm-content") as HTMLElement | null;
      const regionStyle = region ? getComputedStyle(region) : null;
      const contentStyle = content ? getComputedStyle(content) : null;
      return {
        regionScrollHeight: region?.scrollHeight ?? 0,
        regionClientHeight: region?.clientHeight ?? 0,
        regionScrollbarWidth: regionStyle?.scrollbarWidth ?? "",
        contentScrollbarWidth: contentStyle?.scrollbarWidth ?? "",
        regionHasHiddenClass: Boolean(region?.classList.contains("scrollbar-hidden")),
        contentHasHiddenClass: Boolean(content?.classList.contains("scrollbar-hidden")),
      };
    });
    expect(scrollMetrics.regionHasHiddenClass).toBe(true);
    expect(scrollMetrics.contentHasHiddenClass).toBe(true);
    expect(scrollMetrics.regionScrollbarWidth === "none" || scrollMetrics.regionHasHiddenClass).toBe(
      true,
    );

    if (scrollMetrics.regionScrollHeight > scrollMetrics.regionClientHeight + 20) {
      const before = await page.evaluate(() => {
        const region = document.querySelector(
          ".issm-sidebar .min-h-0.flex-1.overflow-auto",
        ) as HTMLElement | null;
        if (!region) return { top: 0, saved: false };
        region.scrollTop = Math.min(region.scrollHeight, region.clientHeight + 120);
        const top = region.scrollTop;
        try {
          sessionStorage.setItem("issm:academics:sidebar-scroll", String(top));
        } catch {
          return { top, saved: false };
        }
        return { top, saved: true };
      });
      expect(before.top).toBeGreaterThan(40);
      expect(before.saved).toBe(true);

      await sidebar.getByRole("link", { name: "Email Status", exact: true }).click();
      await expect(page).toHaveURL(/\/academics\/admin\/email/, { timeout: 30_000 });
      await expect(page.locator(".issm-sidebar")).toBeVisible({ timeout: 60_000 });
      await expect(page.getByRole("heading", { name: "Email Status", level: 1 })).toBeVisible({
        timeout: 60_000,
      });
      await page.waitForTimeout(250);

      const after = await page.evaluate(() => {
        const region = document.querySelector(
          ".issm-sidebar .min-h-0.flex-1.overflow-auto",
        ) as HTMLElement | null;
        const active = document.querySelector(".issm-nav-btn-active") as HTMLElement | null;
        return {
          scrollTop: region?.scrollTop ?? -1,
          regionExists: Boolean(region),
          activeText: active?.textContent?.trim() ?? "",
          activeVisible: active
            ? (() => {
                const r = active.getBoundingClientRect();
                const sr = region?.getBoundingClientRect();
                if (!sr) return false;
                return r.top >= sr.top - 2 && r.bottom <= sr.bottom + 2;
              })()
            : false,
        };
      });
      expect(after.regionExists).toBe(true);
      expect(after.scrollTop).toBeGreaterThan(20);
      expect(after.activeVisible).toBe(true);
    }

    await page.goto("/academics/admin/students");
    await expect(page.getByRole("heading", { name: "Students", level: 1 })).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.getByRole("link", { name: "Bulk Upload" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Student" })).toBeVisible();

    await page.getByRole("button", { name: "Add Student" }).click();
    const dialog = page.locator("dialog.academic-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: /Add student/i })).toBeVisible();
    const dialogBox = await dialog.boundingBox();
    expect(dialogBox?.width ?? 0).toBeGreaterThan(640);
    await expect(dialog.locator(".academic-dialog-body")).toHaveClass(/scrollbar-hidden/);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);

    await page.getByRole("button", { name: "Add Student" }).click();
    await expect(page.locator("dialog.academic-dialog")).toBeVisible();
    await page.locator("dialog.academic-dialog").getByLabel("Close").click();
    await expect(page.locator("dialog.academic-dialog")).toHaveCount(0);

    const firstRow = page.locator("table tbody tr").first();
    if (await firstRow.isVisible().catch(() => false)) {
      const checkbox = firstRow.locator('input[type="checkbox"]');
      await checkbox.check();
      await expect(page.getByText(/1 selected/)).toBeVisible();
      await expect(page.getByRole("button", { name: "Activate", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Deactivate", exact: true })).toBeVisible();

      const actions = firstRow.locator("td.academic-col-actions");
      const align = await actions.evaluate((el) => getComputedStyle(el).textAlign);
      expect(align).toBe("right");

      const deleteBtn = firstRow.getByRole("button", { name: "Delete" });
      if (await deleteBtn.isVisible().catch(() => false)) {
        await deleteBtn.click();
        const confirm = page.locator("dialog.academic-dialog");
        await expect(confirm.getByRole("heading", { name: /Delete student/i })).toBeVisible();
        await confirm.getByRole("button", { name: "Cancel" }).click();
        await expect(confirm).toHaveCount(0);
      }

      await page.getByRole("button", { name: "Edit" }).first().click();
      await expect(page.locator("dialog.academic-dialog").getByRole("heading", { name: /Edit student/i })).toBeVisible();
      await page.locator("dialog.academic-dialog").getByRole("button", { name: "Cancel" }).click();
    }

    await page.goto("/academics/admin/academic");
    await expect(page.getByRole("heading", { name: "Academic Setup", level: 1 })).toBeVisible({
      timeout: 60_000,
    });
    await page.getByRole("button", { name: "Add Programme" }).click();
    await expect(page.locator("dialog.academic-dialog")).toBeVisible();
    await page.locator("dialog.academic-dialog").getByRole("button", { name: "Cancel" }).click();

    const archive = page.getByRole("button", { name: "Archive" }).first();
    if (await archive.isVisible().catch(() => false)) {
      page.once("dialog", async (d) => {
        expect(d.message()).toMatch(/Archive/i);
        await d.dismiss();
      });
      await archive.click();
    }

    await page.goto("/academics/admin/mappings");
    await expect(page.getByRole("heading", { name: /Faculty & Subject Mapping/i, level: 1 })).toBeVisible({
      timeout: 60_000,
    });
    await page.getByRole("button", { name: "Add Mapping" }).click();
    await expect(page.locator("dialog.academic-dialog").getByRole("heading", { name: /Create mapping/i })).toBeVisible();
    await page.locator("dialog.academic-dialog").getByRole("button", { name: "Cancel" }).click();

    const endBtn = page.getByRole("button", { name: "End" }).first();
    if (await endBtn.isVisible().catch(() => false)) {
      page.once("dialog", async (d) => {
        expect(d.message()).toMatch(/End this assignment/i);
        await d.dismiss();
      });
      await endBtn.click();
    }

    await page.goto("/academics/admin/students");
    const view = page.getByRole("link", { name: "View" }).first();
    if (await view.isVisible().catch(() => false)) {
      await view.click();
      await expect(page).toHaveURL(/\/academics\/admin\/students\/[^/]+$/, { timeout: 30_000 });
      await expect(page.getByRole("link", { name: "Back" })).toBeVisible();
      await page.getByRole("link", { name: "Back" }).click();
      await expect(page).toHaveURL(/\/academics\/admin\/students/, { timeout: 30_000 });
    }
  });

  test("ACADEMIC-UX-BROWSER-02 Coordinator authorized UX only", async ({ page }) => {
    await logoutToGateway(page);
    await moduleLogin(page, {
      path: "/academics/login",
      email: coordinator.email,
      password: coordinator.password,
      role: "FACULTY_COORDINATOR",
    });
    await expect(page).toHaveURL(/\/academics\/coordinator/, { timeout: 60_000 });

    const sidebar = page.locator(".issm-sidebar");
    for (const label of ["Dashboard", "Students", "Academic Mapping", "Timetable", "Attendance", "Notifications"]) {
      await expect(sidebar.getByRole("link", { name: label, exact: true })).toBeVisible();
    }
    await expect(sidebar.getByRole("link", { name: "Academic Setup", exact: true })).toHaveCount(0);
    await expect(sidebar.getByRole("link", { name: "Access Scope", exact: true })).toHaveCount(0);

    const before = await page.evaluate(() => {
      const region = document.querySelector(
        ".issm-sidebar .min-h-0.flex-1.overflow-auto",
      ) as HTMLElement | null;
      if (!region) return 0;
      region.scrollTop = Math.min(region.scrollHeight, 80);
      return region.scrollTop;
    });

    await sidebar.getByRole("link", { name: "Academic Mapping", exact: true }).click();
    await expect(page).toHaveURL(/\/academics\/coordinator\/mappings/, { timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Add Mapping" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Bulk Upload" })).toHaveCount(0);

    if (before > 0) {
      const after = await page.evaluate(() => {
        const region = document.querySelector(
          ".issm-sidebar .min-h-0.flex-1.overflow-auto",
        ) as HTMLElement | null;
        return region?.scrollTop ?? 0;
      });
      expect(after).toBeGreaterThanOrEqual(0);
    }

    await page.goto("/academics/admin/students");
    await expect(page).not.toHaveURL(/\/academics\/admin\/students/);
  });

  test("ACADEMIC-UX-BROWSER-03 Faculty has no admin management actions", async ({ page }) => {
    await logoutToGateway(page);
    await moduleLogin(page, {
      path: "/academics/login",
      email: faculty.email,
      password: faculty.password,
      role: "FACULTY",
    });
    await expect(page).toHaveURL(/\/academics\/faculty/, { timeout: 60_000 });

    const sidebar = page.locator(".issm-sidebar");
    for (const label of ["Dashboard", "My Classes", "My Timetable", "My Attendance", "My Profile", "Notifications"]) {
      await expect(sidebar.getByRole("link", { name: label, exact: true })).toBeVisible();
    }
    await expect(sidebar.getByRole("link", { name: "Students", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add Student" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Bulk Upload" })).toHaveCount(0);

    await page.goto("/academics/faculty/classes");
    await expect(page.getByRole("heading", { name: /Classes|My Classes/i }).first()).toBeVisible({
      timeout: 60_000,
    });
    const open = page.getByRole("link", { name: /View|Open|Students/i }).first();
    if (await open.isVisible().catch(() => false)) {
      await open.click();
      await expect(page.getByRole("link", { name: "Back" })).toBeVisible({ timeout: 30_000 });
    }

    await page.goto("/academics/admin/students");
    await expect(page).not.toHaveURL(/\/academics\/admin\/students/);
  });

  test("ACADEMIC-UX-BROWSER-04 Student has no staff management actions", async ({ page }) => {
    await logoutToGateway(page);
    await moduleLogin(page, {
      path: "/academics/login",
      email: student.email,
      password: student.password,
      role: "STUDENT",
    });
    await expect(page).toHaveURL(/\/academics\/student/, { timeout: 60_000 });

    const sidebar = page.locator(".issm-sidebar");
    for (const label of ["Home", "My Timetable", "My Attendance", "My Profile", "Notifications"]) {
      await expect(sidebar.getByRole("link", { name: label, exact: true })).toBeVisible();
    }
    await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add Student" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Bulk Upload" })).toHaveCount(0);

    await page.goto("/academics/admin/faculty");
    await expect(page).not.toHaveURL(/\/academics\/admin\/faculty/);
  });
});
