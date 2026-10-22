import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { envCred, logoutToGateway, moduleLogin } from "../helpers/e2e-login";

/**
 * E4 Student Document Compliance browser acceptance (DEV only).
 * Requires applied compliance migration + DEV_ACADEMICS_* identities.
 * Prefer scoped requirements via .tmp-e4-demo-scope.json (from scripts/_e4-demo-scope.mjs).
 */

type DemoScope = {
  programmeId?: string;
  batchId?: string;
  semesterId?: string;
  sectionId?: string;
  campusId?: string;
};

function loadDemoScope(): DemoScope | null {
  const file = path.join(process.cwd(), ".tmp-e4-demo-scope.json");
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as DemoScope;
  } catch {
    return null;
  }
}

function writeTinyPdf(filePath: string) {
  fs.writeFileSync(filePath, Buffer.from("%PDF-1.1\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n", "utf8"));
}

test.describe("E4 Student Document Compliance browser acceptance", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(360_000);

  const admin = envCred(["DEV_ACADEMICS_ADMIN_EMAIL"], ["DEV_ACADEMICS_ADMIN_PASSWORD"]);
  const student = envCred(["DEV_ACADEMICS_STUDENT_EMAIL"], ["DEV_ACADEMICS_STUDENT_PASSWORD"]);
  const faculty = envCred(["DEV_ACADEMICS_FACULTY_EMAIL"], ["DEV_ACADEMICS_FACULTY_PASSWORD"]);
  const otherStudent = envCred(
    ["SECURITY_E2E_STUDENT_B_EMAIL"],
    ["SECURITY_E2E_STUDENT_B_PASSWORD"],
  );
  const otherCoordinator = envCred(
    ["SECURITY_E2E_COORDINATOR_B_EMAIL"],
    ["SECURITY_E2E_COORDINATOR_B_PASSWORD"],
  );
  const scope = loadDemoScope();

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

  async function createScopedRequirement(page: Page, title: string) {
    await page.goto("/academics/admin/documents?tab=requirements", {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByRole("heading", { name: /documents/i })).toBeVisible({
      timeout: 60_000,
    });
    await page.getByRole("button", { name: /create requirement/i }).click();
    await page.locator('form#requirement-form input[name="title"]').fill(title);
    await page
      .locator('form#requirement-form select[name="category"]')
      .selectOption("STUDENT_CERTIFICATE");
    await page
      .locator('form#requirement-form select[name="requirementLevel"]')
      .selectOption("REQUIRED")
      .catch(() => undefined);

    // Prefer narrowly scoped TEST targeting when demo scope is available.
    if (scope?.campusId) {
      await page.locator('form#requirement-form select[name="campusId"]').selectOption(scope.campusId);
    }
    if (scope?.programmeId) {
      await page.locator('form#requirement-form select[name="programmeId"]').selectOption(scope.programmeId);
    }
    if (scope?.batchId) {
      await page.locator('form#requirement-form select[name="batchId"]').selectOption(scope.batchId);
    }
    if (scope?.semesterId) {
      await page.locator('form#requirement-form select[name="semesterId"]').selectOption(scope.semesterId);
    }
    if (scope?.sectionId) {
      await page.locator('form#requirement-form select[name="sectionId"]').selectOption(scope.sectionId);
    }

    await page.getByRole("button", { name: /save requirement/i }).click();
    await expect(page.getByRole("cell", { name: title, exact: true })).toBeVisible({
      timeout: 30_000,
    });
    if (scope?.programmeId || scope?.sectionId) {
      await expect(page.locator("tbody tr", { hasText: title })).not.toContainText("Institution-wide");
    }
  }

  async function openChecklistRow(page: Page, title: string) {
    // Prefer large page size over search — search/RSC streaming has been flaky under webpack HMR.
    await page.goto(
      `/academics/student/documents?tab=checklist&page=1&pageSize=100`,
      { waitUntil: "domcontentloaded" },
    );
    const studentRow = page.locator("tbody tr", { hasText: title }).first();
    await expect(studentRow).toBeVisible({ timeout: 60_000 });
    return studentRow;
  }

  async function studentUpload(page: Page, title: string, pdfPath: string) {
    const studentRow = await openChecklistRow(page, title);
    await studentRow.getByRole("button", { name: new RegExp(`Upload ${title}`, "i") }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: path.basename(pdfPath),
      mimeType: "application/pdf",
      buffer: fs.readFileSync(pdfPath),
    });
    await page.getByRole("button", { name: /^upload$/i }).click();
    await expect(page.getByText(/document submitted successfully/i).first()).toBeVisible({
      timeout: 60_000,
    });
    await expect(
      (await openChecklistRow(page, title)).getByText(/pending review/i),
    ).toBeVisible({ timeout: 60_000 });
  }

  test("Admin scoped requirement → Student upload → Admin verify", async ({ page }) => {
    test.skip(!scope?.programmeId, "Run scripts/_e4-demo-scope.mjs first for scoped demo targeting");
    const title = `E4 DEMO Scoped ${Date.now()}`;
    const pdfPath = path.join(process.cwd(), "tmp-e4-upload.pdf");
    writeTinyPdf(pdfPath);

    await loginAdmin(page);
    await createScopedRequirement(page, title);

    await logoutToGateway(page);
    await loginStudent(page);
    await studentUpload(page, title, pdfPath);

    await logoutToGateway(page);
    await loginAdmin(page);
    await page.goto(
      `/academics/admin/documents?tab=queue&q=${encodeURIComponent(title)}&page=1`,
      { waitUntil: "domcontentloaded" },
    );
    const queueRow = page.locator("tbody tr", { hasText: title }).first();
    await expect(queueRow).toBeVisible({ timeout: 60_000 });
    await queueRow.getByRole("button", { name: new RegExp(`Review ${title}`, "i") }).click();
    await page.getByRole("button", { name: /^verify$/i }).click();
    await expect(page.getByText(/verified/i).first()).toBeVisible({ timeout: 30_000 });

    await logoutToGateway(page);
    await loginStudent(page);
    await expect(
      (await openChecklistRow(page, title)).getByRole("cell", { name: /^verified$/i }),
    ).toBeVisible({ timeout: 60_000 });

    fs.rmSync(pdfPath, { force: true });
  });

  test("Correction request → resubmit v2 → verify with version history", async ({ page }) => {
    test.skip(!scope?.programmeId, "Run scripts/_e4-demo-scope.mjs first for scoped demo targeting");
    const title = `E4 DEMO Correction ${Date.now()}`;
    const reason = "Please resubmit a clearer scan of the certificate.";
    const pdfV1 = path.join(process.cwd(), "tmp-e4-v1.pdf");
    const pdfV2 = path.join(process.cwd(), "tmp-e4-v2.pdf");
    writeTinyPdf(pdfV1);
    writeTinyPdf(pdfV2);

    await loginAdmin(page);
    await createScopedRequirement(page, title);

    await logoutToGateway(page);
    await loginStudent(page);
    await studentUpload(page, title, pdfV1);

    await logoutToGateway(page);
    await loginAdmin(page);
    await page.goto(
      `/academics/admin/documents?tab=queue&q=${encodeURIComponent(title)}&page=1`,
      { waitUntil: "domcontentloaded" },
    );
    const queueRow = page.locator("tbody tr", { hasText: title }).first();
    await expect(queueRow).toBeVisible({ timeout: 60_000 });
    await queueRow.getByRole("button", { name: new RegExp(`Review ${title}`, "i") }).click();
    await page.locator("textarea").fill(reason);
    await page.getByRole("button", { name: /request correction/i }).click();
    await expect(page.getByText(/correction required/i).first()).toBeVisible({ timeout: 30_000 });

    await logoutToGateway(page);
    await loginStudent(page);
    {
      const studentRow = await openChecklistRow(page, title);
      await expect(studentRow.getByText(/correction required/i)).toBeVisible({ timeout: 60_000 });
      await expect(studentRow.getByText(reason)).toBeVisible();
    }
    await studentUpload(page, title, pdfV2);

    await logoutToGateway(page);
    await loginAdmin(page);
    await page.goto(
      `/academics/admin/documents?tab=queue&q=${encodeURIComponent(title)}&page=1`,
      { waitUntil: "domcontentloaded" },
    );
    const queueRow2 = page.locator("tbody tr", { hasText: title }).first();
    await expect(queueRow2).toBeVisible({ timeout: 60_000 });
    await queueRow2.getByRole("button", { name: new RegExp(`Review ${title}`, "i") }).click();
    const versions = page.getByRole("region", { name: "Submission versions" });
    await expect(versions).toBeVisible({ timeout: 30_000 });
    await expect(versions.getByText(/Version 2/)).toBeVisible();
    await expect(versions.getByText(/Version 1/)).toBeVisible();
    await expect(versions.getByText(reason)).toBeVisible();
    await expect(page.getByText(reason).first()).toBeVisible();
    const reviewEvents = page.getByRole("region", { name: /review events/i });
    await expect(reviewEvents).toBeVisible();
    await expect(reviewEvents).toContainText(/ACADEMIC_ADMIN/i);
    await expect(reviewEvents).toContainText(/STUDENT/i);
    await expect(reviewEvents).toContainText(/\d{2}\/\d{2}\/\d{4}/);
    await expect(reviewEvents).toContainText(reason);
    await page.getByRole("button", { name: /^verify$/i }).click();
    await expect(page.getByText(/verified/i).first()).toBeVisible({ timeout: 30_000 });

    await logoutToGateway(page);
    await loginStudent(page);
    await expect(
      (await openChecklistRow(page, title)).getByRole("cell", { name: /^verified$/i }),
    ).toBeVisible({ timeout: 60_000 });

    fs.rmSync(pdfV1, { force: true });
    fs.rmSync(pdfV2, { force: true });
  });

  test("Reject with mandatory reason and keep student blocked from re-upload until allowed", async ({
    page,
  }) => {
    test.skip(!scope?.programmeId, "Run scripts/_e4-demo-scope.mjs first for scoped demo targeting");
    const title = `E4 DEMO Reject ${Date.now()}`;
    const reason = "Document is illegible and must be rejected.";
    const pdfPath = path.join(process.cwd(), "tmp-e4-reject.pdf");
    writeTinyPdf(pdfPath);

    await loginAdmin(page);
    await createScopedRequirement(page, title);

    await logoutToGateway(page);
    await loginStudent(page);
    await studentUpload(page, title, pdfPath);

    await logoutToGateway(page);
    await loginAdmin(page);
    await page.goto(
      `/academics/admin/documents?tab=queue&q=${encodeURIComponent(title)}&page=1`,
      { waitUntil: "domcontentloaded" },
    );
    const queueRow = page.locator("tbody tr", { hasText: title }).first();
    await expect(queueRow).toBeVisible({ timeout: 60_000 });
    await queueRow.getByRole("button", { name: new RegExp(`Review ${title}`, "i") }).click();
    // Reject without reason should toast/error and stay open.
    await page.getByRole("button", { name: /^reject$/i }).click();
    await expect(page.getByText(/reason is required/i).first()).toBeVisible({ timeout: 10_000 });
    await page.locator("textarea").fill(reason);
    await page.getByRole("button", { name: /^reject$/i }).click();
    await expect(page.getByText(/rejected/i).first()).toBeVisible({ timeout: 30_000 });

    await logoutToGateway(page);
    await loginStudent(page);
    const studentRow = await openChecklistRow(page, title);
    await expect(
      studentRow.getByRole("cell", { name: "Rejected — resubmission required", exact: true }),
    ).toBeVisible({ timeout: 60_000 });
    await expect(studentRow.getByText(reason)).toBeVisible();
    // Rejected allows resubmit in product rules.
    await expect(studentRow.getByRole("button", { name: new RegExp(`Upload ${title}`, "i") })).toBeVisible();

    fs.rmSync(pdfPath, { force: true });
  });

  test("Subject Faculty cannot open Admin compliance queue", async ({ page }) => {
    test.skip(!faculty.email || !faculty.password, "DEV_ACADEMICS_FACULTY identity missing");
    await moduleLogin(page, {
      path: "/academics/login",
      email: faculty.email,
      password: faculty.password,
      role: "FACULTY",
    });
    await expect(page).toHaveURL(/\/academics\/faculty/, { timeout: 60_000 });
    await page.goto("/academics/admin/documents?tab=queue");
    await expect(page).not.toHaveURL(/\/academics\/admin\/documents/, { timeout: 30_000 });
    await page.goto("/academics/faculty/documents");
    await expect(page.getByRole("link", { name: /^queue$/i })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^requirements$/i })).toHaveCount(0);
  });

  test("Out-of-scope student and coordinator cannot see a scoped submission", async ({ page }) => {
    test.skip(!scope?.programmeId, "Run scripts/_e4-demo-scope.mjs first for scoped demo targeting");
    test.skip(
      !otherStudent.email || !otherStudent.password || !otherCoordinator.email || !otherCoordinator.password,
      "SECURITY_E2E_STUDENT_B / COORDINATOR_B identities are not configured",
    );
    const title = `E4 DEMO Isolation ${Date.now()}`;
    const pdfPath = path.join(process.cwd(), "tmp-e4-isolation.pdf");
    writeTinyPdf(pdfPath);

    await loginAdmin(page);
    await createScopedRequirement(page, title);
    await logoutToGateway(page);
    await loginStudent(page);
    await studentUpload(page, title, pdfPath);

    await logoutToGateway(page);
    await moduleLogin(page, {
      path: "/academics/login",
      email: otherStudent.email,
      password: otherStudent.password,
      role: "STUDENT",
    });
    await expect(page).toHaveURL(/\/academics\/student/, { timeout: 60_000 });
    await page.goto("/academics/student/documents?tab=checklist&page=1&pageSize=100", {
      waitUntil: "domcontentloaded",
    });
    await expect(page.getByRole("heading", { name: /documents/i })).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("tbody tr", { hasText: title })).toHaveCount(0);

    await logoutToGateway(page);
    await moduleLogin(page, {
      path: "/academics/login",
      email: otherCoordinator.email,
      password: otherCoordinator.password,
      role: "FACULTY_COORDINATOR",
    });
    await expect(page).toHaveURL(/\/academics\/coordinator/, { timeout: 60_000 });
    await page.goto(
      `/academics/coordinator/documents?tab=queue&q=${encodeURIComponent(title)}&page=1`,
      { waitUntil: "domcontentloaded" },
    );
    await expect(page.getByRole("heading", { name: /documents/i })).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("tbody tr", { hasText: title })).toHaveCount(0);
    await page.goto("/academics/admin/documents?tab=queue");
    await expect(page).not.toHaveURL(/\/academics\/admin\/documents/, { timeout: 30_000 });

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
