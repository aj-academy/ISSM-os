import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { envCred, logoutToGateway, moduleLogin } from "../helpers/e2e-login";

/**
 * E4 Student Document Compliance browser acceptance (DEV only).
 * Requires applied compliance migration + DEV_ACADEMICS_* identities.
 */
test.describe("E4 Student Document Compliance browser acceptance", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(300_000);

  const admin = envCred(["DEV_ACADEMICS_ADMIN_EMAIL"], ["DEV_ACADEMICS_ADMIN_PASSWORD"]);
  const student = envCred(["DEV_ACADEMICS_STUDENT_EMAIL"], ["DEV_ACADEMICS_STUDENT_PASSWORD"]);

  test.skip(
    !admin.email || !admin.password || !student.email || !student.password,
    "DEV_ACADEMICS_ADMIN/STUDENT identities are not configured",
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

  async function loginStudent(page: Page) {
    await moduleLogin(page, {
      path: "/academics/login",
      email: student.email,
      password: student.password,
      role: "STUDENT",
    });
    await expect(page).toHaveURL(/\/academics\/student/, { timeout: 60_000 });
  }

  test("Admin creates requirement → Student uploads → Admin verifies", async ({ page }) => {
    const title = `E4 Client Cert ${Date.now()}`;
    const pdfPath = path.join(process.cwd(), "tmp-e4-upload.pdf");
    fs.writeFileSync(pdfPath, Buffer.from("%PDF-1.1\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n", "utf8"));

    await loginAdmin(page);
    await page.goto("/academics/admin/documents?tab=requirements");
    await expect(page.getByRole("heading", { name: /documents/i })).toBeVisible();
    await page.getByRole("button", { name: /create requirement/i }).click();
    await page.locator('form#requirement-form input[name="title"]').fill(title);
    await page
      .locator('form#requirement-form select[name="category"]')
      .selectOption("STUDENT_CERTIFICATE");
    await page
      .locator('form#requirement-form select[name="requirementLevel"]')
      .selectOption("REQUIRED")
      .catch(() => undefined);
    await page.getByRole("button", { name: /save requirement/i }).click();
    await expect(page.getByRole("cell", { name: title, exact: true })).toBeVisible({
      timeout: 30_000,
    });

    await logoutToGateway(page);
    await loginStudent(page);
    await page.goto("/academics/student/documents?tab=checklist");
    const studentRow = page.locator("tbody tr", { hasText: title }).first();
    await expect(studentRow).toBeVisible({ timeout: 60_000 });
    await studentRow.getByRole("button", { name: new RegExp(`Upload ${title}`, "i") }).click();
    await page.locator('input[type="file"]').setInputFiles(pdfPath);
    await page.getByRole("button", { name: /^upload$/i }).click();
    await expect(studentRow.getByText(/pending review/i)).toBeVisible({ timeout: 60_000 });

    await logoutToGateway(page);
    await loginAdmin(page);
    await page.goto("/academics/admin/documents?tab=queue");
    const queueRow = page.locator("tbody tr", { hasText: title }).first();
    await expect(queueRow).toBeVisible({ timeout: 60_000 });
    await queueRow.getByRole("button", { name: new RegExp(`Review ${title}`, "i") }).click();
    await page.getByRole("button", { name: /^verify$/i }).click();
    await expect(page.getByText(/verified/i).first()).toBeVisible({ timeout: 30_000 });

    await logoutToGateway(page);
    await loginStudent(page);
    await page.goto("/academics/student/documents?tab=checklist");
    await expect(
      page.locator("tbody tr", { hasText: title }).getByText(/verified/i).first(),
    ).toBeVisible({ timeout: 60_000 });

    fs.rmSync(pdfPath, { force: true });
  });

  test("Desktop / tablet / mobile checklist renders", async ({ page }) => {
    await loginStudent(page);
    for (const size of [
      { w: 1440, h: 900 },
      { w: 768, h: 1024 },
      { w: 390, h: 844 },
    ] as const) {
      await page.setViewportSize({ width: size.w, height: size.h });
      await page.goto("/academics/student/documents?tab=checklist");
      await expect(page.getByRole("heading", { name: /documents/i })).toBeVisible();
      await expect(page.getByRole("link", { name: /checklist/i })).toBeVisible();
    }
  });
});
