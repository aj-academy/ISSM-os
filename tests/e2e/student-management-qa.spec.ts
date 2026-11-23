import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { envCred, logoutToGateway, moduleLogin } from "../helpers/e2e-login";

function loadQaLoginEnv() {
  for (const filename of [".env.qa-academics-login.local", ".env.qa-role-logins.local"]) {
    const file = path.resolve(process.cwd(), filename);
    if (!existsSync(file)) continue;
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
}

loadQaLoginEnv();

test.describe("Student management full enhancement QA verification", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(240_000);

  const admin = envCred(
    ["QA_ACADEMICS_ADMIN_EMAIL", "DEV_ACADEMICS_ADMIN_EMAIL", "DEV_GSA_EMAIL"],
    ["QA_ACADEMICS_ADMIN_PASSWORD", "DEV_ACADEMICS_ADMIN_PASSWORD", "DEV_GSA_PASSWORD"],
  );
  const studentUser = envCred(
    ["QA_ACADEMICS_STUDENT_EMAIL", "DEV_ACADEMICS_STUDENT_EMAIL"],
    ["QA_ACADEMICS_STUDENT_PASSWORD", "DEV_ACADEMICS_STUDENT_PASSWORD"],
  );

  test.skip(!admin.email || !admin.password, "Academics Admin QA credentials are not configured");

  test("View, Edit (Basic/Academic/Documents), Academic Record, Documents action, and mobile layout", async ({
    page,
  }) => {
    await moduleLogin(page, {
      path: "/academics/login",
      email: admin.email,
      password: admin.password,
      role: "MODULE_ADMIN",
    });
    await expect(page).toHaveURL(/\/academics\/admin/, { timeout: 60_000 });

    await page.goto("/academics/admin/students", { waitUntil: "domcontentloaded" });
    const rows = page.locator("tbody tr");
    await expect(rows.first()).toBeVisible({ timeout: 60_000 });

    // 1. View Student modal -> all 8 sections + full profile route
    await rows.first().locator('[data-action="VIEW"]').click();
    const dialog = page.locator("dialog[open]");
    await expect(dialog).toBeVisible({ timeout: 30_000 });

    for (const tabLabel of [
      "Overview",
      "Academic Details",
      "Attendance",
      "Assessments & Results",
      "Documents",
      "Admissions",
      "Activity",
      "Placements",
    ]) {
      const tab = dialog.getByRole("tab", { name: tabLabel, exact: true });
      await expect(tab).toBeVisible({ timeout: 45_000 });
      await tab.click();
    }

    // Open Full Page from View Student modal
    const fullPageHref = await dialog.getByRole("link", { name: "Open Full Page" }).getAttribute("href");
    expect(fullPageHref).toMatch(/\/academics\/admin\/students\/[0-9a-f-]+$/);
    await dialog.getByRole("link", { name: "Open Full Page" }).click();
    await expect(page).toHaveURL(/\/academics\/admin\/students\/[0-9a-f-]+$/, { timeout: 30_000 });
    await expect(page.getByRole("tab", { name: "Overview", exact: true })).toBeVisible({
      timeout: 30_000,
    });

    // 2. Navigate to Full Academic Record page
    await page.getByRole("link", { name: "Academic Record", exact: true }).click();
    await expect(page).toHaveURL(/\/academics\/admin\/students\/[0-9a-f-]+\/academic$/, {
      timeout: 30_000,
    });
    await expect(page.getByText(/Academic Record —/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/Overall Attendance/)).toBeVisible();

    // 3. Back to Students list -> Academic Record modal
    await page.goto("/academics/admin/students", { waitUntil: "domcontentloaded" });
    await expect(rows.first()).toBeVisible({ timeout: 60_000 });
    await rows.first().locator('[data-action="ACADEMIC"]').click();
    await expect(dialog).toBeVisible({ timeout: 45_000 });
    await expect(dialog.getByText("Overall Attendance")).toBeVisible({ timeout: 45_000 });
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();

    // 4. Edit Student -> confirm "Edit record?" prompt -> 3 interactive tabs (Basic, Academic, Documents)
    await rows.first().locator('[data-action="EDIT"]').click();
    const editConfirm = page.getByRole("alertdialog", { name: "Edit record?" });
    if (await editConfirm.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await editConfirm.getByRole("button", { name: "Continue" }).click();
    }
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await expect(dialog.getByRole("tab", { name: "1. Basic Information" })).toBeVisible({
      timeout: 60_000,
    });
    await expect(dialog.locator('input[name="registerNumber"]')).toHaveAttribute("readonly", "");
    await expect(dialog.locator('input[name="officialEmail"]')).toHaveAttribute("readonly", "");
    await expect(dialog.locator('input[name="fullName"]')).toBeEditable();

    await dialog.getByRole("tab", { name: "2. Academic Information" }).click();
    await expect(dialog.getByText("Current Academic Enrolment")).toBeVisible();
    await expect(dialog.getByText(/Assigned Subjects \/ Courses/)).toBeVisible();
    await expect(dialog.locator('select[name="programmeId"]')).toBeVisible();

    await dialog.getByRole("tab", { name: /3\. Documents/ }).click();
    await expect(dialog.getByText(/^Academic Documents \(/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Upload Document" })).toBeVisible();
    await expect(dialog.getByText(/Required Compliance Submissions/)).toBeVisible();

    await dialog.getByRole("button", { name: "Close" }).first().click();
    await expect(dialog).toBeHidden();

    // 5. Direct Documents action opens Edit dialog on Tab 3
    await rows.first().locator('[data-action="DOCUMENTS"]').click();
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await expect(dialog.getByRole("tab", { name: /3\. Documents/ })).toHaveAttribute(
      "aria-selected",
      "true",
      { timeout: 60_000 },
    );
    await dialog.getByRole("button", { name: "Close" }).first().click();

    // 6. Mobile layout verification (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/academics/admin/students", { waitUntil: "domcontentloaded" });
    await expect(rows.first()).toBeVisible({ timeout: 60_000 });
    const hasDocOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2,
    );
    expect(hasDocOverflow).toBe(false);

    // 7. Unauthorized access denial check (student cannot access admin student management)
    if (studentUser.email && studentUser.password) {
      await logoutToGateway(page);
      await moduleLogin(page, {
        path: "/academics/login",
        email: studentUser.email,
        password: studentUser.password,
        role: "STUDENT",
      });
      await expect(page).toHaveURL(/\/academics\/student|\/student/, { timeout: 60_000 });
      await page.goto("/academics/admin/students", { waitUntil: "domcontentloaded" });
      await expect(page).not.toHaveURL(/\/academics\/admin\/students/);
    }
  });
});
